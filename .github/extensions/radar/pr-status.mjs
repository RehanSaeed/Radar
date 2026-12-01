const columns = [
  ["build", "Build status"],
  ["autocomplete", "Auto-complete"],
  ["reviewers", "PR reviewers"],
  ["comments", "Active comments"],
  ["presence", "Proof of Presence"],
  ["requested", "Review requested"],
  ["screenshots", "PR screenshots"],
  ["diff", "Screenshot diff"]
];
function visibleColumns(checks, definitions = columns) {
  return definitions.filter(
    ([key]) => checks[key]?.text !== "Unknown" && checks[key]?.text !== "Required approval count unavailable" && !(["diff", "screenshots", "autocomplete", "requested"].includes(
      key
    ) && checks[key]?.text === "Not applicable") && !(checks.requested?.text === "Draft" && ["autocomplete", "requested"].includes(key))
  );
}
function readinessArcs(counts) {
  const values = Object.entries(counts).filter(
    ([, count]) => Number.isFinite(count) && count > 0
  );
  const total = values.reduce((sum, [, count]) => sum + count, 0);
  let offset = -Math.PI / 2;
  const point = (r, angle) => `${String(36 + r * Math.cos(angle))} ${String(36 + r * Math.sin(angle))}`;
  return values.map(([color, count]) => {
    const sweep = count / total * Math.PI * 2;
    const start = offset, end = offset + sweep;
    offset += sweep;
    const large = end - start > Math.PI ? 1 : 0;
    const d = values.length === 1 ? "M36 2a34 34 0 1 1 0 68a34 34 0 1 1 0-68M36 12a24 24 0 1 0 0 48a24 24 0 1 0 0-48" : `M${point(34, start)}A34 34 0 ${String(large)} 1 ${point(34, end)}L${point(24, end)}A24 24 0 ${String(large)} 0 ${point(24, start)}Z`;
    return {
      color,
      d,
      fraction: count / total,
      separator: values.length > 1 ? `M${point(23, start)}L${point(35, start)}` : null
    };
  });
}
function reviewApprovalText(reviewers) {
  const required = reviewers.filter((reviewer) => reviewer.required === true);
  const remaining = required.filter(
    (reviewer) => !((reviewer.vote ?? 0) >= 5)
  ).length;
  const blocking = reviewers.filter(
    (reviewer) => (reviewer.vote ?? 0) < 0
  ).length;
  const text = required.length ? `${String(remaining)} required approval${remaining === 1 ? "" : "s"} remaining` : "Required approval count unavailable";
  return text + (blocking ? ` \xB7 ${String(blocking)} changes requested` : "");
}
function reviewApprovalColor(remaining, blocked = false) {
  return blocked ? "red" : remaining === null ? "gray" : remaining === 0 ? "green" : remaining === 1 ? "amber" : "red";
}
function isRemovedWorkItem(item) {
  return typeof item.state === "string" && item.state.trim().toLowerCase() === "removed";
}
function prPresentation(status, mergeStatus) {
  const normalized = String(status || "").toLowerCase();
  const merge = String(mergeStatus || "").toLowerCase();
  return {
    label: normalized === "active" ? "Active" : normalized === "draft" ? "Draft" : normalized === "completed" ? "Completed" : normalized === "abandoned" ? "Abandoned" : "Unavailable",
    tone: normalized === "active" ? "active" : normalized === "completed" ? "completed" : normalized === "abandoned" ? "abandoned" : "neutral",
    conflict: merge === "conflicts",
    mergeLabel: merge === "conflicts" ? "Merge conflicts" : merge === "succeeded" ? "No merge conflicts" : merge === "queued" ? "Checking merge conflicts" : merge === "failure" ? "Merge check failed" : merge === "rejectedbypolicy" ? "Merge rejected by policy" : "Merge state unavailable"
  };
}
export {
  columns,
  isRemovedWorkItem,
  prPresentation,
  readinessArcs,
  reviewApprovalColor,
  reviewApprovalText,
  visibleColumns
};
