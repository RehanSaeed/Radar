import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import SignalIcon from "./SignalIcon.vue";

it("renders decorative icons with supported paths and person markers", async () => {
  const icon = mount(SignalIcon, { props: { kind: "reviewers" } });
  expect(icon.get("svg").attributes("aria-hidden")).toBe("true");
  expect(icon.findAll("path")).toHaveLength(3);
  expect(icon.get("circle").attributes("cx")).toBe("9");

  await icon.setProps({ kind: "unknown" });
  expect(icon.find("circle").exists()).toBe(false);
  expect(icon.find("path").attributes("d")).toContain("M20 21");
});
