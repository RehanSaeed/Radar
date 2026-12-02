import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import PortfolioChart from "./PortfolioChart.vue";
import { row, snapshot } from "../test/fixtures";
import "../test/component-test-setup";

it("counts distinct PR statuses and emits the selected signal filter", async () => {
  const first = row();
  const second = row({
    id: 2,
    checks: {
      ...first.checks,
      build: { color: "green", text: "Passing" },
    },
  });
  const chart = mount(PortfolioChart, {
    props: { rows: [first, second], columns: snapshot().columns },
  });

  expect(chart.get("h2").text()).toContain("signals. Every selected PR.");
  expect(chart.text()).toContain("1 pass");
  expect(chart.text()).toContain("1 action");
  const failed = chart
    .findAll("button")
    .find((button) => button.attributes("aria-label")?.includes("1 red"));
  expect(failed).toBeDefined();
  await failed?.trigger("click");
  expect(chart.emitted("filter")).toContainEqual([
    { key: "build", color: "red" },
  ]);
});

it("keeps narrow segments proportional while exposing separate filter buttons", () => {
  const first = row();
  const rows = Array.from({ length: 100 }, (_, id) =>
    row({
      id,
      checks: {
        ...first.checks,
        build: { color: id === 0 ? "red" : "green", text: "Build" },
      },
    }),
  );
  const chart = mount(PortfolioChart, {
    props: { rows, columns: [["build", "Build"]] },
  });

  expect(chart.get("rect.radar-status--red").attributes("width")).toBe("1%");
  expect(chart.find("foreignObject button").exists()).toBe(false);
  expect(
    chart.get('button[aria-label*="1 red"]').attributes("disabled"),
  ).toBeUndefined();
  expect(
    chart.get('button[aria-label*="0 amber"]').attributes("disabled"),
  ).toBeDefined();
});
