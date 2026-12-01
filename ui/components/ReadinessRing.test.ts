import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { tooltip } from "../tooltip";
import ReadinessRing from "./ReadinessRing.vue";
import TooltipPanel from "./TooltipPanel.vue";
import "../test/component-test-setup";

it("readiness rings expose coloured rich counts on hover and keyboard focus", async () => {
  const ring = mount(ReadinessRing, {
    props: { counts: { green: 5, amber: 1, red: 2, gray: 0 } },
  });
  mount(TooltipPanel);
  expect(ring.attributes("tabindex")).toBe("0");
  expect(ring.find("title").exists()).toBe(false);
  await ring.trigger("focusin");
  expect(tooltip.value?.content.fields.map((field) => field.slice(1))).toEqual([
    [5, "green"],
    [1, "amber"],
    [2, "red"],
    [0, "gray"],
  ]);
  await ring.trigger("keydown", { key: "Escape" });
  expect(tooltip.value).toBeUndefined();
  await ring.trigger("mouseenter");
  expect(tooltip.value?.content.title).toBe("2 checks need action");
});
