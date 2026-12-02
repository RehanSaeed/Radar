import { flushPromises, mount } from "@vue/test-utils";
import { expect, it } from "vitest";
import { provided } from "../test/component-test-setup";
import { row } from "../test/fixtures";
import PublishButton from "./PublishButton.vue";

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
  const button = mount(PublishButton, { props: { row: current }, global });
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

it("labels the Azure DevOps action Publish", () => {
  const { global } = provided();
  const ado = row({
    status: "Draft",
    scope: {
      organization: "synthetic",
      project: "project",
      repository: "repo",
    },
  });
  const button = mount(PublishButton, { props: { row: ado }, global });
  expect(button.get("button").text()).toBe("Publish");
  expect(button.get("button").attributes("aria-label")).toBe("Publish PR #1");
});

it("uses GitHub Ready for review terminology, styling and account requirements", async () => {
  const { actions, global } = provided();
  const scope = {
    provider: "github",
    account: "selected",
    organization: "synthetic",
    project: "repo",
    repository: "repo",
  };
  const github = row({
    status: "Draft",
    scope,
  });
  const button = mount(PublishButton, { props: { row: github }, global });
  expect(button.classes()).toContain("publish-control--github");
  expect(button.get("button").text()).toBe("Ready for review");
  await button.get("button").trigger("click");
  expect(actions.dialog?.provider).toBe("github");
  expect(actions.dialog?.description).toContain("selected account selected");
  expect(actions.dialog?.confirmLabel).toBe("Ready for review");
  await button.setProps({
    row: { ...github, scope: { ...scope, account: undefined } },
  });
  expect(button.get<HTMLButtonElement>("button").element.disabled).toBe(true);
});
