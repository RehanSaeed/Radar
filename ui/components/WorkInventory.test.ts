import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { row, snapshot } from "../test/fixtures";
import WorkInventory from "./WorkInventory.vue";
import "../test/component-test-setup";

it("only shows PR associations in the issue's own GitHub repository", () => {
  const scope = {
    provider: "github",
    account: "selected",
    organization: "example",
    project: "repo",
    repository: "repo",
  };
  const inventory = mount(WorkInventory, {
    props: {
      now: Date.now(),
      items: [{ id: 1, title: "Issue", scope }],
      rows: [
        row({ id: 2, scope, workItemIds: [1] }),
        row({
          id: 3,
          scope: { ...scope, repository: "other" },
          workItemIds: [1],
        }),
      ],
      query: "",
    },
  });
  expect(inventory.get("article").text()).toContain("#2");
  expect(inventory.get("article").text()).not.toContain("#3");
});

it("work-type sections remain collapsed through refreshed records and new types default open", async () => {
  const data = snapshot();
  const inventory = mount(WorkInventory, {
    props: {
      now: Date.now(),
      items: data.workItems,
      rows: data.rows,
      query: "",
    },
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
      now: Date.now(),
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
  expect(
    inventory.findAll(".work-inventory__inventory > li > article"),
  ).toHaveLength(2);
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
      now: Date.now(),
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
