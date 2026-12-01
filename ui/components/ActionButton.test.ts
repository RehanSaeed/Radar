import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ActionButton from "./ActionButton.vue";
import type { Tooltip } from "../contracts";
import "../test/component-test-setup";

const tip: Tooltip = {
  source: "Synthetic evidence",
  title: "Build",
  fields: [["Status", "Failed", "red"]],
};

it("emits the invoking button and makes unavailable actions focusable with a reason", async () => {
  const action = mount(ActionButton, {
    props: { id: "action", label: "Retry build", kind: "build", tip },
  });
  const button = action.get("button");
  await button.trigger("click");
  expect(action.emitted("activate")?.[0]?.[0]).toBe(button.element);
  expect(button.attributes("aria-label")).toBe("Retry build");

  await action.setProps({ reason: "No verified owner" });
  expect(action.get("span").attributes("tabindex")).toBe("0");
  expect(action.get("span").attributes("aria-label")).toBe(
    "Retry build: No verified owner",
  );
  expect(action.get("button").element.disabled).toBe(true);
});
