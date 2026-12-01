import { expect, it } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { row, snapshot } from "../test/fixtures";
import { defineComponent, h } from "vue";
import AutocompleteButton from "./AutocompleteButton.vue";
import ConfirmationDialog from "./ConfirmationDialog.vue";
import { provided } from "../test/component-test-setup";

it("auto-complete controls open only their own confirmation and restore focus to the invoking instance", async () => {
  const firstRow = row();
  const secondRow = row({
    id: 2,
    url: "https://example.test/pr/2",
    checks: {
      ...firstRow.checks,
      autocomplete: { color: "green", text: "On" },
    },
  });
  const { actions, global } = provided(
    snapshot({ rows: [firstRow, secondRow] }),
  );
  const host = mount(
    defineComponent(
      () => () =>
        h("div", [
          h(AutocompleteButton, { row: firstRow }),
          h(AutocompleteButton, { row: secondRow }),
          actions.dialog ? h(ConfirmationDialog) : null,
        ]),
    ),
    { global, attachTo: document.body },
  );
  const [first, second] = host.findAllComponents(AutocompleteButton);
  expect(first.attributes("id")).not.toBe(second.attributes("id"));
  expect(first.attributes("aria-pressed")).toBe("false");
  expect(second.attributes("aria-pressed")).toBe("true");
  await second.trigger("click");
  expect(actions.dialog?.body).toMatchObject({
    url: secondRow.url,
    enabled: false,
    expectedEnabled: true,
    expectedHead: secondRow.head,
  });
  expect(actions.dialog?.returnId).toBe(second.attributes("id"));
  await host.getComponent(ConfirmationDialog).get("button").trigger("click");
  await flushPromises();
  expect(actions.dialog).toBeNull();
  expect(document.activeElement).toBe(second.element);
  await first.trigger("click");
  expect(actions.dialog?.body).toMatchObject({
    url: firstRow.url,
    enabled: true,
    expectedEnabled: false,
  });
});

it("auto-complete controls retain freshness, revision, status and shared-busy guards when reused alone", async () => {
  const { actions, global } = provided();
  const button = mount(AutocompleteButton, { props: { row: row() }, global });
  const control = button.get<HTMLButtonElement>("button");
  expect(control.element.disabled).toBe(false);
  actions.busy = true;
  await flushPromises();
  expect(control.element.disabled).toBe(true);
  actions.busy = false;
  for (const current of [
    row({ stale: true }),
    row({
      checks: {
        ...row().checks,
        autocomplete: { color: "red", text: "Off", stale: true },
      },
    }),
    row({ head: undefined }),
    row({ status: "Draft" }),
    row({ status: "Completed" }),
  ]) {
    await button.setProps({ row: current });
    expect(control.element.disabled).toBe(true);
  }
  await button.setProps({ row: row() });
  expect(control.element.disabled).toBe(false);
});
