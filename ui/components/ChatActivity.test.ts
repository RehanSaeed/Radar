import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { chat } from "../test/fixtures";
import ChatActivity from "./ChatActivity.vue";
import WorkingIndicator from "./WorkingIndicator.vue";
import "../test/component-test-setup";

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
