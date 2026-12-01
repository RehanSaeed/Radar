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
