import { describe, expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ReadinessRing from "./components/ReadinessRing.vue";
import TooltipPanel from "./components/TooltipPanel.vue";
import WorkInventory from "./components/WorkInventory.vue";
import ChatActivity from "./components/ChatActivity.vue";
import WorkingIndicator from "./components/WorkingIndicator.vue";
import FixButton from "./components/FixButton.vue";
import EstimateButton from "./components/EstimateButton.vue";
import SignalTile from "./components/SignalTile.vue";
import { tooltip } from "./tooltip";
import { fixOwner, tint } from "./presentation";
import { chat, other, row, snapshot } from "./test/fixtures";
import { provided } from "./test/component-test-setup";

it("readiness rings expose coloured rich counts on hover and keyboard focus", async () => {
  const ring = mount(ReadinessRing, {
    props: { counts: { green: 5, amber: 1, red: 2, gray: 0 } },
  });
  mount(TooltipPanel);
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
  const panel = mount(TooltipPanel);
  const ring = mount(ReadinessRing, {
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
  const inventory = mount(WorkInventory, {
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
  const inventory = mount(WorkInventory, {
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
  const inventory = mount(WorkInventory, {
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
  const indicator = mount(WorkingIndicator);
  expect(indicator.attributes("role")).toBe("progressbar");
  expect(indicator.attributes("aria-label")).toBe("Working");
  expect(indicator.attributes("aria-valuenow")).toBeUndefined();
  await indicator.setProps({ label: "Synchronizing changes" });
  expect(indicator.attributes("aria-label")).toBe("Synchronizing changes");
});

it("chat activity delegates working motion and switches to waiting or hidden states", async () => {
  const indicator = mount(ChatActivity, {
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
  const button = mount(FixButton, {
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
  const tile = mount(SignalTile, {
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
  const button = mount(FixButton, {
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
    const button = mount(FixButton, {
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
  const button = mount(EstimateButton, {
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
    const button = mount(EstimateButton, {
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
