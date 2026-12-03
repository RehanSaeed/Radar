import { expect, it } from "vitest";
import { flushPromises, mount } from "@vue/test-utils";
import PullRequestTabs from "./PullRequestTabs.vue";
import { row } from "../test/fixtures";
import "../test/component-test-setup";

it("supports tablist semantics and keyboard selection with focus restoration", async () => {
  const first = row();
  const second = row({
    id: 2,
    title: "Second PR",
    url: "https://example.test/pr/2",
  });
  const tabs = mount(PullRequestTabs, {
    props: {
      rows: [first, second],
      selected: first.url,
      cardId: "card",
      chatName: "Synthetic chat",
    },
    attachTo: document.body,
  });
  const [firstTab, secondTab] = tabs.findAll('[role="tab"]');
  expect(tabs.get('[role="tablist"]').attributes("aria-label")).toBe(
    "Pull requests for Synthetic chat",
  );
  expect(firstTab.attributes("aria-selected")).toBe("true");
  expect(secondTab.attributes("tabindex")).toBe("-1");

  await firstTab.trigger("keydown", { key: "End" });
  await flushPromises();
  expect(tabs.emitted("select")?.[0]).toEqual([second.url]);
  expect(document.activeElement).toBe(secondTab.element);
});

it("uses PR lifecycle status rather than readiness for the dot and accessible name", async () => {
  const github = {
    provider: "github",
    account: "selected",
    organization: "synthetic",
    project: "repo",
    repository: "repo",
  };
  const records = [
    row(),
    row({ id: 2, url: "https://example.test/pr/2", status: "Draft" }),
    row({
      id: 3,
      url: "https://example.test/pr/3",
      status: "Active",
      scope: github,
    }),
    row({
      id: 4,
      url: "https://example.test/pr/4",
      status: "Completed",
      scope: github,
    }),
    row({
      id: 5,
      url: "https://example.test/pr/5",
      status: "Abandoned",
      scope: github,
    }),
    row({ id: 6, url: "https://example.test/pr/6", status: "Unknown" }),
  ];
  const tabs = mount(PullRequestTabs, {
    props: {
      rows: records,
      selected: records[0].url,
      cardId: "card",
      chatName: "Synthetic chat",
    },
  });
  const buttons = tabs.findAll('[role="tab"]');
  for (const [index, [label, tone]] of [
    ["Active", "active"],
    ["Draft", "neutral"],
    ["Open", "active"],
    ["Merged", "completed"],
    ["Closed", "abandoned"],
    ["Unavailable", "neutral"],
  ].entries()) {
    expect(buttons[index].attributes("aria-label")).toContain(label);
    expect(buttons[index].classes()).toContain(
      `pull-request-tabs__tab--${tone}`,
    );
  }
  expect(buttons[0].classes()).not.toContain("radar-status--red");
  expect(buttons[2].classes()).toContain("pull-request-tabs__tab--github");

  await tabs.setProps({
    rows: [row({ status: "Draft", url: records[0].url })],
  });
  expect(tabs.get('[role="tab"]').attributes("aria-label")).toContain("Draft");
  expect(tabs.get('[role="tab"]').classes()).toContain(
    "pull-request-tabs__tab--neutral",
  );
});
