import { expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { row, snapshot, chat } from "../test/fixtures";
import ChatCard from "./ChatCard.vue";
import { provided } from "../test/component-test-setup";

it("does not claim an omitted chat was observed and expires included observations with the page clock", async () => {
  const data = snapshot();
  const now = Date.parse("2026-12-09T12:00:00Z");
  const frame = mount(ChatCard, {
    props: {
      card: { groupId: "project", chat, chats: [chat], prs: [] },
      state: data,
      now,
      collapsed: false,
      activity: {
        observedAt: new Date(now).toISOString(),
        scope: "coordinated_sessions",
        sessions: [],
      },
    },
    ...provided(data),
  });
  expect(frame.get(".freshness-label").text()).toBe("Not yet observed");
  await frame.setProps({
    activity: {
      observedAt: new Date(now).toISOString(),
      sessions: [{ id: chat.id || "", activity: "idle" }],
    },
  });
  expect(frame.get(".freshness-label").text()).toBe("Updated just now");
  await frame.setProps({ now: now + 10_000 });
  expect(frame.get(".freshness-label").text()).toBe(
    "Stale · Updated 10 secs ago",
  );
  expect(frame.get(".chat-card__subtitle").text()).toBe("Activity unavailable");
});

it("excludes the current session by ID or URL and distinguishes same-name sessions", () => {
  const data = snapshot();
  const card = mount(ChatCard, {
    props: {
      card: {
        groupId: "project",
        chat,
        chats: [
          chat,
          { ...chat, url: "ghapp://sessions/owner" },
          { ...chat, id: "alias" },
          { ...chat, id: "recreated", url: "ghapp://session/recreated" },
          { id: "other", name: "Another chat", url: "ghapp://session/other" },
        ],
        prs: data.rows,
      },
      state: data,
      now: Date.now(),
      collapsed: false,
    },
    ...provided(data),
  });
  const related = card.get(".chat-card__related-chats");
  expect(related.text()).toContain("Other linked chats:");
  expect(
    related.findAll("a").map((link) => [link.text(), link.attributes("href")]),
  ).toEqual([
    ["Synthetic chat (session: recreated)", "ghapp://session/recreated"],
    ["Another chat", "ghapp://session/other"],
  ]);
});

it("hides the related-chat label when only aliases of the current session remain", () => {
  const data = snapshot();
  const card = mount(ChatCard, {
    props: {
      card: {
        groupId: "project",
        chat,
        chats: [chat, { ...chat, url: "ghapp://sessions/owner" }],
        prs: data.rows,
      },
      state: data,
      now: Date.now(),
      collapsed: false,
    },
    ...provided(data),
  });
  expect(card.find(".chat-card__related-chats").exists()).toBe(false);
});

it("does not claim GitHub cards have no links when none were discovered", () => {
  const github = row({
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
    workItemIds: [],
  });
  const state = snapshot({ rows: [github], workItems: [] });
  const card = mount(ChatCard, {
    props: {
      card: { groupId: "project", chat, chats: [chat], prs: [github] },
      state,
      now: Date.now(),
      collapsed: false,
    },
    ...provided(state),
  });
  expect(card.find(".linked-work-summary").exists()).toBe(false);
  expect(card.text()).not.toContain("No directly linked work items");
});

it("does not add a notice divider when work links are available", () => {
  const data = snapshot();
  const card = mount(ChatCard, {
    props: {
      card: { groupId: "project", chat, chats: [chat], prs: data.rows },
      state: data,
      now: Date.now(),
      collapsed: false,
    },
    ...provided(data),
  });
  expect(
    card.get(".linked-work-summary").element.previousElementSibling,
  ).toBeNull();
});

it("shows a verified GitHub issue without the incomplete-links notice", () => {
  const scope = {
    provider: "github",
    account: "selected",
    organization: "example",
    project: "repo",
    repository: "repo",
  };
  const github = row({ scope, workItemIds: [4] });
  const state = snapshot({
    rows: [github],
    workItems: [
      {
        id: 4,
        title: "Synthetic issue",
        type: "Issue",
        url: "https://github.com/example/repo/issues/4",
        scope,
      },
    ],
  });
  const card = mount(ChatCard, {
    props: {
      card: { groupId: "project", chat, chats: [chat], prs: [github] },
      state,
      now: Date.now(),
      collapsed: false,
    },
    ...provided(state),
  });
  expect(
    card.get('a[href="https://github.com/example/repo/issues/4"]').text(),
  ).toContain("#4");
  expect(card.text()).not.toContain("GitHub issue links may be incomplete");
});

it("updates the provider icon and badge when selecting a PR without guessing from its URL", async () => {
  const scope = {
    organization: "example",
    project: "repo",
    repository: "repo",
  };
  const prs = [
    row({ scope: { ...scope, provider: "azure-devops" } }),
    row({
      id: 2,
      url: "https://example.test/pr/2",
      scope: { ...scope, provider: "github" },
    }),
    row({
      id: 3,
      url: "https://github.com/example/repo/pull/3",
      scope,
    }),
    row({
      id: 4,
      url: "https://example.test/pr/4",
      scope: { ...scope, provider: "other" },
    }),
    row({
      id: 5,
      url: "https://example.test/pr/5",
      scope: { ...scope, provider: "ado" },
    }),
  ];
  const data = snapshot({ rows: prs });
  const card = mount(ChatCard, {
    ...provided(data),
    props: {
      card: { groupId: "project", chat, chats: [chat], prs },
      state: data,
      now: Date.now(),
      collapsed: false,
    },
  });
  const badge = () => card.get(".pull-request-panel__badge").text();
  const tabs = card.findAll('[role="tab"]');
  expect(badge()).toBe("Active");
  expect(card.get(".pull-request-panel").classes()).not.toContain(
    "pull-request-panel--github",
  );
  expect(
    card.get(".pull-request-panel__provider-icon").attributes("aria-label"),
  ).toBe("Azure DevOps");
  await tabs[1].trigger("click");
  expect(badge()).toBe("Open");
  expect(card.get(".pull-request-panel").classes()).toContain(
    "pull-request-panel--github",
  );
  expect(
    card.get(".pull-request-panel__provider-icon").attributes("aria-label"),
  ).toBe("GitHub");
  for (const index of [2, 3]) {
    await tabs[index].trigger("click");
    expect(badge()).toBe("Active");
    expect(card.get(".pull-request-panel").classes()).not.toContain(
      "pull-request-panel--github",
    );
    expect(card.find(".pull-request-panel__provider-icon").exists()).toBe(
      false,
    );
  }
  await tabs[4].trigger("click");
  expect(badge()).toBe("Active");
  expect(
    card.get(".pull-request-panel__provider-icon").attributes("aria-label"),
  ).toBe("Azure DevOps");
  expect(card.classes()).not.toContain("chat-card--github");
});

it("offers the report action beside the title without an unavailable-reply message", async () => {
  const data = snapshot();
  const { actions, global } = provided(data);
  const card = mount(ChatCard, {
    props: {
      card: { chat, chats: [chat], prs: data.rows, groupId: "project" },
      state: data,
      now: Date.now(),
      collapsed: false,
    },
    global,
  });
  expect(card.find(".chat-card__summary-text").exists()).toBe(false);
  const action = card.get(".chat-card__summary-action");
  expect(action.element.parentElement).toBe(
    card.get(".chat-card__top").element,
  );
  expect(action.element.previousElementSibling).toBe(
    card.get(".chat-card__top").element.firstElementChild,
  );
  const button = action.get("button");
  expect(button.attributes("aria-label")).toBe(
    "Ask agent for a status and blocker summary",
  );
  expect(button.attributes("disabled")).toBeUndefined();
  expect(card.find(".chat-card__actions-toggle").exists()).toBe(false);
  await button.trigger("click");
  expect(actions.dialog?.title).toBe(
    "Ask agent for a status and blocker summary?",
  );
  expect(actions.dialog?.prompt).toContain("report-only");
});

it("explains when report-only messaging and the summary request are unavailable", () => {
  const data = snapshot();
  const { actions, global } = provided(data);
  actions.messaging = false;
  const card = mount(ChatCard, {
    props: {
      card: { chat, chats: [chat], prs: data.rows, groupId: "project" },
      state: data,
      now: Date.now(),
      collapsed: false,
    },
    global,
  });
  expect(
    card.get(".chat-card__summary-action button").attributes("disabled"),
  ).toBe("");
  expect(card.get(".chat-card__summary-text").text()).toBe(
    "Chat messaging unavailable.",
  );
});

it("distinguishes scoped omissions, unknown host activity and expired observations", async () => {
  const data = snapshot();
  const now = Date.now();
  const observedAt = new Date(now).toISOString();
  const card = mount(ChatCard, {
    ...provided(data),
    props: {
      card: { chat, chats: [chat], prs: [], groupId: "group" },
      state: data,
      now,
      collapsed: false,
      activity: {
        observedAt,
        scope: "coordinated_sessions",
        sessions: [],
      },
    },
  });
  const subtitle = () => card.get(".chat-card__subtitle");
  expect(subtitle().text()).toBe("Not in live status");
  expect(subtitle().attributes("title")).toContain(
    "only this project's coordinated sessions",
  );
  expect(card.find('[role="progressbar"]').exists()).toBe(false);
  await card.setProps({ activity: { observedAt, sessions: [] } });
  expect(subtitle().text()).toBe("Activity unavailable");
  expect(subtitle().attributes("title")).toContain("did not include this chat");
  await card.setProps({
    activity: {
      observedAt,
      sessions: [{ id: chat.id || "", activity: "unknown" }],
    },
  });
  expect(subtitle().text()).toBe("Activity unavailable");
  expect(subtitle().attributes("title")).toContain("did not report whether");
  await card.setProps({
    activity: {
      observedAt,
      sessions: [{ id: chat.id || "", activity: "busy" }],
    },
  });
  expect(subtitle().text()).toBe("Working");
  await card.setProps({ now: now + 10000 });
  expect(subtitle().text()).toBe("Activity unavailable");
  expect(subtitle().attributes("title")).toContain("stale");
  expect(card.find('[role="progressbar"]').exists()).toBe(false);
});

it("no-PR cards stay compact and honest while linked PR failures retain evidence", async () => {
  const data = snapshot();
  const card = mount(ChatCard, {
    ...provided(data),
    props: {
      card: { chat, chats: [chat], prs: [], groupId: "group" },
      state: data,
      now: Date.now(),
      collapsed: false,
    },
  });
  expect(card.get(".chat-card__empty").text()).toBe(
    "No active linked pull request. PR checks unavailable.",
  );
  expect(card.get(".chat-card__title a").attributes("href")).toBe(chat.url);
  expect(card.get(".chat-card__subtitle").text()).toBe("Activity unavailable");
  expect(card.find('a[href="#pr-setup"]').exists()).toBe(false);
  await card.setProps({
    card: {
      chat,
      chats: [chat],
      prs: [
        row({
          stale: true,
          checks: {
            ...row().checks,
            build: {
              color: "gray",
              text: "Unavailable",
              detail: "PR fetch failed",
            },
          },
        }),
      ],
      groupId: "group",
    },
  });
  expect(card.find(".chat-card__empty").exists()).toBe(false);
  expect(card.find(".readiness-ring").exists()).toBe(false);
  expect(card.text()).toContain("PR fetch failed");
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

it("copies the selected PR URL, never the chat URL, and isolates late clipboard feedback", async () => {
  let finish: (() => void) | undefined;
  const writeText = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    )
    .mockResolvedValue(undefined);
  vi.stubGlobal("isSecureContext", true);
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  const state = snapshot({
    rows: [
      row(),
      row({ id: 2, url: "https://example.test/pr/2", title: "Second PR" }),
    ],
  });
  const card = { chat, chats: [chat], prs: state.rows, groupId: "group" };
  const wrapper = mount(ChatCard, {
    ...provided(state),
    props: { card, state, now: Date.now(), collapsed: false },
  });
  const copy = () => wrapper.get('button[aria-label="Copy PR link"]');
  await copy().trigger("click");
  expect(writeText).toHaveBeenLastCalledWith(state.rows[0].url);
  await wrapper.findAll('[role="tab"]')[1].trigger("click");
  finish?.();
  await flushPromises();
  expect(wrapper.get('.copy-pr-link [role="status"]').text()).toBe("");
  await copy().trigger("click");
  await flushPromises();
  expect(writeText).toHaveBeenLastCalledWith(state.rows[1].url);
  expect(writeText).not.toHaveBeenCalledWith(chat.url);
  expect(wrapper.get('.copy-pr-link [role="status"]').text()).toBe(
    "PR link copied.",
  );
  await wrapper.setProps({
    card: {
      ...card,
      prs: state.rows.map((pr) => ({ ...pr, title: pr.title + " refreshed" })),
    },
  });
  expect(wrapper.findAll('[role="tab"]')[1].attributes("aria-selected")).toBe(
    "true",
  );
  expect(wrapper.get('.copy-pr-link [role="status"]').text()).toBe(
    "PR link copied.",
  );
});
