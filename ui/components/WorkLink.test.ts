import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import WorkLink from "./WorkLink.vue";
import { snapshot } from "../test/fixtures";
import "../test/component-test-setup";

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
