import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import WorkLink from "./WorkLink.vue";
import { snapshot } from "../test/fixtures";
import { workTooltip } from "../presentation";
import "../test/component-test-setup";

it("shows GitHub issue identifiers and titles without type or estimate labels", async () => {
  const item = {
    id: 17,
    type: "Issue",
    title: "Synthetic issue",
    url: "https://github.com/example/repo/issues/17",
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
  };
  for (const full of [false, true]) {
    const link = mount(WorkLink, { props: { item, full } });
    expect(link.text().replace(/\s+/g, " ").trim()).toBe(
      "#17 · Synthetic issue",
    );
    expect(link.get(".work-link__work-icon").attributes("aria-hidden")).toBe(
      "true",
    );
    expect(link.find(".work-link__estimate").exists()).toBe(false);
    expect(link.find(".progress-mark").exists()).toBe(false);
    expect(link.classes()).toContain("work-link--github");
    expect(link.classes()).not.toContain("work-link--github-open");
    expect(link.classes()).not.toContain("work-link--github-closed");
    await link.setProps({ item: { ...item, state: "open" } });
    expect(link.classes()).toContain("work-link--github-open");
    await link.setProps({ item: { ...item, state: "closed" } });
    expect(link.classes()).not.toContain("work-link--github-open");
    expect(link.classes()).toContain("work-link--github-closed");
    expect(link.get(".work-link__work-icon path").attributes("d")).toBe(
      "m5 8 2 2 4-4",
    );
  }
  const tip = workTooltip(item);
  expect(tip.source).toBe("#17");
  expect(tip.fields.map(([label]) => label)).not.toContain("Remaining");
});

it("shows the recorded title alongside Azure DevOps badge estimates", () => {
  const link = mount(WorkLink, {
    props: { item: snapshot().workItems[0] },
  });
  expect(link.get(".work-link__title").text()).toContain("Synthetic work");
  expect(link.get(".work-link__estimate").text()).toBe("2");
});

it("unestimated and zero-estimate badges do not reserve hidden progress space", () => {
  const missing = mount(WorkLink, {
    props: {
      item: { id: 2, type: "User Story", remainingWorkState: "missing" },
    },
  });
  expect(missing.classes()).not.toContain("work-link--progress");
  expect(missing.text()).toContain("not estimated");
  expect(missing.get(".work-link__identity img").attributes("alt")).toBe(
    "User Story",
  );
  const zero = mount(WorkLink, {
    props: {
      item: { id: 3, type: "Task", remainingWork: 0, completedWork: 0 },
    },
  });
  expect(zero.classes()).not.toContain("work-link--progress");
  const estimated = mount(WorkLink, {
    props: {
      item: { id: 4, type: "Task", remainingWork: 2, completedWork: 1 },
    },
  });
  expect(estimated.classes()).toContain("work-link--progress");
  expect(estimated.get("progress").attributes("value")).toBe("33");
});

it("shows the recorded title and estimate, preserving unavailable estimates and unsafe URLs", async () => {
  const item = snapshot().workItems[0];
  const link = mount(WorkLink, { props: { item, full: true } });
  expect(link.get("a").attributes("href")).toBe(item.url);
  expect(link.text()).toContain("Synthetic work");
  expect(link.text()).toContain("2");

  await link.setProps({
    item: {
      ...item,
      url: "javascript:alert(1)",
      originalEstimate: null,
      completedWork: null,
      remainingWork: null,
    },
  });
  expect(link.find("a").exists()).toBe(false);
  expect(link.get("span").text()).toContain("estimate unavailable");
});
