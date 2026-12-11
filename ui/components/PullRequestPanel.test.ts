import { afterEach, expect, it, vi } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { row, snapshot, chat } from "../test/fixtures";
import { defineComponent, h, ref } from "vue";
import AutocompleteButton from "./AutocompleteButton.vue";
import CompletionButton from "./CompletionButton.vue";
import PullRequestPanel from "./PullRequestPanel.vue";
import PublishButton from "./PublishButton.vue";
import { provided } from "../test/component-test-setup";
import type { Row } from "../contracts";
import { tooltip } from "../tooltip";
afterEach(() => vi.unstubAllGlobals());
const verifiedPolicies = () => ({
  requiredPoliciesPassed: true,
  requiredPoliciesObservedAt: new Date().toISOString(),
  requiredPoliciesHead: "revision",
});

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
    evidence: verifiedPolicies(),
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
    props: { now: Date.now(), row: eligible, chat, state: data },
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
  const source = row();
  const selected = row({
    evidence: verifiedPolicies(),
    checks: {
      ...source.checks,
      build: { color: "green", text: "1 passed" },
      reviewers: { color: "green", text: "0 required approvals remaining" },
    },
  });
  const data = snapshot({ rows: [selected] });
  const wrapper = mount(PullRequestPanel, {
    props: { now: Date.now(), row: data.rows[0], chat, state: data },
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

it.each(["build", "reviewers", "comments"] as const)(
  "hides Complete when %s readiness is not positively established",
  async (signal) => {
    const source = row();
    const checks: Row["checks"] = {
      ...source.checks,
      build: { color: "green", text: "1 passed" },
      reviewers: { color: "green", text: "0 required approvals remaining" },
      comments: { color: "green", text: "0 active comments" },
    };
    const data = snapshot();
    const panel = mount(PullRequestPanel, {
      props: {
        now: Date.now(),
        row: row({
          checks,
          mergeStatus: "succeeded",
          evidence: verifiedPolicies(),
        }),
        chat,
        state: data,
      },
      ...provided(data),
    });
    expect(panel.find(".completion-button").exists()).toBe(true);
    for (const check of [
      { color: "red" as const, text: "Failed" },
      { color: "amber" as const, text: "Pending" },
      { color: "gray" as const, text: "Unknown" },
      { color: "green" as const, text: "Unknown" },
      { color: "green" as const, text: "Passed", stale: true },
    ]) {
      await panel.setProps({
        row: row({
          checks: { ...checks, [signal]: check },
          evidence: verifiedPolicies(),
        }),
      });
      expect(panel.find(".completion-button").exists()).toBe(false);
    }
    const missing = Object.fromEntries(
      Object.entries(checks).filter(([key]) => key !== signal),
    ) as Row["checks"];
    const missingControl = mount(CompletionButton, {
      props: {
        row: row({ checks: missing, evidence: verifiedPolicies() }),
        columns: data.columns,
      },
      ...provided(data),
    });
    expect(missingControl.find(".completion-button").exists()).toBe(false);
    await panel.setProps({
      row: row({ checks, stale: true, evidence: verifiedPolicies() }),
    });
    expect(panel.find(".completion-button").exists()).toBe(false);
    for (const requiredPoliciesPassed of [false, undefined]) {
      await panel.setProps({
        row: row({
          checks,
          evidence: { ...verifiedPolicies(), requiredPoliciesPassed },
        }),
      });
      expect(panel.find(".completion-button").exists()).toBe(false);
    }
    for (const requiredPoliciesObservedAt of [
      undefined,
      "invalid",
      new Date(Date.now() - 600_001).toISOString(),
      new Date(Date.now() + 60_000).toISOString(),
    ]) {
      await panel.setProps({
        row: row({
          checks,
          evidence: { ...verifiedPolicies(), requiredPoliciesObservedAt },
        }),
      });
      expect(panel.find(".completion-button").exists()).toBe(false);
    }
  },
);
it("hides Complete when policy evidence expires or belongs to another head", async () => {
  vi.useFakeTimers();
  try {
    const checks: Row["checks"] = {
      ...row().checks,
      build: { color: "green", text: "1 passed" },
      reviewers: { color: "green", text: "0 required approvals remaining" },
      comments: { color: "green", text: "0 active comments" },
    };
    const wrapper = mount(CompletionButton, {
      props: {
        row: row({ checks, evidence: verifiedPolicies() }),
        columns: snapshot().columns,
      },
      ...provided(),
    });
    expect(wrapper.find(".completion-button").exists()).toBe(true);
    await vi.advanceTimersByTimeAsync(600_000);
    expect(wrapper.find(".completion-button").exists()).toBe(false);
    await wrapper.setProps({
      row: row({ checks, head: "new-revision", evidence: verifiedPolicies() }),
    });
    expect(wrapper.find(".completion-button").exists()).toBe(false);
    wrapper.unmount();
  } finally {
    vi.useRealTimers();
  }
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
