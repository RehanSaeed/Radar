import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import SafeLink from "./SafeLink.vue";
import "../test/component-test-setup";

it("unsafe link protocols become inert text instead of executable anchors", () => {
  const link = mount(SafeLink, {
    props: { href: "javascript:alert(1)" },
    slots: { default: "Source" },
  });
  expect(link.find("a").exists()).toBe(false);
  expect(link.text()).toBe("Source");
});
