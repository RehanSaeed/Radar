import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import WorkMosaic from "./WorkMosaic.vue";
import { snapshot } from "../test/fixtures";
import "../test/component-test-setup";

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
