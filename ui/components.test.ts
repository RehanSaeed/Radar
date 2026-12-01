import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import App from "./App.vue";
import ReadinessRing from "./components/ReadinessRing.vue";
import TooltipPanel from "./components/TooltipPanel.vue";
import RefreshControls from "./components/RefreshControls.vue";
import LinkedWorkSummary from "./components/LinkedWorkSummary.vue";
import WorkMosaic from "./components/WorkMosaic.vue";
import WorkLink from "./components/WorkLink.vue";
import WorkInventory from "./components/WorkInventory.vue";
import ChatActivity from "./components/ChatActivity.vue";
import WorkingIndicator from "./components/WorkingIndicator.vue";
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
import { dashboardGroups, groupChatPrs } from "../provider/model.mjs";
import { actionsKey, createActions } from "./actions";
import { hideTooltip, tooltip } from "./tooltip";
import { calendarTooltip, fixOwner, tint } from "./presentation";
import { avatarFailures, retryFailedAvatars } from "./client";
import { signalEvidence } from "./signal-evidence";
import { chat, other, row, snapshot } from "./test/fixtures";
import type { Snapshot } from "./contracts";
const render = mount;
it("comment portraits stay in their signal rather than creating gaps in every tile", () => {
  const record = row({
    commentAuthors: [{ name: "Synthetic commenter", count: 2 }],
  });
  const state = snapshot({ rows: [record] });
  const props = {
    row: record,
    chat,
    state,
    cardId: "portrait-scope",
    label: "Build status",
  };
  const build = render(SignalTile, {
    props: { ...props, signal: "build" },
    ...provided(state),
  });
  expect(build.find(".signal-breakdown__comment-face").exists()).toBe(false);
  const comments = render(SignalTile, {
    props: { ...props, signal: "comments", label: "Active comments" },
    ...provided(state),
  });
  expect(comments.find(".signal-breakdown__comment-face").exists()).toBe(true);
});
it("GitHub submitted verdicts stay separate from outstanding review requests", () => {
  const github = row({
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
    reviewers: [
      { name: "approved-reviewer", color: "green", verdict: "APPROVED" },
    ],
    evidence: {
      reviewers: [
        {
          name: "requested-reviewer",
          color: "amber",
          verdict: "Review requested",
        },
      ],
    },
    checks: {
      ...row().checks,
      reviewers: { color: "red", text: "1 approved · 1 changes requested" },
    },
  });
  const submitted = signalEvidence(github, "reviewers", "PR reviewers");
  expect(submitted.status).toBe("1 approved · 1 changes requested");
  expect(submitted.people.map((person) => person.name)).toEqual([
    "approved-reviewer",
  ]);
  expect(submitted.tip.entries?.[0]?.detail).toBe("APPROVED");
  expect(submitted.tip.fields.some(([label]) => label === "Required")).toBe(
    false,
  );
  expect(
    signalEvidence(github, "requested", "Review requested").people.map(
      (person) => person.name,
    ),
  ).toEqual(["requested-reviewer"]);
});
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
it("bug mosaic labels retain their type icon and red treatment alongside estimates", () => {
  const mosaic = render(WorkMosaic, {
    props: {
      items: [
        {
          id: 12345678,
          type: "Bug",
          originalEstimate: 8,
          remainingWork: 2,
        },
      ],
    },
  });
  const label = mosaic.get(".work-link--mosaic");
  expect(label.classes()).toContain("work-link--bug");
  expect(label.get(".work-link__work-icon").attributes("viewBox")).toBe(
    "0 0 24 24",
  );
  expect(label.get(".work-link__identity").text()).toBe("#12345678");
  expect(label.get("strong").text()).toBe("2 / 8");
  expect(label.find(".progress-mark").exists()).toBe(false);
});
it("unestimated and zero-estimate badges do not reserve hidden progress space", () => {
  const missing = render(WorkLink, {
    props: {
      item: {
        id: 2,
        type: "User Story",
        remainingWorkState: "missing",
      },
    },
  });
  expect(missing.classes()).not.toContain("work-link--progress");
  expect(missing.text()).toContain("not estimated");
  expect(missing.get(".work-link__identity img").attributes("alt")).toBe(
    "User Story",
  );
  const zero = render(WorkLink, {
    props: {
      item: {
        id: 3,
        type: "Task",
        remainingWork: 0,
        completedWork: 0,
      },
    },
  });
  expect(zero.classes()).not.toContain("work-link--progress");
  const estimated = render(WorkLink, {
    props: {
      item: {
        id: 4,
        type: "Task",
        remainingWork: 2,
        completedWork: 1,
      },
    },
  });
  expect(estimated.classes()).toContain("work-link--progress");
  expect(estimated.get("progress").attributes("value")).toBe("33");
});
it("GitHub cards explain unavailable issue links without claiming no links", () => {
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
  const card = render(ChatCard, {
    props: {
      card: { groupId: "project", chat, chats: [chat], prs: [github] },
      state,
      now: Date.now(),
      collapsed: false,
    },
    ...provided(state),
  });
  expect(card.text()).toContain(
    "Linked GitHub issues are not exposed by this connector",
  );
  expect(card.text()).not.toContain("No directly linked work items");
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
it("state chips show scope counts and toggle independently of work-item search", async () => {
  const inventory = render(WorkInventory, {
    props: {
      listId: "filtered-items",
      items: [
        { id: 1, title: "First task", type: "Task", state: "Active" },
        { id: 2, title: "Second task", type: "Task", state: "Active" },
        { id: 3, title: "New bug", type: "Bug", state: "New" },
      ],
      rows: [],
      query: "",
    },
  });
  const filters = inventory.get('[role="group"]');
  const buttons = filters.findAll("button");
  const [all, active, fresh] = buttons;
  expect(buttons.map((button) => button.text().replace(/\s+/g, " "))).toEqual([
    "All states 3",
    "Active 2",
    "New 1",
  ]);
  expect(
    buttons.every(
      (button) => button.attributes("aria-controls") === "filtered-items",
    ),
  ).toBe(true);
  expect(all.attributes("aria-pressed")).toBe("true");
  await active.trigger("click");
  expect(active.attributes("aria-pressed")).toBe("true");
  expect(inventory.findAll("article")).toHaveLength(2);
  await inventory.setProps({ query: "SECOND" });
  expect(inventory.findAll("article")).toHaveLength(1);
  expect(inventory.get("article").text()).toContain("Second task");
  expect(active.get(".work-inventory__note").text()).toBe("2");
  await fresh.trigger("click");
  expect(inventory.findAll("article")).toHaveLength(0);
  await all.trigger("click");
  expect(all.attributes("aria-pressed")).toBe("true");
  expect(inventory.get("article").text()).toContain("Second task");
  await inventory.setProps({ query: "new" });
  expect(inventory.get("article").text()).toContain("New bug");
  await fresh.trigger("click");
  await fresh.trigger("click");
  expect(fresh.attributes("aria-pressed")).toBe("false");
  expect(all.attributes("aria-pressed")).toBe("true");
  await inventory.setProps({ query: "2" });
  expect(inventory.get("article").text()).toContain("Second task");
  await inventory.setProps({ query: "task" });
  expect(inventory.findAll("article")).toHaveLength(2);
});
it("state chips retain unknown states without inventing filters for empty records", async () => {
  const inventory = render(WorkInventory, {
    props: {
      items: [
        { id: 1, title: "Missing state" },
        { id: 2, title: "Empty state", state: "" },
        { id: 3, title: "Known state", state: "Awaiting external review" },
      ],
      rows: [],
      query: "",
    },
  });
  const unknown = inventory
    .findAll("button")
    .find(
      (button) => button.text().replace(/\s+/g, " ") === "Unknown status 2",
    );
  expect(unknown).toBeDefined();
  await unknown?.trigger("click");
  expect(inventory.findAll("article")).toHaveLength(2);
  expect(inventory.text()).not.toContain("Known state");
  await inventory.setProps({ items: [] });
  expect(inventory.find('[role="group"]').exists()).toBe(false);
  expect(inventory.findAll("button")).toHaveLength(0);
  expect(inventory.text()).toContain("No work-item records returned.");
});
it("reusable working indicators expose indeterminate activity without requiring a chat", async () => {
  const indicator = render(WorkingIndicator);
  expect(indicator.attributes("role")).toBe("progressbar");
  expect(indicator.attributes("aria-label")).toBe("Working");
  expect(indicator.attributes("aria-valuenow")).toBeUndefined();
  await indicator.setProps({ label: "Synchronizing changes" });
  expect(indicator.attributes("aria-label")).toBe("Synchronizing changes");
});
it("chat activity delegates working motion and switches to waiting or hidden states", async () => {
  const indicator = render(ChatActivity, {
    props: { chat: { ...chat, activity: "busy" } },
  });
  const dots = indicator.findAll("span span");
  expect(indicator.findComponent(WorkingIndicator).exists()).toBe(true);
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
  expect(indicator.findComponent(WorkingIndicator).exists()).toBe(false);
  await indicator.setProps({ chat: { ...chat, activity: "idle" } });
  expect(indicator.attributes("hidden")).toBeDefined();
});
it("review feedback control is contextual and explains unavailable messaging and stale evidence", async () => {
  const review = row({
    checks: {
      ...row().checks,
      comments: { color: "red", text: "2 active comments" },
    },
    evidence: { threads: { active: 1, other: 0 } },
    commentAuthors: [{ name: "Synthetic reviewer", count: 2 }],
  });
  const data = snapshot({ rows: [review] });
  const { actions, global } = provided(data);
  const button = render(FixButton, {
    props: { row: review, chat, state: data, cardId: "card", kind: "review" },
    global,
  });
  expect(button.get("button").attributes("aria-label")).toBe(
    "Ask agent to address review feedback for PR #1",
  );
  actions.messaging = false;
  await button.vm.$nextTick();
  expect(button.get("button").attributes("disabled")).toBeDefined();
  expect(button.attributes("aria-label")).toContain(
    "does not expose chat messaging",
  );
  actions.messaging = true;
  await button.setProps({ row: { ...review, stale: true } });
  expect(button.get("button").attributes("disabled")).toBeDefined();
  expect(button.attributes("aria-label")).toContain(
    "update the review feedback",
  );
  await button.setProps({
    row: { ...review, evidence: { threads: { active: 0, other: 0 } } },
  });
  expect(button.find("button").exists()).toBe(false);
});
it("shows the review action on the comments signal for active ADO threads", () => {
  const review = row({
    checks: {
      ...row().checks,
      comments: { color: "red", text: "2 active comments" },
    },
    evidence: { threads: { active: 1, other: 0 } },
    commentAuthors: [{ name: "Synthetic reviewer", count: 2 }],
  });
  const data = snapshot({ rows: [review] });
  const { global } = provided(data);
  const tile = render(SignalTile, {
    props: {
      row: review,
      signal: "comments",
      label: "Active comments",
      chat,
      state: data,
      cardId: "card",
    },
    global,
  });
  expect(tile.get("button").attributes("aria-label")).toBe(
    "Ask agent to address review feedback for PR #1",
  );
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
  const avatar = render(PersonAvatar, {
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
  const avatar = render(PersonAvatar, {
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
    const tile = render(SignalTile, {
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
  const summary = render(LinkedWorkSummary, {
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
  const app = render(App);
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
  const app = render(App);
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
  const controls = render(RefreshControls, {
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
  const panel = render(TooltipPanel);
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
  const controls = render(RefreshControls, {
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
  const app = render(App);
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
  const list = render(ConversationList, {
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
  const list = render(ConversationList, {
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
  const inventory = render(WorkInventory, {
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
  const card = render(ChatCard, {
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
  const card = render(ChatCard, {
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
  const app = render(App);
  await flushPromises();
  expect(
    app
      .findAll("h3")
      .filter((heading) => heading.text() === project.name + " (1)"),
  ).toHaveLength(1);
  const projectLink = app.get("h3 .conversation-list__group-link");
  expect(projectLink.text()).toBe(project.name);
  expect(projectLink.attributes("href")).toBe(project.url);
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
  const app = render(App);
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
