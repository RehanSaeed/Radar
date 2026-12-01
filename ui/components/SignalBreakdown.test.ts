import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import SignalBreakdown from "./SignalBreakdown.vue";
import { row } from "../test/fixtures";
import "../test/component-test-setup";

it("keeps reviewer and thread details available as accessible evidence", () => {
  const person = {
    name: "Synthetic reviewer",
    color: "amber" as const,
    required: true,
    verdict: "Pending",
    count: 2,
  };
  const breakdown = mount(SignalBreakdown, {
    props: {
      row: row({
        commentAuthors: [person],
        evidence: { threads: { active: 2, other: 3 } },
      }),
      signal: "comments",
      people: [person],
      parts: [{ color: "red", count: 2, label: "Synthetic reviewer" }],
    },
  });
  expect(
    breakdown.get(
      '[aria-label="Synthetic reviewer — 2 active-thread comments"]',
    ),
  ).toBeDefined();
  expect(breakdown.get('[role="img"]').attributes("aria-label")).toBe(
    "2 Synthetic reviewer",
  );
  expect(breakdown.text()).toContain("3 other threads");
});
