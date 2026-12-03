import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { tooltip, hideTooltip } from "../tooltip";
import ActivityCalendar from "./ActivityCalendar.vue";
import { calendarTooltip } from "../presentation";
import "../test/component-test-setup";

it("GitHub calendar cells expose rich hover, focus and click interaction including missing counts", async () => {
  const day = { date: "2026-11-26", count: null };
  const frame = mount(ActivityCalendar, {
    props: {
      days: [day],
      prefix: "github",
      unit: "contributions",
      sources: [],
    },
  });
  const cell = frame.get("button");
  expect(cell.attributes("disabled")).toBeUndefined();
  expect(cell.attributes("aria-label")).toContain("not returned");
  await cell.trigger("focusin");
  expect(tooltip.value?.content.fields[0][1]).toBe("Not returned");
  hideTooltip();
  await cell.trigger("click");
  expect(tooltip.value?.content.title).toContain(day.date);
});

it("calendar tooltips preserve missing GitHub counts and aggregate ADO events by source", () => {
  const github = calendarTooltip(
    { date: "2026-11-26", count: null },
    "contributions",
    [
      {
        login: "synthetic",
        url: "https://github.com/synthetic",
        days: [],
      },
    ],
  );
  expect(github.entries?.[0].detail).toContain("Not returned");
  expect(github.entries?.[0].label).toBe("synthetic");
  expect(github.note).toContain("not just selected projects");
  const ado = calendarTooltip(
    {
      date: "2026-11-26",
      count: 2,
      events: [
        {
          id: "1",
          date: "2026-11-26",
          kind: "Build",
          source: "https://example.test/build/1",
        },
        {
          id: "2",
          date: "2026-11-26",
          kind: "Build",
          source: "https://example.test/build/1",
        },
      ],
    },
    "events",
  );
  expect(ado.entries).toHaveLength(1);
  expect(ado.entries?.[0].label).toBe("2 × Build");
});
