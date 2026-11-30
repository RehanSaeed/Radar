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
  isRemovedWorkItem,
  prPresentation,
  reviewApprovalColor,
  reviewApprovalText
};
