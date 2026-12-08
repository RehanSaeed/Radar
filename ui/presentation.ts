import {
  prPresentation,
  visibleColumns,
  workTypePresentation,
} from "../provider/model.mjs";
import type {
  Color,
  Column,
  Day,
  GithubSource,
  Row,
  Snapshot,
  Tooltip,
  WorkItem,
  Chat,
} from "./contracts";
export const colors: Color[] = ["green", "amber", "red", "gray"];
export const prTabId = (cardId: string, url: string) =>
  cardId + "-pr-" + encodeURIComponent(url);
export const prStatusLabel = (row: Row) => {
  const presentation = prPresentation(row.status, row.mergeStatus);
  if (row.scope?.provider !== "github") return presentation.label;
  switch (presentation.tone) {
    case "active":
      return "Open";
    case "completed":
      return "Merged";
    case "abandoned":
      return "Closed";
    default:
      return presentation.label;
  }
};
export const formatWork = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
export const statusClass = (color?: string) =>
  "radar-status radar-status--" +
  (colors.find((value) => value === color) || "gray");
export const tint = (color?: string | null) => {
  return color && colors.some((value) => value === color)
    ? `var(--${color})`
    : color && /^#[0-9a-f]{6}$/i.test(color)
      ? color
      : "var(--gray)";
};
export const safeUrl = (value?: string | null, image = false) => {
  try {
    const url = new URL(value || "");
    if (image)
      return url.protocol === "https:" &&
        (url.hostname === "dev.azure.com" ||
          url.hostname.endsWith(".visualstudio.com"))
        ? url.href
        : undefined;
    return ["https:", "ghapp:"].includes(url.protocol) ? url.href : undefined;
  } catch {
    return undefined;
  }
};
export const distribution = (row: Row): Record<Color, number> => {
  const counts = { green: 0, amber: 0, red: 0, gray: 0 };
  for (const [key] of visibleColumns(row.checks))
    counts[row.checks[key].color]++;
  return counts;
};
export const completionReason = (
  row: Row,
  definitions?: Column[],
): string | undefined => {
  if (row.scope?.provider === "github") {
    if (row.status.toLowerCase() !== "active")
      return "Only open, non-draft GitHub pull requests can be merged.";
    if (row.stale || !row.head)
      return "Refresh the dashboard to verify the current GitHub PR revision.";
    if (!row.scope.account)
      return "Select a GitHub account and refresh the dashboard.";
    if (
      (["build", "reviewers", "comments"] as const).some((key) => {
        const check = row.checks[key];
        return check.stale || check.color === "red" || check.color === "amber";
      })
    )
      return "Resolve the recorded GitHub checks and review feedback, then refresh before merging.";
    if (row.mergeStatus?.toLowerCase() !== "succeeded")
      return "GitHub has not reported a clean merge state. Check its required reviews and checks.";
    return undefined;
  }
  if (row.status.toLowerCase() !== "active")
    return "Only active pull requests can be completed.";
  if (row.stale) return "Refresh the dashboard to verify current PR status.";
  if (!row.head) return "Refresh the dashboard to identify the PR revision.";
  const checks = visibleColumns(row.checks, definitions).map(
    ([key]) => row.checks[key],
  );
  if (!checks.length)
    return "No current status checks are available for this pull request.";
  if (checks.some((check) => check.stale))
    return "Refresh the dashboard to verify current status checks.";
  if (checks.some((check) => check.color !== "green"))
    return "All displayed status checks must be green and current.";
  if (row.mergeStatus?.toLowerCase() !== "succeeded")
    return "A successful merge-status check is required.";
  return undefined;
};
export const evidenceSource = (row: Row, key: string, state: Snapshot) => {
  const scope = row.scope || state.config;
  if (row.scope?.provider === "github") {
    if (key === "build")
      return row.stale || row.checks.build.stale
        ? row.url + "/checks"
        : row.checks.build.url || row.url + "/checks";
    return row.url;
  }
  if (!scope?.organization || !scope.project || !scope.repository)
    return row.url;
  const base =
    "https://dev.azure.com/" +
    encodeURIComponent(scope.organization) +
    "/" +
    encodeURIComponent(scope.project);
  if (key === "comments")
    return (
      base +
      "/_apis/git/repositories/" +
      encodeURIComponent(scope.repository) +
      "/pullRequests/" +
      String(row.id) +
      "/threads?api-version=7.1"
    );
  if (key === "build")
    return (
      base +
      "/_apis/build/builds?branchName=" +
      encodeURIComponent("refs/pull/" + String(row.id) + "/merge") +
      "&queryOrder=queueTimeDescending&api-version=7.1"
    );
  return row.url;
};
export const fixOwner = (
  state: Snapshot,
  row: Row,
  chat: Chat,
): Chat | undefined => {
  const linked = (state.groups || [])
    .flatMap((group) => group.chats)
    .filter(
      (item) =>
        item.id &&
        row.sessions?.some(
          (owner) => owner.id === item.id && owner.url === item.url,
        ),
    );
  return linked.find((item) => item.id === chat.id) || linked[0];
};
export const workTooltip = (item: WorkItem): Tooltip => {
  const color = item.typeColor
    ? "#" + item.typeColor.replace(/^#/, "")
    : workTypePresentation(item.type).color;
  const fields: Tooltip["fields"] = [
    ["Type", item.type || "Unknown", color || "gray"],
    [
      "Status",
      item.state || "Unknown",
      /^(closed|done|completed)$/i.test(item.state || "")
        ? "green"
        : /^(active|in progress|committed)$/i.test(item.state || "")
          ? "amber"
          : "gray",
    ],
    ["Assigned to", item.assignedTo ?? "Not yet read"],
  ];
  if (item.scope?.provider !== "github")
    for (const [label, value] of [
      ["Estimate", item.originalEstimate],
      ["Remaining", item.remainingWork],
      ["Completed", item.completedWork],
    ] as const) {
      if (typeof value === "number" && Number.isFinite(value))
        fields.push([label, formatWork(value) + " ADO units"]);
      else if (label === "Remaining")
        fields.push([label, item.remainingWorkState || "Not yet read"]);
    }
  for (const [label, value] of [
    ["Priority", item.priority],
    ["Severity", item.severity],
    ["Area", item.area],
    ["Iteration", item.iteration],
    ["Updated", item.changedAt],
    ["Observed", item.observedAt],
  ] as const) {
    if (value !== null && value !== undefined && value !== "")
      fields.push([label, value]);
  }
  if (item.stale)
    fields.push(["Freshness", "Last-known data; latest read failed"]);
  return {
    source:
      item.scope?.provider === "github"
        ? `#${String(item.id)}`
        : `${item.type || "Work item"} #${String(item.id)}`,
    title: item.title || "Metadata unavailable",
    fields,
    accent: color || "gray",
    url: item.url,
    entries:
      item.assignedTo && item.assignedTo !== "Unassigned"
        ? [
            {
              label: item.assignedTo,
              person: { name: item.assignedTo, avatarUrl: item.assignedAvatar },
            },
          ]
        : [],
  };
};
export const calendarTooltip = (
  day: Day,
  unit: string,
  sources?: GithubSource[],
): Tooltip => {
  const entries: NonNullable<Tooltip["entries"]> = [];
  if (sources) {
    for (const source of sources) {
      const count = source.days.find((value) => value.date === day.date)?.count;
      entries.push({
        label: source.login,
        url: source.url,
        color: (count || 0) > 0 ? "green" : "gray",
        detail:
          count === undefined || count === null
            ? "Not returned"
            : String(count) + " contributions",
      });
    }
  }
  {
    const counts = new Map<
      string,
      {
        /** Human-readable accessible label for the control or observation. */
        label: string;
        /** Verified source destination for this evidence. */
        url: string;
        /** Recorded count, not an estimated completion percentage. */
        count: number;
      }
    >();
    for (const event of day.events || []) {
      const key = event.kind + "|" + event.source;
      counts.set(key, {
        label: event.kind,
        url: event.source,
        count: (counts.get(key)?.count || 0) + 1,
      });
    }
    entries.push(
      ...[...counts.values()].map((entry) => ({
        ...entry,
        label: String(entry.count) + " × " + entry.label,
      })),
    );
  }
  return {
    source: sources ? "Contributions" : "Azure DevOps activity",
    title: day.date + " · UTC",
    fields: [
      [
        "Recorded",
        day.count === null ? "Not returned" : String(day.count) + " " + unit,
        (day.count || 0) > 0 ? "green" : "gray",
      ],
    ],
    entries,
    note: sources
      ? "GitHub contributions include all accessible organizations and repositories for each account, not just selected projects. Azure DevOps entries are recorded PR events. Missing or restricted history does not mean no activity."
      : "Recorded PR events only, not a complete measure of work.",
  };
};
