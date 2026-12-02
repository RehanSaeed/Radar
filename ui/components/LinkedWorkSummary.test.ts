import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { snapshot, chat } from "../test/fixtures";
import EstimateButton from "./EstimateButton.vue";
import LinkedWorkSummary from "./LinkedWorkSummary.vue";
import { provided } from "../test/component-test-setup";

it("hides estimates for GitHub-only cards and excludes GitHub issues from mixed totals and actions", async () => {
  const data = snapshot();
  const github = {
    id: 17,
    type: "Issue",
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
  };
  const summary = mount(LinkedWorkSummary, {
    ...provided(data),
    props: { items: [github], chat, cardId: "card" },
  });
  expect(summary.text()).toContain("#17");
  expect(summary.find(".linked-work-summary__totals").exists()).toBe(false);
  expect(summary.findComponent(EstimateButton).exists()).toBe(false);

  await summary.setProps({ items: [data.workItems[0], github] });
  expect(summary.get(".linked-work-summary__values").text()).toBe(
    "2(remaining)/4(total)",
  );
  expect(summary.getComponent(EstimateButton).props("items")).toEqual([
    data.workItems[0],
  ]);
});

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

it("nests confirmed tasks under their story without counting the parent estimate", () => {
  const data = snapshot();
  const items = [
    {
      id: 1,
      type: "User Story",
      title: "Synthetic story",
      remainingWork: 90,
      originalEstimate: 100,
    },
    {
      id: 2,
      type: "Task",
      title: "Synthetic child",
      parentId: 1,
      remainingWork: 20,
      originalEstimate: 38,
      completedWork: 18,
    },
    {
      id: 3,
      type: "Task",
      title: "Unrelated task",
      remainingWork: 2,
      originalEstimate: 4,
      completedWork: 2,
    },
    {
      id: 4,
      type: "Task",
      title: "Different organization",
      parentId: 1,
      scope: { organization: "other", project: "p", repository: "r" },
    },
  ];
  const summary = mount(LinkedWorkSummary, {
    ...provided(data),
    props: { items, chat, cardId: "stable-card" },
  });
  const story = summary.get(".linked-work-summary__story");
  expect(story.attributes("aria-label")).toBe("User story and linked tasks");
  expect(story.text()).not.toContain("Linked tasks");
  expect(story.text()).toContain("Synthetic story");
  expect(story.text()).toContain("#2");
  expect(story.text()).toContain("Synthetic child");
  expect(story.text()).not.toContain("#3");
  expect(story.text()).not.toContain("#4");
  expect(summary.get(".linked-work-summary__values").text()).toBe(
    "≥ 22(remaining)/≥ 42(total)",
  );
  expect(summary.getComponent(EstimateButton).props("items")).toEqual(items);
});

it("counts a child estimate without treating an unestimated parent as missing", () => {
  const summary = mount(LinkedWorkSummary, {
    ...provided(snapshot()),
    props: {
      items: [
        { id: 1, type: "User Story", title: "Story" },
        {
          id: 2,
          type: "Task",
          parentId: 1,
          remainingWork: 20,
          originalEstimate: 38,
        },
      ],
      chat,
      cardId: "card",
    },
  });
  expect(summary.get(".linked-work-summary__values").text()).toBe(
    "20(remaining)/38(total)",
  );
});
