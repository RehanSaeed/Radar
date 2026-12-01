import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ReadinessRing from "./ReadinessRing.vue";
import TooltipPanel from "./TooltipPanel.vue";
import { tint } from "../presentation";
import "../test/component-test-setup";

it("tooltip chips retain readable text, validate colours and hide decorative indicators", async () => {
  const panel = mount(TooltipPanel);
  const ring = mount(ReadinessRing, {
    props: { counts: { green: 5, amber: 1, red: 2, gray: 0 } },
  });
  await ring.trigger("focusin");
  expect(
    panel
      .findAll(".evidence-tooltip__chip .radar-status__dot")
      .every((dot) => dot.attributes("aria-hidden") === "true"),
  ).toBe(true);
  expect(panel.text()).toContain("Passing5");
  expect(tint("#cc1234")).toBe("#cc1234");
  expect(tint("invalid")).toBe("var(--gray)");
});
