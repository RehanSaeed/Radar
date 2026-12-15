import { afterEach, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { row, snapshot, chat } from "../test/fixtures";
import { defineComponent, h, ref } from "vue";
import AutocompleteButton from "./AutocompleteButton.vue";
import CompletionButton from "./CompletionButton.vue";
import PullRequestPanel from "./PullRequestPanel.vue";
import PublishButton from "./PublishButton.vue";
import { provided } from "../test/component-test-setup";
import { tooltip } from "../tooltip";
afterEach(() => vi.unstubAllGlobals());

it("distinguishes a never-read disconnected PR from a previously observed stale PR", async () => {
  const record = row({
    title: "Unable to read PR",
    observedAt: undefined,
    stale: true,
    lastAttemptedAt: "2026-01-01T09:00:00Z",
    refreshError: "Azure DevOps MCP is unavailable; showing last-known data.",
  });
  const data = snapshot({ rows: [record] });
  const panel = mount(PullRequestPanel, {
    ...provided(data),
    props: { now: Date.now(), row: record, chat, state: data },
  });
  await panel.get(".freshness-label").trigger("focusin");
  expect(JSON.stringify(tooltip.value?.content)).toContain(
    "Connection unavailable. Never successfully read.",
  );
  expect(JSON.stringify(tooltip.value?.content)).toContain("Last PR attempt:");
  expect(panel.text()).toContain("Azure DevOps MCP is unavailable");
  expect(panel.text()).not.toContain("Last successful PR read:");
  await panel.setProps({
    row: {
      ...record,
      observedAt: "2026-01-01T08:00:00Z",
      refreshError: "PR read failed",
    },
  });
  expect(JSON.stringify(tooltip.value?.content)).toContain(
    "Last-known PR data. Last successful PR read:",
  );
  expect(JSON.stringify(tooltip.value?.content)).not.toContain(
    "Never successfully read",
  );
  await panel.setProps({
    row: {
      ...record,
      stale: false,
      observedAt: new Date().toISOString(),
      refreshError: undefined,
    },
  });
  expect(JSON.stringify(tooltip.value?.content)).toContain(
    "Last successful PR read:",
  );
  expect(JSON.stringify(tooltip.value?.content)).not.toContain(
    "Last PR attempt:",
  );
  expect(JSON.stringify(tooltip.value?.content)).not.toContain(
    "Connection unavailable",
  );
});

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
    props: { now: Date.now(), row: record, chat, state: data },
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
          h(PullRequestPanel, {
            now: Date.now(),
            row: current.value,
            chat,
            state: data,
          }),
          h(PullRequestPanel, {
            now: Date.now(),
            row: data.rows[0],
            chat,
            state: data,
          }),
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

it("disables Azure DevOps completion and explains how to open the PR", async () => {
  const record = row({ status: "Active" });
  const data = snapshot({ rows: [record] });
  const panel = mount(PullRequestPanel, {
    props: { now: Date.now(), row: record, chat, state: data },
    ...provided(data),
  });
  const control = panel.get<HTMLButtonElement>(".completion-button button");
  expect(control.text()).toBe("Complete");
  expect(control.element.disabled).toBe(true);
  expect(
    panel.get(".pull-request-panel__title").find(".completion-button").exists(),
  ).toBe(true);
  const link = panel.get<HTMLAnchorElement>(".completion-button a");
  expect(link.text()).toBe("Open in Azure DevOps");
  expect(link.attributes("href")).toBe(record.url);
  expect(link.attributes("target")).toBe("_blank");
  const note = panel.get(".completion-button__note");
  expect(control.attributes("aria-describedby")).toBe(note.attributes("id"));
  expect(note.text()).toContain("cannot guard the reviewed commit");
  await control.trigger("click");
  expect(panel.find('[role="dialog"]').exists()).toBe(false);
  await panel.setProps({ row: { ...record, url: "javascript:alert(1)" } });
  expect(
    panel.get<HTMLButtonElement>(".completion-button button").element.disabled,
  ).toBe(true);
  expect(panel.find(".completion-button a").exists()).toBe(false);
  await panel.setProps({ row: { ...record, status: "Completed" } });
  expect(panel.find(".completion-button").exists()).toBe(false);
});
it("offers the provider's draft action only for supported drafts", async () => {
  const scope = {
    organization: "synthetic",
    project: "project",
    repository: "repo",
  };
  const panel = mount(PullRequestPanel, {
    props: {
      now: Date.now(),
      row: row({ status: "Draft", scope }),
      chat,
      state: snapshot(),
    },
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
  expect(panel.getComponent(PublishButton).text()).toContain(
    "Ready for review",
  );
  await panel.setProps({ row: row({ status: "Active", scope }) });
  expect(panel.findComponent(PublishButton).exists()).toBe(false);
});

it("offers GitHub Merge pull request with provider styling and an explicit blocked reason", async () => {
  const record = row({
    mergeStatus: "Succeeded",
    checks: {
      ...row().checks,
      build: { color: "green", text: "Checks passed" },
      reviewers: { color: "gray", text: "0 changes requested" },
    },
    scope: {
      provider: "github",
      account: "selected",
      organization: "synthetic",
      project: "repo",
      repository: "repo",
    },
  });
  const panel = mount(PullRequestPanel, {
    props: { now: Date.now(), row: record, chat, state: snapshot() },
    ...provided(),
  });
  const button = panel.getComponent(CompletionButton);
  expect(button.classes()).toContain("completion-button--github");
  expect(button.get("button").text()).toBe("Merge pull request");
  expect(button.get<HTMLButtonElement>("button").element.disabled).toBe(false);
  await panel.setProps({ row: { ...record, mergeStatus: "Conflicts" } });
  expect(button.get<HTMLButtonElement>("button").element.disabled).toBe(true);
  expect(button.get("button").attributes("title")).toContain(
    "clean merge state",
  );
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
    props: { now: Date.now(), row: record, chat, state: data },
  });
  expect(
    panel.get(".pull-request-panel__provider-icon").attributes("aria-label"),
  ).toBe(label);
});
