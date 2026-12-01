import { flushPromises, mount } from "@vue/test-utils";
import { expect, it } from "vitest";
import { provided } from "../test/component-test-setup";
import { row } from "../test/fixtures";
import ReadyButton from "./ReadyButton.vue";

it("opens a scoped confirmation and blocks stale, missing or non-draft PRs", async () => {
  const { actions, global } = provided();
  const current = row({ status: "Draft" });
  const button = mount(ReadyButton, { props: { row: current }, global });
  await button.get("button").trigger("click");
  expect(actions.dialog?.body).toEqual({
    url: current.url,
    expectedHead: current.head,
  });
  actions.close();
  for (const entry of [
    row({ status: "Draft", stale: true }),
    row({ status: "Draft", head: undefined }),
    row({ status: "Active" }),
  ]) {
    await button.setProps({ row: entry });
    await flushPromises();
    expect(button.get<HTMLButtonElement>("button").element.disabled).toBe(true);
  }
});
