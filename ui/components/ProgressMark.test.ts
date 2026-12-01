import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ProgressMark from "./ProgressMark.vue";
import { snapshot } from "../test/fixtures";
import "../test/component-test-setup";

it("shows measured completion only when estimates are known", async () => {
  const item = snapshot().workItems[0];
  const progress = mount(ProgressMark, { props: { items: [item] } });
  expect(progress.get("progress").element.value).toBe(50);
  expect(progress.get("progress").attributes("aria-label")).toBe(
    "50% of estimated work completed",
  );

  await progress.setProps({
    items: [
      {
        ...item,
        originalEstimate: null,
        completedWork: null,
        remainingWork: null,
      },
    ],
  });
  expect(progress.find("progress").exists()).toBe(false);
  expect(progress.get('[role="img"]').attributes("aria-label")).toContain(
    "missing estimates are not zero",
  );
});
