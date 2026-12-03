import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import WorkMosaic from "./WorkMosaic.vue";
import { snapshot } from "../test/fixtures";
import "../test/component-test-setup";

it("bug mosaic labels retain their type icon and red treatment alongside estimates", () => {
  const mosaic = mount(WorkMosaic, {
    props: {
      items: [
        {
          id: 12345678,
          title: "Synthetic bug",
          type: "Bug",
          originalEstimate: 8,
          remainingWork: 2,
        },
      ],
    },
  });
  const label = mosaic.get(".work-link--mosaic");
  expect(label.classes()).toContain("work-link--bug");
  expect(label.get(".work-link__work-icon").attributes("viewBox")).toBe(
    "0 0 24 24",
  );
  expect(
    label.get(".work-link__identity").text().replace(/\s+/g, " ").trim(),
  ).toBe("#12345678 · Synthetic bug");
  expect(label.attributes("aria-label")).toContain("Synthetic bug");
  expect(label.get("strong").text()).toBe("2 / 8");
  expect(label.find(".progress-mark").exists()).toBe(false);
});

it("renders estimated work while leaving unknown estimates explicit", () => {
  const item = snapshot().workItems[0];
  const unknown = {
    ...item,
    id: 2,
    title: "Unknown estimate",
    url: "https://example.test/work/2",
    originalEstimate: null,
    completedWork: null,
    remainingWork: null,
  };
  const mosaic = mount(WorkMosaic, { props: { items: [item, unknown] } });
  expect(mosaic.get('[role="group"]').attributes("aria-label")).toContain(
    "Recorded estimated and remaining work",
  );
  expect(mosaic.text()).toContain("#1");
  expect(mosaic.text()).toContain("estimate unavailable");
});
