import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import FreshnessLabel from "./FreshnessLabel.vue";
import { tooltip } from "../tooltip";
import "../test/component-test-setup";

const now = Date.parse("2026-12-09T12:00:00Z");
const observedAt = "2026-12-09T11:55:00Z";
const props = { source: "Work items", records: [{ observedAt }], now };

it("ages with the shared clock without replacing the observation and exposes absolute time on keyboard focus", async () => {
  const label = mount(FreshnessLabel, { props });
  expect(label.text()).toBe("Updated 5 mins ago");
  expect(label.get("time").attributes("datetime")).toBe(
    new Date(observedAt).toISOString(),
  );
  await label.get("button").trigger("focusin");
  expect(tooltip.value?.content.fields).toContainEqual([
    "Observed",
    new Date(observedAt).toLocaleString(),
  ]);
  await label.setProps({ now: now + 60_000 });
  expect(label.text()).toBe("Updated 6 mins ago");
  expect(tooltip.value?.content.fields[0]).toEqual([
    "Freshness",
    "Updated 6 mins ago",
  ]);
  await label.get("button").trigger("keydown", { key: "Escape" });
  expect(tooltip.value).toBeUndefined();
});

it.each([10_000, 600_000, 3_600_000])(
  "warns at the exact %i ms age boundary and distinguishes retained cache data",
  async (maxAge) => {
    const label = mount(FreshnessLabel, {
      props: {
        ...props,
        records: [{ observedAt: new Date(now - maxAge).toISOString() }],
        now: now - 1,
        maxAge,
      },
    });
    expect(label.text()).not.toContain("Stale");
    await label.setProps({ now });
    expect(label.text()).toContain("Stale · Updated");
    expect(label.classes()).toContain("freshness-label--warning");
    await label.setProps({
      records: [{ observedAt: new Date(now).toISOString(), stale: true }],
    });
    expect(label.text()).toBe("Cached · Updated just now");
  },
);

it.each([undefined, "invalid", "2026-12-09T12:01:00Z"])(
  "does not fabricate an observation from %s",
  (value) => {
    const label = mount(FreshnessLabel, {
      props: { ...props, records: [{ observedAt: value, stale: true }] },
    });
    expect(label.text()).toBe("Not yet observed");
    expect(label.find("time").exists()).toBe(false);
  },
);

it("uses the oldest observation while explicitly retaining missing aggregate coverage", async () => {
  const label = mount(FreshnessLabel, {
    props: {
      ...props,
      records: [
        { observedAt: new Date(now).toISOString() },
        { observedAt },
        {},
      ],
    },
  });
  expect(label.text()).toBe("Updated 5 mins ago · Partly unknown");
  await label.setProps({ records: [{ observedAt }, { stale: true }] });
  expect(label.text()).toBe("Cached · Updated 5 mins ago · Partly unknown");
});

it.each([
  [10_000, "Updated 10 secs ago"],
  [60_000, "Updated 1 min ago"],
  [3_600_000, "Updated 1 hour ago"],
  [86_400_000, "Updated 1 day ago"],
  [172_800_000, "Updated 2 days ago"],
])("formats an age of %i ms", (age, expected) => {
  const label = mount(FreshnessLabel, {
    props: {
      ...props,
      maxAge: Number.POSITIVE_INFINITY,
      records: [{ observedAt: new Date(now - age).toISOString() }],
    },
  });
  expect(label.text()).toBe(expected);
});
