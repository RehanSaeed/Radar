import { reviewApprovalText } from "../provider/model.mjs";
import type { Color, Row, Signal, Tooltip } from "./contracts";

export interface SignalPart {
  /** Semantic recorded status; unknown is distinct from passing. */
  color: Color;
  /** Recorded count, not an estimated completion percentage. */
  count: number;
  /** Accessible description of the counted evidence. */
  label: string;
}

export const signalEvidence = (row: Row, signal: Signal, label: string) => {
  const check = row.checks[signal];
  const github = row.scope?.provider === "github";
  const people =
    signal === "comments"
      ? row.commentAuthors || []
      : github && signal === "reviewers"
        ? row.reviewers || []
        : github && signal === "requested"
          ? row.evidence?.reviewers || []
          : ["reviewers", "requested"].includes(signal)
            ? row.evidence?.reviewers || row.reviewers || []
            : [];
  let status = check.text;
  if (check.color !== "gray") {
    if (signal === "reviewers" && row.evidence?.reviewers && !github)
      status = reviewApprovalText(row.evidence.reviewers);
    if (signal === "comments" && row.commentAuthors) {
      const count = row.commentAuthors.reduce(
        (sum, person) => sum + (person.count || 0),
        0,
      );
      status = String(count) + " active comment" + (count === 1 ? "" : "s");
    }
  }
  const observed = check.observedAt || row.observedAt;
  const fields: Tooltip["fields"] = [
    ["Status", check.text, check.color],
    ["Pull request", "#" + String(row.id)],
  ];
  if (observed) fields.push(["Observed", new Date(observed).toLocaleString()]);
  if (["reviewers", "requested"].includes(signal) && people.length) {
    fields.push([
      github && signal === "reviewers" ? "Submitted verdicts" : "Assigned",
      people.length,
    ]);
    if (!github)
      fields.push([
        "Required",
        people.filter((person) => person.required).length,
      ]);
  }
  const entries: Tooltip["entries"] = people.map((person) => ({
    label: person.name,
    person,
    color: signal === "comments" ? "red" : person.color || "gray",
    detail:
      signal === "comments"
        ? String(person.count ?? "Unknown") + " active-thread comments"
        : github
          ? person.verdict || "Review state not available"
          : (person.required ? "Required" : "Optional") +
            " · " +
            (person.verdict || "Review state not available"),
  }));
  if (signal === "build")
    entries.push(
      ...(row.evidence?.builds || []).map((build) => ({
        label: build.status,
        color: build.color,
        detail: build.name + " #" + String(build.id),
        url: build.url,
      })),
    );
  const note = github
    ? "GitHub submitted verdicts and outstanding requests are distinct. Required reviewer and branch-protection policies have not been evaluated."
    : signal === "requested"
      ? "Assigned means reviewers were added to a non-draft PR. It does not mean they have started reviewing or approved the latest iteration."
      : signal === "reviewers"
        ? "Colours count explicitly required reviewers: green when all approved, yellow when one remains, red when two or more remain or a reviewer requests changes. This is not an all-policies verdict."
        : "";
  const tip: Tooltip = {
    source: "PR #" + String(row.id),
    title: label,
    fields,
    entries,
    groupReviewers: signal === "reviewers" && !github,
    note: [check.detail, note].filter(Boolean).join(" "),
    url: check.url || row.url,
  };
  let parts: SignalPart[] = [];
  if (["reviewers", "requested"].includes(signal))
    parts = (["green", "red", "amber", "gray"] as const).map((color) => ({
      color,
      count: people.filter((person) => person.color === color).length,
      label: {
        green: "approved",
        red: "changes requested",
        amber: "pending",
        gray: "unknown",
      }[color],
    }));
  else if (signal === "comments")
    parts = people.map((person, i) => ({
      color: i % 2 ? "amber" : "red",
      count: person.count || 0,
      label: person.name,
    }));
  else if (signal === "build")
    parts = (["green", "amber", "red", "gray"] as const).map((color) => ({
      color,
      count:
        row.evidence?.builds?.filter((build) => build.color === color).length ||
        0,
      label: {
        green: "passed",
        amber: "running",
        red: "unsuccessful",
        gray: "unknown",
      }[color],
    }));
  return { check, status, tip, people, parts };
};
