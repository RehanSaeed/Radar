import { expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { tooltip } from "../tooltip";
import TooltipPanel from "./TooltipPanel.vue";
import RefreshControls from "./RefreshControls.vue";
import "../test/component-test-setup";

it("refresh help stays associated and updates live while the control is focused", async () => {
  vi.useFakeTimers();
  const controls = mount(RefreshControls, {
    attachTo: document.body,
    props: {
      loaded: true,
      enabled: false,
      refreshing: false,
      saving: false,
      timestamp: "Last refresh: first observation",
      activityFreshness: "Automatic chat-activity refresh is off.",
    },
  });
  const panel = mount(TooltipPanel);
  const toggle = controls.get<HTMLButtonElement>('[role="switch"]');
  toggle.element.focus();
  await flushPromises();
  expect(panel.get('[role="tooltip"]').text()).toContain("first observation");
  expect(toggle.attributes("aria-describedby")).toBe("workTooltip");
  expect(toggle.attributes("title")).toBeUndefined();
  await toggle.trigger("mouseleave");
  await vi.advanceTimersByTimeAsync(250);
  expect(panel.find('[role="tooltip"]').exists()).toBe(true);
  await controls.setProps({
    enabled: true,
    timestamp: "Last refresh: newer observation",
    activityFreshness: "Chat activity: last observed now.",
  });
  expect(panel.text()).toContain("newer observation");
  expect(panel.text()).toContain("last observed now");
  expect(panel.text()).not.toContain("first observation");
  expect(toggle.attributes("aria-checked")).toBe("true");
  await toggle.trigger("keydown", { key: "Escape" });
  expect(panel.find('[role="tooltip"]').exists()).toBe(false);
  expect(toggle.attributes("aria-describedby")).toBeUndefined();
  toggle.element.blur();
  await toggle.trigger("mouseenter");
  expect(panel.find('[role="tooltip"]').exists()).toBe(true);
  await toggle.trigger("mouseleave");
  await vi.advanceTimersByTimeAsync(250);
  expect(panel.find('[role="tooltip"]').exists()).toBe(false);
});

it("unavailable refresh controls explain loading and busy state without firing duplicate actions", async () => {
  const controls = mount(RefreshControls, {
    props: {
      loaded: false,
      enabled: false,
      refreshing: false,
      saving: false,
      timestamp: "Loading saved snapshot...",
      activityFreshness: "Checking live chat activity...",
    },
  });
  const toggle = controls.get('[role="switch"]');
  const manual = controls.get('button:not([role="switch"])');
  expect(manual.text()).toBe("Loading...");
  await toggle.trigger("click");
  await manual.trigger("click");
  expect(controls.emitted()).not.toHaveProperty("toggle");
  expect(controls.emitted()).not.toHaveProperty("refresh");
  await controls.setProps({ loaded: true, saving: true, refreshing: true });
  expect(toggle.attributes("aria-disabled")).toBe("true");
  expect(toggle.attributes("aria-busy")).toBe("true");
  expect(toggle.text()).toContain("Saving...");
  expect(manual.text()).toBe("Refreshing...");
  expect(manual.attributes("aria-busy")).toBe("true");
  await manual.trigger("focusin");
  expect(tooltip.value?.content.fields).toContainEqual([
    "Availability",
    "A snapshot refresh is in progress.",
  ]);
  await toggle.trigger("click");
  await manual.trigger("click");
  expect(controls.emitted()).not.toHaveProperty("toggle");
  expect(controls.emitted()).not.toHaveProperty("refresh");
  await controls.setProps({ saving: false, refreshing: false });
  await toggle.trigger("click");
  await manual.trigger("click");
  expect(controls.emitted("toggle")).toHaveLength(1);
  expect(controls.emitted("refresh")).toHaveLength(1);
});
