import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import GroupSelector from "./GroupSelector.vue";
import "../test/component-test-setup";

it("group selectors emit immutable selections and isolate native labels across reused instances", async () => {
  const groups = [
    { id: "one", name: "One" },
    { id: "two", name: "Two" },
  ];
  const original = ["one", "two"];
  const selection = ref<string[] | null>(original);
  const host = mount(
    defineComponent(
      () => () =>
        h("div", [
          h(GroupSelector, {
            groups,
            modelValue: selection.value,
            "onUpdate:modelValue": (value: string[] | null) => {
              selection.value = value;
            },
          }),
          h(GroupSelector, { groups, modelValue: null }),
        ]),
    ),
  );
  const [first, second] = host.findAllComponents(GroupSelector);
  const ids = host.findAll("input").map((input) => input.attributes("id"));
  expect(new Set(ids).size).toBe(4);
  expect(first.get("label").attributes("for")).toBe(
    first.get("input").attributes("id"),
  );
  await first.get('input[value="one"]').setValue(false);
  expect(first.emitted("update:modelValue")).toEqual([[["two"]]]);
  expect(second.emitted("update:modelValue")).toBeUndefined();
  expect(selection.value).toEqual(["two"]);
  expect(original).toEqual(["one", "two"]);
  await first.get("button").trigger("click");
  expect(first.emitted("update:modelValue")?.at(-1)).toEqual([null]);
});
