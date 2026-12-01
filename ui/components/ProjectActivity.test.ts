import { expect, it } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { defineComponent, h, ref } from "vue";
import ProjectActivity from "./ProjectActivity.vue";
import "../test/component-test-setup";

it("activity panels own their day selection without leaking it to another instance or losing it on refresh", async () => {
  const original = [{ date: "2026-01-02", count: 0 }];
  const days = ref(original);
  const host = mount(
    defineComponent(
      () => () =>
        h("div", [
          h(ProjectActivity, { days: days.value }),
          h(ProjectActivity, { days: original }),
        ]),
    ),
  );
  const [first, second] = host.findAllComponents(ProjectActivity);
  await first.get("button").trigger("click");
  expect(first.get(".project-activity__details").text()).toContain(
    "2026-01-02 · 0 recorded events",
  );
  expect(second.get(".project-activity__details").text()).toBe("");
  days.value = [{ date: "2026-01-02", count: 3 }];
  await flushPromises();
  expect(first.get(".project-activity__details").text()).toContain(
    "3 recorded events",
  );
  const ids = host.findAll("[id]").map((element) => element.attributes("id"));
  expect(new Set(ids).size).toBe(ids.length);
});
