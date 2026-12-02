import { expect, it } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { row, snapshot, chat } from "../test/fixtures";
import { defineComponent, h, ref } from "vue";
import AutocompleteButton from "./AutocompleteButton.vue";
import PullRequestPanel from "./PullRequestPanel.vue";
import PublishButton from "./PublishButton.vue";
import { provided } from "../test/component-test-setup";

it("PR panels own unique evidence controls and preserve open details across row refreshes", async () => {
  const data = snapshot();
  const current = ref(row({ mergeStatus: "conflicts" }));
  const host = mount(
    defineComponent(
      () => () =>
        h("div", [
          h(PullRequestPanel, { row: current.value, chat, state: data }),
          h(PullRequestPanel, { row: data.rows[0], chat, state: data }),
        ]),
    ),
    provided(data),
  );
  const [first, second] = host.findAllComponents(PullRequestPanel);
  const ids = host.findAll("[id]").map((element) => element.attributes("id"));
  expect(new Set(ids).size).toBe(ids.length);
  expect(first.text()).toContain("Merge conflicts");
  expect(second.text()).not.toContain("Merge conflicts");
  const signals = first.get('ul[aria-label="Pull request signals"]');
  expect(signals.findAll(":scope > li")).toHaveLength(
    signals.findAll("[data-signal]").length,
  );
  expect(signals.findAll(":scope > li")).not.toHaveLength(0);
  expect(signals.findAll("section[aria-label]")).toHaveLength(0);
  const evidence = first.get<HTMLDetailsElement>(
    '[data-signal="build"] details',
  );
  evidence.element.open = true;
  current.value = {
    ...current.value,
    title: "Refreshed selected PR",
    mergeStatus: "succeeded",
    status: "Completed",
  };
  await flushPromises();
  expect(first.text()).toContain("Refreshed selected PR");
  expect(first.text()).not.toContain("Merge conflicts");
  expect(second.text()).not.toContain("Refreshed selected PR");
  expect(first.get('[data-signal="build"] details').element).toBe(
    evidence.element,
  );
  expect(evidence.element.open).toBe(true);
  expect(
    first.getComponent(AutocompleteButton).get<HTMLButtonElement>("button")
      .element.disabled,
  ).toBe(true);
  expect(
    second.getComponent(AutocompleteButton).get<HTMLButtonElement>("button")
      .element.disabled,
  ).toBe(false);
});

it("shows Publish only for Azure DevOps drafts", async () => {
  const scope = {
    organization: "synthetic",
    project: "project",
    repository: "repo",
  };
  const panel = mount(PullRequestPanel, {
    props: { row: row({ status: "Draft", scope }), chat, state: snapshot() },
    ...provided(),
  });
  expect(panel.getComponent(PublishButton).text()).toContain("Publish");
  expect(panel.getComponent(PublishButton).classes()).toContain(
    "pull-request-panel__publish",
  );
  await panel.setProps({
    row: row({ status: "Draft", scope: { ...scope, provider: "github" } }),
  });
  expect(panel.findComponent(PublishButton).exists()).toBe(false);
  await panel.setProps({ row: row({ status: "Active", scope }) });
  expect(panel.findComponent(PublishButton).exists()).toBe(false);
});
