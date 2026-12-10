import { expect, it } from "vitest";
import { mount } from "@vue/test-utils";
import TooltipPanel from "./TooltipPanel.vue";
import { tint } from "../presentation";
import { signalEvidence } from "../signal-evidence";
import { showTooltip } from "../tooltip";
import { row } from "../test/fixtures";
import "../test/component-test-setup";

it("tooltip chips retain readable text, validate colours and hide decorative indicators", () => {
  showTooltip(document.createElement("button"), {
    source: "PR readiness",
    title: "2 checks need action",
    fields: [
      ["Passing", 5, "green"],
      ["Pending", 1, "amber"],
      ["Need action", 2, "red"],
      ["Unknown / N/A", 0, "gray"],
    ],
  });
  const panel = mount(TooltipPanel);
  expect(
    panel
      .findAll(".evidence-tooltip__chip .radar-status__dot")
      .every((dot) => dot.attributes("aria-hidden") === "true"),
  ).toBe(true);
  expect(panel.text()).toContain("Passing5");
  expect(tint("#cc1234")).toBe("#cc1234");
  expect(tint("invalid")).toBe("var(--gray)");
});

it("groups reviewer evidence by requirement without changing statuses or counts", () => {
  const people = [
    {
      name: "Optional pending",
      required: false,
      color: "amber" as const,
      verdict: "Pending",
    },
    {
      name: "Required approved",
      required: true,
      color: "green" as const,
      verdict: "Approved",
    },
    {
      name: "Optional approved",
      required: false,
      color: "green" as const,
      verdict: "Approved",
    },
    {
      name: "Required pending",
      required: true,
      color: "amber" as const,
      verdict: "Pending",
    },
  ];
  const record = row({ reviewers: people, evidence: { reviewers: people } });
  const evidence = signalEvidence(record, "reviewers", "PR reviewers");
  showTooltip(document.createElement("button"), evidence.tip);
  const panel = mount(TooltipPanel);
  const groups = panel.findAll("h4");
  expect(groups.map((heading) => heading.text())).toEqual([
    "Required",
    "Optional",
  ]);
  const lists = panel.findAll(".evidence-tooltip__people");
  expect(lists[0].findAll("li").map((item) => item.text())).toEqual([
    "RARequired approvedRequired · Approved",
    "RPRequired pendingRequired · Pending",
  ]);
  expect(lists[1].findAll("li").map((item) => item.text())).toEqual([
    "OPOptional pendingOptional · Pending",
    "OAOptional approvedOptional · Approved",
  ]);
  expect(evidence.tip.fields).toContainEqual(["Assigned", 4]);
  expect(evidence.tip.fields).toContainEqual(["Required", 2]);
  expect(
    evidence.parts
      .filter((part) => part.count)
      .map(({ label, count }) => [label, count]),
  ).toEqual([
    ["approved", 2],
    ["pending", 2],
  ]);
});

it("omits empty reviewer groups and leaves GitHub verdicts ungrouped", async () => {
  const person = {
    name: "Synthetic reviewer",
    required: true,
    color: "green" as const,
    verdict: "Approved",
  };
  const record = row({
    reviewers: [person],
    evidence: { reviewers: [person] },
  });
  showTooltip(
    document.createElement("button"),
    signalEvidence(record, "reviewers", "PR reviewers").tip,
  );
  const panel = mount(TooltipPanel);
  expect(panel.findAll("h4").map((heading) => heading.text())).toEqual([
    "Required",
  ]);
  const github = row({
    ...record,
    scope: {
      provider: "github",
      organization: "example",
      project: "repo",
      repository: "repo",
    },
  });
  showTooltip(
    document.createElement("button"),
    signalEvidence(github, "reviewers", "PR reviewers").tip,
  );
  await panel.vm.$nextTick();
  expect(panel.findAll("h4")).toHaveLength(0);
  expect(panel.get("li").text()).toContain("Synthetic reviewer");
});
