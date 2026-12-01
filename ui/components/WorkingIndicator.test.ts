import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import WorkingIndicator from "./WorkingIndicator.vue";
import "../test/component-test-setup";

it("reusable working indicators expose indeterminate activity without requiring a chat", async () => {
  const indicator = mount(WorkingIndicator);
  expect(indicator.attributes("role")).toBe("progressbar");
  expect(indicator.attributes("aria-label")).toBe("Working");
  expect(indicator.attributes("aria-valuenow")).toBeUndefined();
  await indicator.setProps({ label: "Synchronizing changes" });
  expect(indicator.attributes("aria-label")).toBe("Synchronizing changes");
});
