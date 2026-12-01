import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import WorkLink from "./WorkLink.vue";
import { snapshot } from "../test/fixtures";
import "../test/component-test-setup";

it("unestimated and zero-estimate badges do not reserve hidden progress space", () => {
  const missing = mount(WorkLink, {
    props: {
      item: { id: 2, type: "User Story", remainingWorkState: "missing" },
    },
  });
  expect(missing.classes()).not.toContain("work-link--progress");
  expect(missing.text()).toContain("not estimated");
  expect(missing.get(".work-link__identity img").attributes("alt")).toBe(
    "User Story",
  );
  const zero = mount(WorkLink, {
    props: {
      item: { id: 3, type: "Task", remainingWork: 0, completedWork: 0 },
    },
  });
  expect(zero.classes()).not.toContain("work-link--progress");
  const estimated = mount(WorkLink, {
    props: {
      item: { id: 4, type: "Task", remainingWork: 2, completedWork: 1 },
    },
  });
  expect(estimated.classes()).toContain("work-link--progress");
  expect(estimated.get("progress").attributes("value")).toBe("33");
});

it("shows the recorded title and estimate, preserving unavailable estimates and unsafe URLs", async () => {
  const item = snapshot().workItems[0];
  const link = mount(WorkLink, { props: { item, full: true } });
  expect(link.get("a").attributes("href")).toBe(item.url);
  expect(link.text()).toContain("Synthetic work");
  expect(link.text()).toContain("2");

  await link.setProps({
    item: {
      ...item,
      url: "javascript:alert(1)",
      originalEstimate: null,
      completedWork: null,
      remainingWork: null,
    },
  });
  expect(link.find("a").exists()).toBe(false);
  expect(link.get("span").text()).toContain("estimate unavailable");
});
