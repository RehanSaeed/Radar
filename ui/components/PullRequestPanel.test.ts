import { expect, it } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { row, snapshot, chat } from "../test/fixtures";
import { defineComponent, h, ref } from "vue";
import AutocompleteButton from "./AutocompleteButton.vue";
import PullRequestPanel from "./PullRequestPanel.vue";
import { provided } from "../test/component-test-setup";

it.each([
  ["Active", "Open"],
  ["Completed", "Merged"],
  ["Abandoned", "Closed"],
  ["Draft", "Draft"],
  ["Unavailable", "Unavailable"],
])("shows the GitHub state label for %s", (status, label) => {
  const record = row({
    status,
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
  });
  const data = snapshot({ rows: [record] });
  const panel = mount(PullRequestPanel, {
    ...provided(data),
    props: { row: record, chat, state: data },
  });
  expect(panel.get(".pull-request-panel__badge").text()).toBe(label);
});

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
