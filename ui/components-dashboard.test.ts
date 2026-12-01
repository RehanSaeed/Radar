import { expect, it, vi } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import App from "./App.vue";
import ReadinessRing from "./components/ReadinessRing.vue";
import TooltipPanel from "./components/TooltipPanel.vue";
import RefreshControls from "./components/RefreshControls.vue";
import LinkedWorkSummary from "./components/LinkedWorkSummary.vue";
import WorkInventory from "./components/WorkInventory.vue";
import ChatCard from "./components/ChatCard.vue";
import EstimateButton from "./components/EstimateButton.vue";
import SafeLink from "./components/SafeLink.vue";
import GroupSelector from "./components/GroupSelector.vue";
import ProjectActivity from "./components/ProjectActivity.vue";
import ConversationList from "./components/ConversationList.vue";
import { dashboardGroups, groupChatPrs } from "../provider/model.mjs";
import { tooltip } from "./tooltip";
import { chat, other, row, snapshot } from "./test/fixtures";
import { provided } from "./test/component-test-setup";

it("linked-work extraction preserves partial totals, unknown estimates and action identity", async () => {
  const data = snapshot();
  const items = [
    data.workItems[0],
    {
      id: 2,
      url: "https://example.test/work/2",
      title: "Unknown estimate",
      type: "Task",
      state: "Active",
    },
  ];
  const summary = mount(LinkedWorkSummary, {
    ...provided(data),
    props: { items, chat, cardId: "stable-card" },
  });
  expect(summary.get(".linked-work-summary__values").text()).toBe(
    "≥ 2(remaining)/≥ 4(total)",
  );
  expect(
    summary.get(".linked-work-summary__totals").attributes("title"),
  ).toContain("partial estimates");
  expect(summary.getComponent(EstimateButton).props()).toMatchObject({
    chat,
    items,
    cardId: "stable-card",
  });
  await summary.setProps({ items: [items[1]] });
  expect(summary.get(".linked-work-summary__values").text()).toBe(
    "?(remaining)/?(total)",
  );
  await summary.setProps({ items: [] });
  expect(summary.text()).toBe("No directly linked work items");
  expect(summary.findComponent(EstimateButton).exists()).toBe(false);
});

