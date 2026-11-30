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
  prPresentation
};
