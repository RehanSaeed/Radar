import { expect, it } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { row, snapshot, chat, other } from "../test/fixtures";
import { defineComponent, h, ref } from "vue";
import { dashboardGroups, groupChatPrs } from "../../provider/model.mjs";
import ChatCard from "./ChatCard.vue";
import ConversationList from "./ConversationList.vue";
import WorkInventory from "./WorkInventory.vue";
import { provided } from "../test/component-test-setup";

it("renders childless Projects as empty headings without counting them as chats", async () => {
  const data = snapshot({
    groups: [
      {
        id: "project",
        name: "Empty project",
        kind: "Copilot coordination group",
        url: "ghapp://sessions/project",
        chats: [],
      },
    ],
    rows: [],
  });
  const list = mount(ConversationList, {
    ...provided(data),
    props: {
      groups: dashboardGroups(data),
      cards: [],
      state: data,
      now: Date.now(),
      query: "",
      metricFilter: null,
      errors: [],
    },
  });
  expect(list.get("h3").text()).toBe("Empty project (0)");
  expect(list.get("h3 a").attributes("href")).toBe("ghapp://sessions/project");
  expect(list.text()).toContain("No chats in this project.");
  expect(list.text()).not.toContain("No matching chats");
  expect(list.findAllComponents(ChatCard)).toHaveLength(0);
  await list.setProps({ query: "not found" });
  expect(list.find("h3").exists()).toBe(false);
  await list.setProps({ query: "" });
  await list.get("select").setValue("draft");
  expect(list.find("h3").exists()).toBe(false);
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
  expect(
    list
      .findAll(".conversation-list__cards")
      .map((cards) => cards.findAll(":scope > li > article").length),
  ).toEqual([4, 1]);
  expect(list.findAll(".conversation-list__legend > li")).toHaveLength(4);
  await list.setProps({ query: "PR 1" });
  expect(names()).toEqual(["PR 1", "No PR 1"]);
  expect(list.findAll(".conversation-list__cards > li")).toHaveLength(2);
  expect(cards.map((card) => card.chat.name)).toEqual(
    chats.map((item) => item.name),
  );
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
