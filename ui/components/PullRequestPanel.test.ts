import { afterEach, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { row, snapshot, chat } from "../test/fixtures";
import { defineComponent, h, ref } from "vue";
import AutocompleteButton from "./AutocompleteButton.vue";
import PullRequestPanel from "./PullRequestPanel.vue";
import PublishButton from "./PublishButton.vue";
import { provided } from "../test/component-test-setup";
import type { Row } from "../contracts";
afterEach(() => vi.unstubAllGlobals());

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

it("offers an ADO Complete button only for green current checks", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        requestId: "11111111-1111-4111-8111-111111111111",
        identity: "Synthetic user",
        organization: "synthetic",
        project: "project",
        repository: "repo",
        strategy: "squash",
        title: "Synthetic PR",
        id: 1,
        source: "refs/heads/source",
        target: "refs/heads/target",
        head: "revision",
      }),
    ),
  );
  const eligible = row({
    mergeStatus: "succeeded",
    scope: {
      provider: "azure-devops",
      organization: "synthetic",
      project: "project",
      repository: "repo",
    },
    checks: Object.fromEntries(
      Object.entries(row().checks).map(([key, check]) => [
        key,
        check.text === "Not applicable"
          ? check
          : { ...check, color: "green" as const, stale: false },
      ]),
    ) as Row["checks"],
  });
  const data = snapshot({ rows: [eligible] });
  const context = provided(data);
  const wrapper = mount(PullRequestPanel, {
    props: { row: eligible, chat, state: data },
    global: context.global,
  });
  const button = wrapper.get<HTMLButtonElement>(
    'button[aria-label="Complete PR #1"]',
  );
  expect(
    wrapper.get(".pull-request-panel__title").element.contains(button.element),
  ).toBe(true);
  expect(button.element.disabled).toBe(false);
  expect(button.text()).toBe("Complete");
  expect(button.attributes("title")).toContain("Review completion");
  await button.trigger("click");
  await flushPromises();
  expect(context.actions.dialog?.kind).toBe("completion");
  expect(context.actions.dialog?.description).toContain("Synthetic user");
});

it("keeps the unavailable reason accessible without displaying extra text", () => {
  const data = snapshot();
  const wrapper = mount(PullRequestPanel, {
    props: { row: data.rows[0], chat, state: data },
    ...provided(data),
  });
  const control = wrapper.get(".completion-button");
  expect(control.attributes("tabindex")).toBe("0");
  expect(control.attributes("aria-describedby")).toBe(
    control.get("span.u-visually-hidden").attributes("id"),
  );
  expect(control.get("span.u-visually-hidden").text()).toContain(
    "must be green and current",
  );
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
  expect(panel.find(".completion-button").exists()).toBe(false);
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

it.each([
  ["azure-devops", "Azure DevOps"],
  ["github", "GitHub"],
] as const)("shows the %s provider icon on a draft", (provider, label) => {
  const record = row({
    status: "Draft",
    scope: {
      provider,
      organization: "synthetic",
      project: "project",
      repository: "repo",
    },
  });
  const data = snapshot({ rows: [record] });
  const panel = mount(PullRequestPanel, {
    ...provided(data),
    props: { row: record, chat, state: data },
  });
  expect(
    panel.get(".pull-request-panel__provider-icon").attributes("aria-label"),
  ).toBe(label);
});
