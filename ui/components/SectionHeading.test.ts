import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import SectionHeading from "./SectionHeading.vue";
import "../test/component-test-setup";

it("associates the section heading and renders optional description and suffix", () => {
  const heading = mount(SectionHeading, {
    props: {
      headingId: "work-heading",
      eyebrow: "Recorded evidence",
      title: "Work",
    },
    slots: { default: "Directly linked items", suffix: "(3)" },
  });
  expect(heading.get("h2").attributes("id")).toBe("work-heading");
  expect(heading.get("h2").text()).toBe("Work (3)");
  expect(heading.get("p").text()).toBe("Directly linked items");
});
