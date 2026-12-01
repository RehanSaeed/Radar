import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import ValueBar from "./ValueBar.vue";
import "../test/component-test-setup";

it("uses recorded counts for SVG segment positions and the optional fixed extent", () => {
  const bar = mount(ValueBar, {
    props: {
      parts: [
        { color: "green", count: 1 },
        { color: "red", count: 2 },
      ],
      maximum: 4,
    },
  });
  expect(bar.get("svg").attributes("viewBox")).toBe("0 0 4 1");
  expect(bar.findAll("rect").map((rect) => rect.attributes("x"))).toEqual([
    "0",
    "1",
  ]);
  expect(bar.findAll("rect").map((rect) => rect.attributes("width"))).toEqual([
    "1",
    "2",
  ]);
});
