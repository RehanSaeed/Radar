export type Color = "green" | "amber" | "red" | "gray";
export type Signal =
  | "build"
  | "autocomplete"
  | "reviewers"
  | "comments"
  | "presence"
  | "requested"
  | "screenshots"
  | "diff";
export type Column = [Signal, string];
export interface Freshness {
  stale?: boolean;
  observedAt?: string;
}
export interface Chat {
  id?: string;
  url: string;
  name: string;
  activity?: "busy" | "idle" | "unknown";
  needsInput?: boolean;
  busySeconds?: number | null;
}
export interface Group {
  id: string;
  name: string;
  url?: string;
  kind: string;
  chats: Chat[];
}
export interface Scope {
  provider?: string;
  organization: string;
  project: string;
  repository: string;
}
export interface Person {
  name: string;
  avatarUrl?: string | null;
  color?: Color;
  required?: boolean;
  verdict?: string;
  count?: number;
  isGroup?: boolean;
  vote?: number | null;
}
export interface Check extends Freshness {
  color: Color;
  text: string;
  detail?: string;
  url?: string;
}
export interface Build {
  id: number;
  name: string;
  status: string;
  color: Color;
  url: string;
}
export interface ActivityEvent {
  id: string;
  date: string;
  kind: string;
  source: string;
}
export interface Row extends Freshness {
  id: number;
  url: string;
  title: string;
  status: string;
  mergeStatus?: string;
  head?: string;
  scope?: Scope;
  sessions?: Chat[];
  workItemIds: number[];
  checks: Record<Signal, Check>;
  reviewers?: Person[];
  commentAuthors?: Person[] | null;
  evidence?: {
    builds?: Build[];
    reviewers?: Person[];
    events?: ActivityEvent[];
    activityPartial?: boolean;
    threads?: { active: number; other: number } | null;
    screenshotCount?: number;
    autoCompleteBy?: string | null;
  };
}
export interface WorkItem extends Freshness {
  id: number;
  url?: string;
  title?: string;
  type?: string;
  state?: string;
  scope?: Scope;
  assignedTo?: string;
  assignedAvatar?: string | null;
  originalEstimate?: number | null;
  remainingWork?: number | null;
  completedWork?: number | null;
  remainingWorkState?: string;
  priority?: number | null;
  severity?: string | null;
  area?: string | null;
  iteration?: string | null;
  changedAt?: string | null;
  typeColor?: string;
  iconUrl?: string;
}
export interface Day {
  date: string;
  count: number | null;
  events?: ActivityEvent[];
}
export interface GithubSource {
  organization: string;
  login: string;
  url: string;
  days: Day[];
  restricted?: number;
}
export interface GithubActivity extends Freshness {
  sources: GithubSource[];
  errors?: string[];
}
export interface Snapshot {
  config: (Scope & { projectSession?: Chat }) | null;
  groups?: Group[];
  rows: Row[];
  workItems: WorkItem[];
  errors: string[];
  columns: Column[];
  updatedAt: string | null;
  nextRefreshAt?: number;
  autoRefreshEnabled?: boolean;
  githubActivity?: GithubActivity;
}
export interface Activity {
  observedAt: string;
  sessions: Chat[];
}
export interface Card {
  chat: Chat;
  chats: Chat[];
  groupId: string;
  prs: Row[];
}
export type FixKind = "build" | "conflicts";
export interface FixInput {
  kind: FixKind;
  chatUrl: string;
  prUrl: string;
  expectedHead: string;
}
export type TooltipField = [string, string | number, string?];
export interface TooltipEntry {
  label: string;
  color?: string;
  url?: string;
  detail?: string;
  person?: Person;
}
export interface Tooltip {
  source: string;
  title: string;
  fields: TooltipField[];
  entries?: TooltipEntry[];
  note?: string;
  url?: string;
  accent?: string;
}
