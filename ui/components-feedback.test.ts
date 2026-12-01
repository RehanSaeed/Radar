import { expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import ChatCard from "./components/ChatCard.vue";
import ActivityCalendar from "./components/ActivityCalendar.vue";
import PersonAvatar from "./components/PersonAvatar.vue";
import PullRequestPanel from "./components/PullRequestPanel.vue";
import AutocompleteButton from "./components/AutocompleteButton.vue";
import SignalTile from "./components/SignalTile.vue";
import ConfirmationDialog from "./components/ConfirmationDialog.vue";
import { hideTooltip, tooltip } from "./tooltip";
import { calendarTooltip } from "./presentation";
import { avatarFailures, retryFailedAvatars } from "./client";
import { chat, row, snapshot } from "./test/fixtures";
import { provided } from "./test/component-test-setup";

it("GitHub calendar cells expose rich hover, focus and click interaction including missing counts", async () => {
  const day = { date: "2026-11-26", count: null };
  const frame = mount(ActivityCalendar, {
    props: {
      days: [day],
      prefix: "github",
      unit: "contributions",
      sources: [],
    },
  });
  const cell = frame.get("button");
  expect(cell.attributes("disabled")).toBeUndefined();
  expect(cell.attributes("aria-label")).toContain("not returned");
  await cell.trigger("focusin");
  expect(tooltip.value?.content.fields[0][1]).toBe("Not returned");
  hideTooltip();
  await cell.trigger("click");
  expect(tooltip.value?.content.title).toContain(day.date);
});

it("calendar tooltips preserve missing GitHub counts and aggregate ADO events by source", () => {
  const github = calendarTooltip(
    { date: "2026-11-26", count: null },
    "contributions",
    [
      {
        organization: "microsoft",
        login: "synthetic",
        url: "https://github.com/microsoft",
        days: [],
      },
    ],
  );
  expect(github.entries?.[0].detail).toContain("Not returned");
  const ado = calendarTooltip(
    {
      date: "2026-11-26",
      count: 2,
      events: [
        {
          id: "1",
          date: "2026-11-26",
          kind: "Build",
          source: "https://example.test/build/1",
        },
        {
          id: "2",
          date: "2026-11-26",
          kind: "Build",
          source: "https://example.test/build/1",
        },
      ],
    },
    "events",
  );
  expect(ado.entries).toHaveLength(1);
  expect(ado.entries?.[0].label).toBe("2 × Build");
});

it("avatar warnings clear after failed sources subsequently load", async () => {
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(Error("Temporary failure"))
    .mockResolvedValue(
      new Response(JSON.stringify({ image: "data:image/png;base64,test" })),
    );
  vi.stubGlobal("fetch", fetcher);
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  const avatar = mount(PersonAvatar, {
    props: {
      person: {
        name: "Synthetic reviewer",
        avatarUrl: "https://dev.azure.com/example/avatar",
      },
    },
  });
  await flushPromises();
  expect(avatarFailures.size).toBe(1);
  retryFailedAvatars();
  await flushPromises();
  expect(avatarFailures.size).toBe(0);
  expect(avatar.get("img").attributes("alt")).toBe("");
});

it("clears a broken rendered avatar from both caches and recovers on refresh", async () => {
  const source = "https://dev.azure.com/example/broken-render-avatar";
  const fetcher = vi.fn((_path: string, options: RequestInit) =>
    Promise.resolve(
      new Response(
        JSON.stringify(
          options.method === "DELETE"
            ? { invalidated: true }
            : { image: "data:image/png;base64,test" },
        ),
      ),
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  const avatar = mount(PersonAvatar, {
    props: { person: { name: "Synthetic reviewer", avatarUrl: source } },
  });
  await flushPromises();
  await avatar.get("img").trigger("error");
  await flushPromises();
  expect(avatar.find("img").exists()).toBe(false);
  expect(avatarFailures.get(source)).toBe(
    "Avatar image could not be displayed.",
  );
  expect(fetcher.mock.calls.at(-1)?.[1].method).toBe("DELETE");
  const count = fetcher.mock.calls.length;
  retryFailedAvatars();
  await flushPromises();
  expect(fetcher.mock.calls.length).toBeGreaterThan(count);
  expect(avatar.find("img").exists()).toBe(true);
  expect(avatarFailures.has(source)).toBe(false);
});

it("keeps successfully loaded portraits when another avatar needs a retry", async () => {
  const fetcher = vi.fn(() =>
    Promise.resolve(
      new Response(JSON.stringify({ image: "data:image/png;base64,test" })),
    ),
  );
  vi.stubGlobal("fetch", fetcher);
  Object.defineProperty(HTMLImageElement.prototype, "decode", {
    configurable: true,
    value: vi.fn().mockResolvedValue(undefined),
  });
  const avatar = mount(PersonAvatar, {
    props: {
      person: {
        name: "Synthetic reviewer",
        avatarUrl: "https://dev.azure.com/example/healthy-avatar",
      },
    },
  });
  await flushPromises();
  const image = avatar.get("img").element;
  const count = fetcher.mock.calls.length;
  avatarFailures.set("https://dev.azure.com/example/other", "Unavailable");
  retryFailedAvatars();
  await flushPromises();
  expect(fetcher.mock.calls).toHaveLength(count);
  expect(avatar.get("img").element).toBe(image);
});

it("keyed cards preserve open evidence, PR selection and focus on incremental refresh", async () => {
  const data = snapshot({
    rows: [
      row(),
      row({ id: 2, url: "https://example.test/pr/2", title: "Second PR" }),
    ],
  });
  const { global } = provided(data);
  const card = { chat, chats: [chat], groupId: "project", prs: data.rows };
  const wrapper = mount(ChatCard, {
    props: { card, state: data, now: Date.now(), collapsed: false },
    global,
    attachTo: document.body,
  });
  await wrapper.findAll('[role="tab"]')[0].trigger("keydown", { key: "End" });
  expect(wrapper.findAll('[role="tab"]')[1].attributes("aria-selected")).toBe(
    "true",
  );
  const selectedTab = wrapper.findAll('[role="tab"]')[1];
  for (const [key, index] of [
    ["ArrowLeft", 0],
    ["ArrowLeft", 1],
    ["Home", 0],
    ["ArrowRight", 1],
    ["ArrowRight", 0],
    ["End", 1],
  ] as const) {
    const current = wrapper.get('[role="tab"][aria-selected="true"]');
    await current.trigger("keydown", { key });
    await flushPromises();
    const target = wrapper.findAll('[role="tab"]')[index];
    expect(target.attributes("aria-selected")).toBe("true");
    expect(target.attributes("tabindex")).toBe("0");
    expect(document.activeElement).toBe(target.element);
    expect(wrapper.findAll('[role="tab"][tabindex="0"]')).toHaveLength(1);
  }
  const panel = wrapper.get('[role="tabpanel"]');
  expect(panel.attributes("id")).toBe(selectedTab.attributes("aria-controls"));
  expect(panel.attributes("aria-labelledby")).toBe(
    selectedTab.attributes("id"),
  );
  const evidence = wrapper.get<HTMLDetailsElement>(
    '[data-signal="build"] details',
  );
  evidence.element.open = true;
  const focused = wrapper.get('[data-signal="build"] summary');
  (focused.element as HTMLElement).focus();
  await wrapper.setProps({
    state: { ...data, updatedAt: new Date().toISOString() },
    card: {
      ...card,
      prs: data.rows.map((value) => ({
        ...value,
        title: value.title + " refreshed",
      })),
    },
  });
  expect(wrapper.findAll('[role="tab"]')[1].attributes("aria-selected")).toBe(
    "true",
  );
  expect(wrapper.get('[data-signal="build"] details').element).toBe(
    evidence.element,
  );
  expect(evidence.element.open).toBe(true);
  expect(document.activeElement).toBe(focused.element);
});

it("PR panels own unique evidence controls and preserve open details across row refreshes", async () => {
  const data = snapshot();
  const current = ref(row({ mergeStatus: "conflicts" }));
  const host = mount(
    defineComponent(
      () => () =>
        h("div", [
          h(PullRequestPanel, { row: current.value, chat, state: data }),
          h(PullRequestPanel, { row: data.rows[0], chat, state: data }),
        ]),
    ),
    provided(data),
  );
  const [first, second] = host.findAllComponents(PullRequestPanel);
  const ids = host.findAll("[id]").map((element) => element.attributes("id"));
  expect(new Set(ids).size).toBe(ids.length);
  expect(first.text()).toContain("Merge conflicts");
  expect(second.text()).not.toContain("Merge conflicts");
  const evidence = first.get<HTMLDetailsElement>(
    '[data-signal="build"] details',
  );
  evidence.element.open = true;
  current.value = {
    ...current.value,
    title: "Refreshed selected PR",
    mergeStatus: "succeeded",
    status: "Completed",
  };
  await flushPromises();
  expect(first.text()).toContain("Refreshed selected PR");
  expect(first.text()).not.toContain("Merge conflicts");
  expect(second.text()).not.toContain("Refreshed selected PR");
  expect(first.get('[data-signal="build"] details').element).toBe(
    evidence.element,
  );
  expect(evidence.element.open).toBe(true);
  expect(
    first.getComponent(AutocompleteButton).get<HTMLButtonElement>("button")
      .element.disabled,
  ).toBe(true);
  expect(
    second.getComponent(AutocompleteButton).get<HTMLButtonElement>("button")
      .element.disabled,
  ).toBe(false);
});

it("auto-complete controls open only their own confirmation and restore focus to the invoking instance", async () => {
  const firstRow = row();
  const secondRow = row({
    id: 2,
    url: "https://example.test/pr/2",
    checks: {
      ...firstRow.checks,
      autocomplete: { color: "green", text: "On" },
    },
  });
  const { actions, global } = provided(
    snapshot({ rows: [firstRow, secondRow] }),
  );
  const host = mount(
    defineComponent(
      () => () =>
        h("div", [
          h(AutocompleteButton, { row: firstRow }),
          h(AutocompleteButton, { row: secondRow }),
          actions.dialog ? h(ConfirmationDialog) : null,
        ]),
    ),
    { global, attachTo: document.body },
  );
  const [first, second] = host.findAllComponents(AutocompleteButton);
  expect(first.attributes("id")).not.toBe(second.attributes("id"));
  expect(first.attributes("aria-pressed")).toBe("false");
  expect(second.attributes("aria-pressed")).toBe("true");
  await second.trigger("click");
  expect(actions.dialog?.body).toMatchObject({
    url: secondRow.url,
    enabled: false,
    expectedEnabled: true,
    expectedHead: secondRow.head,
  });
  expect(actions.dialog?.returnId).toBe(second.attributes("id"));
  await host.getComponent(ConfirmationDialog).get("button").trigger("click");
  await flushPromises();
  expect(actions.dialog).toBeNull();
  expect(document.activeElement).toBe(second.element);
  await first.trigger("click");
  expect(actions.dialog?.body).toMatchObject({
    url: firstRow.url,
    enabled: true,
    expectedEnabled: false,
  });
});

it("auto-complete controls retain freshness, revision, status and shared-busy guards when reused alone", async () => {
  const { actions, global } = provided();
  const button = mount(AutocompleteButton, { props: { row: row() }, global });
  const control = button.get<HTMLButtonElement>("button");
  expect(control.element.disabled).toBe(false);
  actions.busy = true;
  await flushPromises();
  expect(control.element.disabled).toBe(true);
  actions.busy = false;
  for (const current of [
    row({ stale: true }),
    row({
      checks: {
        ...row().checks,
        autocomplete: { color: "red", text: "Off", stale: true },
      },
    }),
    row({ head: undefined }),
    row({ status: "Draft" }),
    row({ status: "Completed" }),
  ]) {
    await button.setProps({ row: current });
    expect(control.element.disabled).toBe(true);
  }
  await button.setProps({ row: row() });
  expect(control.element.disabled).toBe(false);
});

it("read-only signal evidence does not require the mutation provider", () => {
  const data = snapshot();
  const tile = mount(SignalTile, {
    props: {
      row: data.rows[0],
      signal: "comments",
      label: "Active comments",
      chat,
      state: data,
      cardId: "standalone-evidence",
    },
  });
  expect(tile.get("summary").text()).toContain("0 active comments");
  expect(tile.find("button").exists()).toBe(false);
});

it.each(["build", "reviewers", "comments"] as const)(
  "extracted %s evidence keeps source details, counts and live help",
  async (signal) => {
    const person = {
      name: "Synthetic reviewer",
      color: "green" as const,
      required: true,
      verdict: "Approved",
      count: 2,
    };
    const current = row({
      reviewers: [person],
      commentAuthors: [person],
      evidence: {
        reviewers: [person],
        threads: { active: 2, other: 3 },
        builds: [
          {
            id: 8,
            name: "Synthetic pipeline",
            status: "Failed",
            color: "red",
            url: "https://example.test/build/8",
          },
        ],
      },
    });
    const data = snapshot({ rows: [current] });
    const tile = mount(SignalTile, {
      ...provided(data),
      props: {
        row: current,
        signal,
        label: signal,
        chat,
        state: data,
        cardId: "evidence-refactor",
      },
    });
    await tile.get("summary").trigger("focusin");
    expect(tooltip.value?.content.source).toBe("PR #1");
    const entry = tooltip.value?.content.entries?.[0];
    if (signal === "build") {
      expect(entry?.url).toBe("https://example.test/build/8");
      expect(tile.get(".build-evidence__link").text()).toContain(
        "Synthetic pipeline · Failed #8",
      );
      expect(tile.get('[role="img"]').attributes("aria-label")).toBe(
        "1 unsuccessful",
      );
    } else {
      expect(entry?.person?.name).toBe(person.name);
      expect(tile.get('[tabindex="0"]').attributes("aria-label")).toContain(
        person.name,
      );
      if (signal === "comments") {
        expect(tile.get("summary").text()).toContain("2 active comments");
        expect(tile.get("summary").text()).toContain("3 other threads");
      } else {
        expect(tooltip.value?.content.fields).toContainEqual(["Required", 1]);
        expect(tile.get('[role="img"]').attributes("aria-label")).toBe(
          "1 approved",
        );
      }
    }
    await tile.setProps({
      row: {
        ...current,
        checks: {
          ...current.checks,
          [signal]: {
            color: "gray",
            text: "Unknown",
            detail: "Read failed; showing last-known evidence.",
          },
        },
      },
    });
    expect(tile.get("summary").text()).toContain("Unknown");
    expect(tooltip.value?.content.note).toContain("Read failed");
  },
);
