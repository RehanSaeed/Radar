import {
  visibleColumns,
  workTypePresentation,
} from "../.github/extensions/scheduling-work/model.mjs";
import type {
  Color,
  Day,
  GithubSource,
  Row,
  Snapshot,
  Tooltip,
  WorkItem,
  Chat,
} from "./contracts";

export const colors: Color[] = ["green", "amber", "red", "gray"];
export const formatWork = (value: number) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
export function tint(color?: string | null) {
  return colors.includes(color as Color)
    ? `var(--${color})`
    : /^#[0-9a-f]{6}$/i.test(color || "")
      ? color!
      : "var(--gray)";
}
export function safeUrl(value?: string | null, image = false) {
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
}
export function distribution(row: Row): Record<Color, number> {
  const counts = { green: 0, amber: 0, red: 0, gray: 0 };
  for (const [key] of visibleColumns(row.checks))
    counts[row.checks[key].color]++;
  return counts;
}
export function evidenceSource(row: Row, key: string, state: Snapshot) {
  const scope = row.scope || state.config;
  if (!scope) return row.url;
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
      row.id +
      "/threads?api-version=7.1"
    );
  if (key === "build")
    return (
      base +
      "/_apis/build/builds?branchName=" +
      encodeURIComponent("refs/pull/" + row.id + "/merge") +
      "&queryOrder=queueTimeDescending&api-version=7.1"
    );
  return row.url;
}
export function fixOwner(state: Snapshot, row: Row, chat: Chat) {
  const linked = (state.groups || [])
    .flatMap((group) => group.chats)
    .filter(
      (item) =>
        item.id &&
        row.sessions?.some(
          (owner) =>
            (owner.id && owner.id === item.id) ||
            (owner.url && owner.url === item.url),
        ),
    );
  return linked.find((item) => item.id === chat.id) || linked[0];
}
export function workTooltip(item: WorkItem): Tooltip {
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
    source: `${item.type || "Work item"} #${item.id}`,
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
}
export function calendarTooltip(
  day: Day,
  unit: string,
  sources?: GithubSource[],
): Tooltip {
  const entries: NonNullable<Tooltip["entries"]> = [];
  if (sources) {
    for (const source of sources) {
      const count = source.days.find((value) => value.date === day.date)?.count;
      entries.push({
        label: source.organization,
        url: source.url,
        color: (count || 0) > 0 ? "green" : "gray",
        detail:
          source.login +
          " · " +
          (count === undefined || count === null
            ? "Not returned"
            : count + " contributions"),
      });
    }
  } else {
    const counts = new Map<
      string,
      { label: string; url: string; count: number }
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
        label: entry.count + " × " + entry.label,
      })),
    );
  }
  return {
    source: sources ? "GitHub contributions" : "Azure DevOps activity",
    title: day.date + " · UTC",
    fields: [
      [
        "Recorded",
        day.count === null ? "Not returned" : day.count + " " + unit,
        (day.count || 0) > 0 ? "green" : "gray",
      ],
    ],
    entries,
    note: sources
      ? "Only returned Microsoft organization calendars are included. Missing or restricted history does not mean no activity."
      : "Recorded PR events only, not a complete measure of work.",
  };
}
