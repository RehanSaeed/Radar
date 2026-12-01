import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { nextTick } from "vue";
import ConfirmationDialog from "./ConfirmationDialog.vue";
import { provided } from "../test/component-test-setup";
import { chat, row } from "../test/fixtures";

it("opens the reviewed action with accessible scope and prevents cancellation while busy", async () => {
  const { actions, global } = provided();
  const trigger = document.createElement("button");
  trigger.id = "confirm-action";
  actions.fix(row(), chat, trigger, "build");

  const wrapper = mount(ConfirmationDialog, {
    global,
    attachTo: document.body,
  });
  const dialog = wrapper.get("dialog");
  const cancel = wrapper.get('button[type="button"]');
  expect(dialog.element.open).toBe(true);
  expect(document.activeElement).toBe(cancel.element);
  expect(dialog.attributes("aria-labelledby")).toBe(
    wrapper.get("h2").attributes("id"),
  );
  expect(wrapper.get("h2").text()).toContain("broken builds");

  actions.busy = true;
  await nextTick();
  expect(
    wrapper.findAll("button").every((button) => button.element.disabled),
  ).toBe(true);
  const event = new Event("cancel", { cancelable: true });
  dialog.element.dispatchEvent(event);
  expect(event.defaultPrevented).toBe(true);
});
