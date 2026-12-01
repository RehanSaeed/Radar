import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { snapshot, chat } from "../test/fixtures";
import EstimateButton from "./EstimateButton.vue";
import LinkedWorkSummary from "./LinkedWorkSummary.vue";
import { provided } from "../test/component-test-setup";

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
