import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import App from "./App.vue";
import ReadinessRing from "./components/ReadinessRing.vue";
import TooltipPanel from "./components/TooltipPanel.vue";
import WorkInventory from "./components/WorkInventory.vue";
import ChatActivity from "./components/ChatActivity.vue";
import ChatCard from "./components/ChatCard.vue";
import FixButton from "./components/FixButton.vue";
import EstimateButton from "./components/EstimateButton.vue";
import ActivityCalendar from "./components/ActivityCalendar.vue";
import PersonAvatar from "./components/PersonAvatar.vue";
import SafeLink from "./components/SafeLink.vue";
import GroupSelector from "./components/GroupSelector.vue";
import ProjectActivity from "./components/ProjectActivity.vue";
import ConversationList from "./components/ConversationList.vue";
import PullRequestPanel from "./components/PullRequestPanel.vue";
import AutocompleteButton from "./components/AutocompleteButton.vue";
import SignalTile from "./components/SignalTile.vue";
import ConfirmationDialog from "./components/ConfirmationDialog.vue";
import {
  dashboardGroups,
  groupChatPrs,
} from "../.github/extensions/radar/model.mjs";
import { actionsKey, createActions } from "./actions";
import { hideTooltip, tooltip } from "./tooltip";
import { calendarTooltip, fixOwner, tint } from "./presentation";
import { avatarFailures } from "./client";
import { chat, other, row, snapshot } from "./test/fixtures";
import type { Snapshot } from "./contracts";
const render = mount;
enableAutoUnmount(afterEach);
const provided = (data = snapshot()) => {
  const actions = createActions(ref<Snapshot | undefined>(data), ref(false));
  actions.messaging = true;
  return { actions, global: { provide: { [actionsKey as symbol]: actions } } };
};
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, "showModal", {
    configurable: true,
    value: vi.fn(function (this: HTMLDialogElement) {
      this.open = true;
    }),
  });
  Object.defineProperty(HTMLDialogElement.prototype, "close", {
    configurable: true,
    value: vi.fn(function (this: HTMLDialogElement) {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    }),
  });
});
afterEach(() => {
  hideTooltip();
  avatarFailures.clear();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
it("readiness rings expose coloured rich counts on hover and keyboard focus", async () => {
  const ring = render(ReadinessRing, {
    props: { counts: { green: 5, amber: 1, red: 2, gray: 0 } },
  });
  render(TooltipPanel);
  expect(ring.attributes("tabindex")).toBe("0");
  expect(ring.find("title").exists()).toBe(false);
  await ring.trigger("focusin");
  expect(tooltip.value?.content.fields.map((field) => field.slice(1))).toEqual([
    [5, "green"],
    [1, "amber"],
    [2, "red"],
    [0, "gray"],
  ]);
  await ring.trigger("keydown", { key: "Escape" });
  expect(tooltip.value).toBeUndefined();
  await ring.trigger("mouseenter");
  expect(tooltip.value?.content.title).toBe("2 checks need action");
});
it("tooltip chips retain readable text, validate colours and hide decorative indicators", async () => {
  const panel = render(TooltipPanel);
  const ring = render(ReadinessRing, {
    props: { counts: { green: 5, amber: 1, red: 2, gray: 0 } },
  });
  await ring.trigger("focusin");
  expect(
    panel
      .findAll(".evidence-tooltip__chip .radar-status__dot")
      .every((dot) => dot.attributes("aria-hidden") === "true"),
  ).toBe(true);
  expect(panel.text()).toContain("Passing5");
  expect(tint("#cc1234")).toBe("#cc1234");
  expect(tint("invalid")).toBe("var(--gray)");
});
it("work-type sections remain collapsed through refreshed records and new types default open", async () => {
  const data = snapshot();
  const inventory = render(WorkInventory, {
    props: { items: data.workItems, rows: data.rows, query: "" },
  });
  const details = inventory.get("details");
  expect(details.element.open).toBe(true);
  details.element.open = false;
  await details.trigger("toggle");
  await inventory.setProps({
    items: [
      { ...data.workItems[0], title: "Refreshed" },
      { id: 2, type: "Bug", state: "New" },
    ],
  });
  const task = inventory
    .findAll("details")
    .find((item) => item.get("summary").text().includes("Task"));
  expect(task?.element.open).toBe(false);
  expect(
    inventory
      .findAll("details")
      .find((item) => item.get("summary").text().includes("Bug"))?.element.open,
  ).toBe(true);
});
it("working indicators fill two columns of four dots bottom-to-top without inventing a percentage", async () => {
  const indicator = render(ChatActivity, {
    props: { chat: { ...chat, activity: "busy" } },
  });
  const dots = indicator.findAll("span span");
  expect(dots).toHaveLength(8);
  expect(dots.map((dot) => Number(dot.attributes("data-order")))).toEqual([
    6, 7, 4, 5, 2, 3, 0, 1,
  ]);
  expect(indicator.find("[style]").exists()).toBe(false);
  expect(indicator.attributes("aria-valuenow")).toBeUndefined();
  await indicator.setProps({
    chat: { ...chat, activity: "busy", needsInput: true },
  });
  expect(indicator.classes()).toContain("chat-activity--waiting");
  expect(indicator.classes()).not.toContain("chat-activity--working");
  await indicator.setProps({ chat: { ...chat, activity: "idle" } });
  expect(indicator.attributes("hidden")).toBeDefined();
});
it("fix controls target the active PR's direct owner, not another chat on a shared card", async () => {
  const data = snapshot({ rows: [row({ mergeStatus: "conflicts" })] });
  const { actions, global } = provided(data);
  const button = render(FixButton, {
    props: {
      row: data.rows[0],
      chat: other,
      state: data,
      cardId: "chat-card",
      kind: "conflicts",
    },
    global,
  });
  await button.get("button").trigger("click");
  expect(actions.dialog?.body).toMatchObject({
    chatUrl: chat.url,
    expectedHead: "revision",
  });
  expect(
    fixOwner(data, { ...data.rows[0], sessions: [] }, other),
  ).toBeUndefined();
});
describe.each(["build", "conflicts"] as const)("%s fix controls", (kind) => {
  it("use compact styling, keyboard-accessible rich tooltips and disable unverified owners", async () => {
    const data = snapshot({ rows: [row({ mergeStatus: "conflicts" })] });
    const { global } = provided(data);
    const button = render(FixButton, {
      props: {
        row: data.rows[0],
        chat: other,
        state: data,
        cardId: "chat-card",
        kind,
      },
      global,
    });
    expect(button.classes()).toContain("fix-button");
    expect(button.findAll("svg")).toHaveLength(1);
    await button.trigger("focusin");
    expect(tooltip.value?.content.fields[0][2]).toBe("red");
    expect(tooltip.value?.content.fields[2][1]).toBe(chat.name);
    expect(tooltip.value?.content.note).toMatch(/does not merge/);
    await button.setProps({ row: { ...data.rows[0], sessions: [] } });
    expect(button.get("button").attributes("disabled")).toBeDefined();
    expect(button.attributes("tabindex")).toBe("0");
    await button.setProps({ row: { ...data.rows[0], status: "Completed" } });
    expect(button.find("button").exists()).toBe(false);
  });
});
it("estimate controls explain the exact chat/work-item scope and prepare a confirmation", async () => {
  const data = snapshot();
  const { actions, global } = provided(data);
  const button = render(EstimateButton, {
    props: { chat, items: data.workItems, cardId: "chat-card" },
    global,
  });
  await button.trigger("focusin");
  expect(tooltip.value?.content.fields).toContainEqual([
    "Completed work",
    "Preserved",
    "green",
  ]);
  expect(tooltip.value?.content.note).toMatch(
    /Submission does not mean estimates have been updated/,
  );
  await button.get("button").trigger("click");
  expect(actions.dialog?.body).toMatchObject({
    chatUrl: chat.url,
    expectedItems: [data.workItems[0].url],
  });
  expect(actions.dialog?.prompt).toContain("Preserve recorded Completed Work");
});
it.each(["messaging", "busy", "unresolved"] as const)(
  "unavailable estimate actions explain their %s restriction",
  async (flag) => {
    const data = snapshot(),
      { actions, global } = provided(data);
    if (flag === "messaging") actions.messaging = false;
    if (flag === "busy") actions.busy = true;
    const button = render(EstimateButton, {
      props: {
        chat: flag === "unresolved" ? { ...chat, id: undefined } : chat,
        items: data.workItems,
        cardId: "chat-card",
      },
      global,
    });
    expect(button.get("button").attributes("disabled")).toBeDefined();
    await button.trigger("focusin");
    expect(tooltip.value?.content.fields[0][2]).toBe("amber");
  },
);
it("GitHub calendar cells expose rich hover, focus and click interaction including missing counts", async () => {
  const day = { date: "2026-11-26", count: null };
  const frame = render(ActivityCalendar, {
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
  const avatar = render(PersonAvatar, {
    props: {
      person: {
        name: "Synthetic reviewer",
        avatarUrl: "https://dev.azure.com/example/avatar",
      },
    },
  });
  await flushPromises();
  expect(avatarFailures.size).toBe(1);
  await avatar.setProps({ person: { name: "Synthetic reviewer" } });
  await avatar.setProps({
    person: {
      name: "Synthetic reviewer",
      avatarUrl: "https://dev.azure.com/example/avatar",
    },
  });
  await flushPromises();
  expect(avatarFailures.size).toBe(0);
  expect(avatar.get("img").attributes("alt")).toBe("");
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
  const wrapper = render(ChatCard, {
    props: { card, state: data, now: Date.now(), collapsed: false },
    global,
    attachTo: document.body,
  });
  await wrapper.findAll('[role="tab"]')[0].trigger("keydown", { key: "End" });
  expect(wrapper.findAll('[role="tab"]')[1].attributes("aria-selected")).toBe(
    "true",
  );
  const selectedTab = wrapper.findAll('[role="tab"]')[1];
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
  const host = render(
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
  const host = render(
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
  const button = render(AutocompleteButton, { props: { row: row() }, global });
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
  const tile = render(SignalTile, {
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
it("offers actionable setup for discovered chats without PR associations", async () => {
  const data = snapshot({ rows: [], workItems: [] });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(data))),
  );
  const app = render(App);
  await flushPromises();
  expect(app.get("#pr-setup").attributes("open")).toBeDefined();
  expect(app.get("#pr-setup").text()).toContain(
    "Automatic discovery is incomplete",
  );
  expect(app.get("#pr-setup").text()).toContain(
    "Azure DevOps chat-to-PR associations are not automatically discovered",
  );
  expect(app.get(".chat-card").text()).toContain("checks are unknown");
  expect(app.get('.chat-card a[href="#pr-setup"]').text()).toBe(
    "Set up PR associations",
  );
  app.unmount();
});
it("keeps refresh controls in navigation and group scope with Projects & Sessions", async () => {
  const data = snapshot();
  const fetcher = vi.fn((path: string) => {
    const response =
      path === "/activity"
        ? { observedAt: new Date().toISOString(), sessions: [] }
        : data;
    return Promise.resolve(new Response(JSON.stringify(response)));
  });
  vi.stubGlobal("fetch", fetcher);
  const app = render(App);
  await flushPromises();
  const nav = app.get("nav");
  expect(nav.get('a[href="#overview"] img').attributes("alt")).toBe("");
  expect(nav.get('a[aria-current="location"]').text()).toBe("Overview");
  const projectsLink = nav.get('a[href="#chats"]');
  expect(projectsLink.text()).toBe("Projects & Sessions");
  await projectsLink.trigger("click");
  expect(projectsLink.attributes("aria-current")).toBe("location");
  expect(nav.get('a[href="#work"]').text()).toBe("Work Items");
  expect(app.get("#chats h2").text()).toBe("Projects & Sessions");
  expect(app.get("#chats fieldset").text()).toContain("All groups");
  expect(app.find("#overview fieldset").exists()).toBe(false);
  expect(app.get("#work h2").text()).toBe("Work Items (1)");
  expect(app.text()).not.toMatch(
    /Work, in perspective|field guide|One workstream|The conversations|The commitments|Behind every change|Follow-up tasks remain|No synthetic scores/,
  );
  const toggle = nav.get('[role="switch"]');
  expect(toggle.attributes("aria-checked")).toBe("false");
  await toggle.trigger("click");
  await flushPromises();
  expect(toggle.attributes("aria-checked")).toBe("true");
  expect(fetcher).toHaveBeenCalledWith(
    "/preferences",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({ autoRefreshEnabled: true }),
    }),
  );
  await nav.get('button:not([role="switch"])').trigger("click");
  await flushPromises();
  expect(fetcher).toHaveBeenCalledWith(
    "/refresh?manual=true",
    expect.objectContaining({ method: "POST" }),
  );
});
it("project coordinators remain headings while project-owned PRs count in overview and work items", async () => {
  const project = {
    id: "project",
    name: "Synthetic project",
    url: "ghapp://session/project",
  };
  const data = snapshot({
    rows: [row({ sessions: [project] })],
    groups: [{ ...project, kind: "Coordinator", chats: [project, chat] }],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(data))),
  );
  const app = render(App);
  await flushPromises();
  expect(
    app
      .findAll("h3")
      .filter((heading) => heading.text() === project.name + " ↗"),
  ).toHaveLength(1);
  expect(app.findAll(".chat-card__title")).toHaveLength(1);
  expect(app.get(".chat-card__title").text()).toContain(chat.name);
  expect(app.get(".chat-card__title").text()).not.toContain(project.name);
  expect(app.findAll(".radar__stat dd")[1].text()).toBe("1");
  expect(app.get("#work").text()).toContain("Synthetic work");
  await app.get('input[type="checkbox"]').setValue(false);
  expect(app.findAll(".radar__stat dd")[1].text()).toBe("0");
  await app.getComponent(GroupSelector).get("button").trigger("click");
  expect(app.findAll(".radar__stat dd")[1].text()).toBe("1");
});
it("native ungrouped snapshots render their chats without inventing a coordinator link", async () => {
  const data = snapshot({
    groups: [
      {
        id: "ungrouped",
        name: "Ungrouped chats",
        url: null,
        kind: "No exposed project association",
        chats: [chat],
      },
    ],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(data))),
  );
  const app = render(App);
  await flushPromises();
  const heading = app
    .findAll("h3")
    .find((element) => element.text() === "Ungrouped chats");
  expect(heading).toBeDefined();
  expect(heading?.find("a").exists()).toBe(false);
  expect(app.findAllComponents(ChatCard)).toHaveLength(1);
  expect(app.get('[role="alert"]').text()).toBe("");
});
it("group selectors emit immutable selections and isolate native labels across reused instances", async () => {
  const groups = [
    { id: "one", name: "One" },
    { id: "two", name: "Two" },
  ];
  const original = ["one", "two"];
  const selection = ref<string[] | null>(original);
  const host = render(
    defineComponent(
      () => () =>
        h("div", [
          h(GroupSelector, {
            groups,
            modelValue: selection.value,
            "onUpdate:modelValue": (value: string[] | null) => {
              selection.value = value;
            },
          }),
          h(GroupSelector, { groups, modelValue: null }),
        ]),
    ),
  );
  const [first, second] = host.findAllComponents(GroupSelector);
  const ids = host.findAll("input").map((input) => input.attributes("id"));
  expect(new Set(ids).size).toBe(4);
  expect(first.get("label").attributes("for")).toBe(
    first.get("input").attributes("id"),
  );
  await first.get('input[value="one"]').setValue(false);
  expect(first.emitted("update:modelValue")).toEqual([[["two"]]]);
  expect(second.emitted("update:modelValue")).toBeUndefined();
  expect(selection.value).toEqual(["two"]);
  expect(original).toEqual(["one", "two"]);
  await first.get("button").trigger("click");
  expect(first.emitted("update:modelValue")?.at(-1)).toEqual([null]);
});
it("activity panels own their day selection without leaking it to another instance or losing it on refresh", async () => {
  const original = [{ date: "2026-01-02", count: 0 }];
  const days = ref(original);
  const host = render(
    defineComponent(
      () => () =>
        h("div", [
          h(ProjectActivity, { days: days.value }),
          h(ProjectActivity, { days: original }),
        ]),
    ),
  );
  const [first, second] = host.findAllComponents(ProjectActivity);
  await first.get("button").trigger("click");
  expect(first.get(".project-activity__details").text()).toContain(
    "2026-01-02 · 0 recorded events",
  );
  expect(second.get(".project-activity__details").text()).toBe("");
  days.value = [{ date: "2026-01-02", count: 3 }];
  await flushPromises();
  expect(first.get(".project-activity__details").text()).toContain(
    "3 recorded events",
  );
  const ids = host.findAll("[id]").map((element) => element.attributes("id"));
  expect(new Set(ids).size).toBe(ids.length);
});
it("conversation lists isolate collapse and search state while emitting the shared query contract", async () => {
  const data = snapshot({
    groups: [
      {
        id: "project",
        name: "Synthetic project",
        kind: "Coordinator",
        chats: [chat],
      },
    ],
  });
  const groups = dashboardGroups(data);
  const props = {
    groups,
    cards: groupChatPrs(groups, data.rows),
    state: data,
    now: Date.now(),
    metricFilter: null,
    errors: [],
  };
  const query = ref("");
  const host = render(
    defineComponent(
      () => () =>
        h("div", [
          h(ConversationList, {
            ...props,
            query: query.value,
            "onUpdate:query": (value: string) => {
              query.value = value;
            },
          }),
          h(ConversationList, { ...props, query: "" }),
        ]),
    ),
    provided(data),
  );
  const [first, second] = host.findAllComponents(ConversationList);
  const ids = host.findAll("[id]").map((element) => element.attributes("id"));
  expect(new Set(ids).size).toBe(ids.length);
  await first.get('button[aria-controls$="-cards"]').trigger("click");
  expect(first.get(".chat-card__body").attributes("hidden")).toBeDefined();
  expect(second.get(".chat-card__body").attributes("hidden")).toBeUndefined();
  await first.get('input[type="search"]').setValue("no matching conversation");
  expect(first.emitted("update:query")).toEqual([["no matching conversation"]]);
  expect(first.findAll(".chat-card")).toHaveLength(0);
  expect(second.findAll(".chat-card")).toHaveLength(1);
  query.value = "";
  await flushPromises();
  expect(first.get(".chat-card__body").attributes("hidden")).toBeDefined();
});
it("conversation lists announce initial read failures without requiring a snapshot or action provider", () => {
  const list = render(ConversationList, {
    props: {
      groups: [],
      cards: [],
      now: Date.now(),
      query: "",
      metricFilter: null,
      errors: ["Synthetic read failed"],
    },
  });
  expect(list.get('[role="alert"]').text()).toBe("Synthetic read failed");
  expect(
    list.get('button[aria-controls$="-cards"]').attributes("disabled"),
  ).toBeDefined();
});
it("conversation search respects organization scope when work-item IDs collide", async () => {
  const scope = {
    organization: "synthetic-one",
    project: "project",
    repository: "repo",
  };
  const data = snapshot({
    rows: [row({ scope })],
    workItems: [
      {
        id: 1,
        title: "Unrelated organization work",
        scope: { ...scope, organization: "synthetic-two" },
      },
      { id: 1, title: "Directly linked work", scope },
    ],
  });
  const groups = dashboardGroups(data);
  const list = render(ConversationList, {
    props: {
      groups,
      cards: groupChatPrs(groups, data.rows),
      state: data,
      now: Date.now(),
      query: "Unrelated organization work",
      metricFilter: null,
      errors: [],
    },
    ...provided(data),
  });
  expect(list.findAllComponents(ChatCard)).toHaveLength(0);
  await list.setProps({ query: "Directly linked work" });
  expect(list.findAllComponents(ChatCard)).toHaveLength(1);
});
it("unsafe link protocols become inert text instead of executable anchors", () => {
  const link = render(SafeLink, {
    props: { href: "javascript:alert(1)" },
    slots: { default: "Source" },
  });
  expect(link.find("a").exists()).toBe(false);
  expect(link.text()).toBe("Source");
});
