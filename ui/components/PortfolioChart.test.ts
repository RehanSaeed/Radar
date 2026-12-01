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
