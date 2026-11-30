import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { enableAutoUnmount, flushPromises, mount } from "@vue/test-utils";
import { ref } from "vue";
import App from "./App.vue";
import ReadinessRing from "./components/ReadinessRing.vue";
import TooltipPanel from "./components/TooltipPanel.vue";
import WorkInventory from "./components/WorkInventory.vue";
import ChatActivity from "./components/ChatActivity.vue";
import ChatCard from "./components/ChatCard.vue";
import FixButton from "./components/FixButton.vue";
import EstimateButton from "./components/EstimateButton.vue";
import ActivityCalendar from "./components/ActivityCalendar.vue";
import Avatar from "./components/Avatar.vue";
import SafeLink from "./components/SafeLink.vue";
import { actionsKey, createActions } from "./actions";
import { hideTooltip, tooltip } from "./tooltip";
import { calendarTooltip, fixOwner, tint } from "./presentation";
import { avatarFailures } from "./client";
import { chat, other, row, snapshot } from "./test/fixtures";
import type { Snapshot } from "./contracts";

const render = mount;
enableAutoUnmount(afterEach);
function provided(data = snapshot()) {
  const actions = createActions(ref<Snapshot | undefined>(data), ref(false));
  actions.messaging = true;
  return { actions, global: { provide: { [actionsKey as symbol]: actions } } };
}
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
      .findAll(".tooltip-chip .dot")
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
    .find((item) => item.get("summary").text().includes("Task"))!;
  expect(task.element.open).toBe(false);
  expect(
    inventory
      .findAll("details")
      .find((item) => item.get("summary").text().includes("Bug"))!.element.open,
  ).toBe(true);
});
it("working indicators fill two columns of four dots bottom-to-top without inventing a percentage", async () => {
  const indicator = render(ChatActivity, {
    props: { chat: { ...chat, activity: "busy" } },
  });
  const dots = indicator.findAll("span span");
  expect(dots).toHaveLength(8);
  const styles = dots.map((dot) => (dot.element as HTMLElement).style);
  expect(
    new Set(styles.map((style) => style.getPropertyValue("--x"))).size,
  ).toBe(2);
  expect(
    new Set(styles.map((style) => style.getPropertyValue("--y"))).size,
  ).toBe(4);
  const ordered = [...styles].sort(
    (a, b) =>
      Number(a.getPropertyValue("--i")) - Number(b.getPropertyValue("--i")),
  );
  expect(ordered[0].getPropertyValue("--y")).toBe("13");
  expect(ordered[7].getPropertyValue("--y")).toBe("1");
  expect(indicator.attributes("aria-valuenow")).toBeUndefined();
  await indicator.setProps({
    chat: { ...chat, activity: "busy", needsInput: true },
  });
  expect(indicator.classes()).toContain("waiting");
  expect(indicator.classes()).not.toContain("is-working");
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
      cardId: "card",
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
        cardId: "card",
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
    props: { chat, items: data.workItems, cardId: "card" },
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
        cardId: "card",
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
  const avatar = render(Avatar, {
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
  expect(app.findAll(".project-heading")).toHaveLength(1);
  expect(app.findAll(".chat-title")).toHaveLength(1);
  expect(app.get(".chat-title").text()).toContain(chat.name);
  expect(app.get(".chat-title").text()).not.toContain(project.name);
  expect(app.findAll(".stat dd")[1].text()).toBe("1");
  expect(app.get("#work").text()).toContain("Synthetic work");
  await app.get('input[type="checkbox"]').setValue(false);
  expect(app.findAll(".stat dd")[1].text()).toBe("0");
  await app.get(".project-options button").trigger("click");
  expect(app.findAll(".stat dd")[1].text()).toBe("1");
});
it("unsafe link protocols become inert text instead of executable anchors", () => {
  const link = render(SafeLink, {
    props: { href: "javascript:alert(1)" },
    slots: { default: "Source" },
  });
  expect(link.find("a").exists()).toBe(false);
  expect(link.text()).toBe("Source");
});