it("removes the requested overview without hiding discovery gaps or unlinked chats", async () => {
  const data = snapshot({
    rows: [],
    workItems: [],
    errors: ["Discovery gap: no verified PR association."],
  });
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(new Response(JSON.stringify(data))),
  );
  const app = mount(App);
  await flushPromises();
  expect(app.find("#pr-setup").exists()).toBe(false);
  expect(app.find(".radar__overview").exists()).toBe(false);
  expect(app.findComponent({ name: "PortfolioChart" }).exists()).toBe(false);
  expect(app.text()).not.toMatch(/Set up pull requests|Every selected PR/);
  expect(app.get('[role="alert"]').text()).toContain("Discovery gap:");
  expect(app.get("h1").text()).toBe("Radar");
  expect(app.get("h1").classes()).toContain("u-visually-hidden");
  expect(app.findAll("h1")).toHaveLength(1);
  expect(app.get(".chat-card").text()).toContain("PR checks unavailable.");
  expect(app.findComponent(ReadinessRing).exists()).toBe(false);
  expect(app.find('a[href="#pr-setup"]').exists()).toBe(false);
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
  const app = mount(App);
  await flushPromises();
  const nav = app.get("nav");
  expect(nav.get('a[href="#overview"] img').attributes("alt")).toBe("");
  expect(nav.get('a[aria-current="location"]').text()).toBe("Contributions");
  expect(app.get("#overview").attributes("aria-label")).toBe("Contributions");
  expect(app.get("#overview h2").text()).toBe("Contributions");
  const projectsLink = nav.get('a[href="#chats"]');
  expect(projectsLink.text()).toBe("Projects & Sessions");
  await projectsLink.trigger("click");
  expect(projectsLink.attributes("aria-current")).toBe("location");
  expect(nav.get('a[href="#work"]').text()).toBe("Work Items");
  expect(app.get("#chats h2").text()).toBe("Projects & Sessions");
  expect(app.get("#chats fieldset").text()).toContain("All groups");
  expect(app.get("#chats legend").classes()).toContain("u-visually-hidden");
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

it("refresh help stays associated and updates live while the control is focused", async () => {
  vi.useFakeTimers();
  const controls = mount(RefreshControls, {
    attachTo: document.body,
    props: {
      loaded: true,
      enabled: false,
      refreshing: false,
      saving: false,
      timestamp: "Last refresh: first observation",
      activityFreshness: "Automatic chat-activity refresh is off.",
    },
  });
  const panel = mount(TooltipPanel);
  const toggle = controls.get<HTMLButtonElement>('[role="switch"]');
  toggle.element.focus();
  await flushPromises();
  expect(panel.get('[role="tooltip"]').text()).toContain("first observation");
  expect(toggle.attributes("aria-describedby")).toBe("workTooltip");
  expect(toggle.attributes("title")).toBeUndefined();
  await toggle.trigger("mouseleave");
  await vi.advanceTimersByTimeAsync(250);
  expect(panel.find('[role="tooltip"]').exists()).toBe(true);
  await controls.setProps({
    enabled: true,
    timestamp: "Last refresh: newer observation",
    activityFreshness: "Chat activity: last observed now.",
  });
  expect(panel.text()).toContain("newer observation");
  expect(panel.text()).toContain("last observed now");
  expect(panel.text()).not.toContain("first observation");
  expect(toggle.attributes("aria-checked")).toBe("true");
  await toggle.trigger("keydown", { key: "Escape" });
  expect(panel.find('[role="tooltip"]').exists()).toBe(false);
  expect(toggle.attributes("aria-describedby")).toBeUndefined();
  toggle.element.blur();
  await toggle.trigger("mouseenter");
  expect(panel.find('[role="tooltip"]').exists()).toBe(true);
  await toggle.trigger("mouseleave");
  await vi.advanceTimersByTimeAsync(250);
  expect(panel.find('[role="tooltip"]').exists()).toBe(false);
});

it("unavailable refresh controls explain loading and busy state without firing duplicate actions", async () => {
  const controls = mount(RefreshControls, {
    props: {
      loaded: false,
      enabled: false,
      refreshing: false,
      saving: false,
      timestamp: "Loading saved snapshot...",
      activityFreshness: "Checking live chat activity...",
    },
  });
  const toggle = controls.get('[role="switch"]');
  const manual = controls.get('button:not([role="switch"])');
  expect(manual.text()).toBe("Loading...");
  await toggle.trigger("click");
  await manual.trigger("click");
  expect(controls.emitted()).not.toHaveProperty("toggle");
  expect(controls.emitted()).not.toHaveProperty("refresh");
  await controls.setProps({ loaded: true, saving: true, refreshing: true });
  expect(toggle.attributes("aria-disabled")).toBe("true");
  expect(toggle.attributes("aria-busy")).toBe("true");
  expect(toggle.text()).toContain("Saving...");
  expect(manual.text()).toBe("Refreshing...");
  expect(manual.attributes("aria-busy")).toBe("true");
  await manual.trigger("focusin");
  expect(tooltip.value?.content.fields).toContainEqual([
    "Availability",
    "A snapshot refresh is in progress.",
  ]);
  await toggle.trigger("click");
  await manual.trigger("click");
  expect(controls.emitted()).not.toHaveProperty("toggle");
  expect(controls.emitted()).not.toHaveProperty("refresh");
  await controls.setProps({ saving: false, refreshing: false });
  await toggle.trigger("click");
  await manual.trigger("click");
  expect(controls.emitted("toggle")).toHaveLength(1);
  expect(controls.emitted("refresh")).toHaveLength(1);
});

it("refresh status stays in help while actionable activity and preference failures stay visible", async () => {
  const data = snapshot();
  const fetcher = vi.fn((path: string) => {
    if (path === "/preferences" || path === "/activity")
      return Promise.reject(Error("Permission denied"));
    return Promise.resolve(new Response(JSON.stringify(data)));
  });
  vi.stubGlobal("fetch", fetcher);
  const app = mount(App);
  await flushPromises();
  expect(app.text()).not.toContain("Last refresh:");
  expect(app.text()).not.toContain("Automatic chat-activity refresh is off.");
  await app.get('[role="switch"]').trigger("click");
  await flushPromises();
  expect(app.get('[role="switch"]').attributes("aria-checked")).toBe("false");
  expect(app.get('[role="alert"]').text()).toContain(
    "Could not save refresh preference:",
  );
  await app.get('nav button:not([role="switch"])').trigger("click");
  await flushPromises();
  const errors = app.get('[role="alert"]').text();
  expect(errors).toContain("Live chat activity unavailable:");
  expect(errors).toContain("Permission denied");
});

it("orders PR-linked cards first within each group without disturbing peer order", async () => {
  const chats = ["No PR 1", "PR 1", "No PR 2", "PR 2", "Other group"].map(
    (name, index) => ({
      id: String(index),
      name,
      url: `ghapp://session/${String(index)}`,
    }),
  );
  const data = snapshot({
    groups: [
      {
        id: "first",
        name: "First",
        kind: "Coordinator",
        chats: chats.slice(0, 4),
      },
      { id: "second", name: "Second", kind: "Coordinator", chats: [chats[4]] },
    ],
  });
  const cards = chats.map((item, index) => ({
    chat: item,
    chats: [item],
    groupId: index === 4 ? "second" : "first",
    prs: index === 1 || index === 3 ? [row({ id: index })] : [],
  }));
  const list = mount(ConversationList, {
    ...provided(data),
    props: {
      groups: dashboardGroups(data),
      cards,
      state: data,
      now: Date.now(),
      query: "",
      metricFilter: null,
      errors: [],
    },
  });
  const names = () =>
    list
      .findAll(".chat-card__title .chat-card__link")
      .map((link) => link.text());
  expect(names()).toEqual([
    "PR 1",
    "PR 2",
    "No PR 1",
    "No PR 2",
    "Other group",
  ]);
  await list.setProps({ query: "PR 1" });
  expect(names()).toEqual(["PR 1", "No PR 1"]);
  expect(cards.map((card) => card.chat.name)).toEqual(
    chats.map((item) => item.name),
  );
});

it("group heading counts distinct visible chats rather than PR cards", async () => {
  const data = snapshot({
    rows: [row({ sessions: [chat, other] })],
    groups: [
      {
        id: "group",
        name: "Synthetic group",
        kind: "Copilot coordination group",
        url: null,
        chats: [chat, other, other],
      },
    ],
  });
  const groups = dashboardGroups(data);
  const list = mount(ConversationList, {
    ...provided(data),
    props: {
      groups,
      cards: groupChatPrs(groups, data.rows),
      state: data,
      now: Date.now(),
      query: "",
      metricFilter: null,
      errors: [],
    },
  });
  expect(list.findAllComponents(ChatCard)).toHaveLength(1);
  const heading = list.get("h3");
  expect(heading.text()).toBe("Synthetic group (2)");
  expect(heading.get("small").attributes("aria-label")).toBe("2 chats");
  expect(list.text()).not.toContain("Copilot coordination group");
  expect(list.text()).not.toContain("1 cards");
  await list.setProps({ query: "no matching chat" });
  expect(list.find("h3").exists()).toBe(false);
  await list.setProps({ query: "" });
  expect(list.get("h3 small").text()).toBe("(2)");
  expect(list.find("h3 svg").exists()).toBe(false);
  const ungrouped = {
    ...groups[0],
    id: "ungrouped",
    name: "Ungrouped chats",
    url: null,
  };
  await list.setProps({
    groups: [ungrouped],
    cards: groupChatPrs([ungrouped], data.rows),
  });
  expect(list.get("h3").text()).toBe("Ungrouped chats (2)");
  expect(list.get("h3 svg").attributes("aria-hidden")).toBe("true");
  expect(list.get("h3 svg").attributes("fill")).toBe("none");
  expect(list.get("h3 small").attributes("aria-label")).toBe("2 chats");
  const inventory = mount(WorkInventory, {
    props: {
      listId: "hierarchy",
      items: data.workItems,
      rows: data.rows,
      query: "",
    },
  });
  expect(inventory.get("summary h3").text()).toContain("Task");
  expect(inventory.get("h4").text()).toContain("Active");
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
  expect(card.findComponent(ReadinessRing).exists()).toBe(false);
  expect(card.get(".chat-card__empty").text()).toBe(
    "No linked pull request. PR checks unavailable.",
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
  expect(card.findComponent(ReadinessRing).exists()).toBe(true);
  expect(card.text()).toContain("PR fetch failed");
});

it("project coordinators remain headings while project-owned PRs scope work items", async () => {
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
  const app = mount(App);
  await flushPromises();
  expect(
    app
      .findAll("h3")
      .filter((heading) => heading.text().startsWith(project.name + " ↗")),
  ).toHaveLength(1);
  expect(app.findAll(".chat-card__title")).toHaveLength(1);
  expect(app.get(".chat-card__title").text()).toContain(chat.name);
  expect(app.get(".chat-card__title").text()).not.toContain(project.name);
  expect(app.get(".conversation-list__group-count").text()).toBe("(1)");
  expect(app.get("#work").text()).toContain("Synthetic work");
  await app.get('input[type="checkbox"]').setValue(false);
  expect(app.findAll(".conversation-list__group-count")).toHaveLength(0);
  await app.getComponent(GroupSelector).get("button").trigger("click");
  expect(app.get(".conversation-list__group-count").text()).toBe("(1)");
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
  const app = mount(App);
  await flushPromises();
  const heading = app
    .findAll("h3")
    .find((element) => element.text() === "Ungrouped chats (1)");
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
  const host = mount(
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
  const host = mount(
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
  const host = mount(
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
  const list = mount(ConversationList, {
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
  const list = mount(ConversationList, {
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
  const link = mount(SafeLink, {
    props: { href: "javascript:alert(1)" },
    slots: { default: "Source" },
  });
  expect(link.find("a").exists()).toBe(false);
  expect(link.text()).toBe("Source");
});
