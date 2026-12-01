import { flushPromises, mount } from "@vue/test-utils";
import { expect, it } from "vitest";
import { provided } from "../test/component-test-setup";
import { row } from "../test/fixtures";
import ReadyButton from "./ReadyButton.vue";

it("opens a scoped confirmation and blocks stale, missing or non-draft PRs", async () => {
  const { actions, global } = provided();
  const current = row({
    status: "Draft",
    scope: {
      organization: "synthetic",
      project: "project",
      repository: "repo",
    },
  });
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
    row({
      status: "Draft",
      scope: {
        provider: "unknown",
        organization: "synthetic",
        project: "project",
        repository: "repo",
      },
    }),
  ]) {
    await button.setProps({ row: entry });
    await flushPromises();
    expect(button.get<HTMLButtonElement>("button").element.disabled).toBe(true);
  }
});

it("uses the provider's label and button presentation", async () => {
  const { global } = provided();
  const ado = row({
    status: "Draft",
    scope: {
      organization: "synthetic",
      project: "project",
      repository: "repo",
    },
  });
  const button = mount(ReadyButton, { props: { row: ado }, global });
  expect(button.get("button").text()).toBe("Publish");
  expect(button.get("button").classes()).toContain(
    "ready-control__button--ado",
  );
  await button.setProps({
    row: row({
      status: "Draft",
      scope: {
        provider: "github",
        organization: "synthetic",
        project: "repo",
        repository: "repo",
      },
    }),
  });
  expect(button.get("button").text()).toBe("Ready for review");
  expect(button.get("button").classes()).toContain(
    "ready-control__button--github",
  );
});
