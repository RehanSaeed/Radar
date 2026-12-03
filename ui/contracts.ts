import type { z } from "zod";
import type {
  activitySchema,
  chatSchema,
  colorSchema,
  daySchema,
  githubActivitySchema,
  githubSourceSchema,
  groupSchema,
  personSchema,
  rowSchema,
  scopeSchema,
  signalSchema,
  snapshotSchema,
  workItemSchema,
} from "./schemas";
export type Color = z.infer<typeof colorSchema>;
export type Signal = z.infer<typeof signalSchema>;
export type Column = [Signal, string];
export type Chat = z.infer<typeof chatSchema>;
export type Group = z.infer<typeof groupSchema>;
export type Scope = z.infer<typeof scopeSchema>;
export type Person = z.infer<typeof personSchema>;
export type Row = z.infer<typeof rowSchema>;
export type WorkItem = z.infer<typeof workItemSchema>;
export type Day = z.infer<typeof daySchema>;
export type GithubSource = z.infer<typeof githubSourceSchema>;
export type GithubActivity = z.infer<typeof githubActivitySchema>;
export type Snapshot = z.infer<typeof snapshotSchema>;
export type Activity = z.infer<typeof activitySchema>;
export interface ReadinessFilter {
  /** Readiness observation selecting the filtered conversation cards. */
  key: Signal;
  /** Recorded semantic status, with unknown distinct from passing. */
  color: Color;
}
export interface Card {
  /** Primary conversation whose identity owns this rendered card. */
  chat: Chat;
  /** Distinct conversations sharing this card's pull requests. */
  chats: Chat[];
  /** Native coordination group containing the primary conversation. */
  groupId: string;
  /** Verified pull requests associated with this workstream. */
  prs: Row[];
}
export type FixKind = "build" | "conflicts" | "review";
export interface FixInput {
  /** Existing PR problem the agent should investigate. */
  kind: FixKind;
  /** Verified directly owning conversation URL. */
  chatUrl: string;
  /** Existing pull request URL; never a request to create or merge one. */
  prUrl: string;
  /** Revision reviewed when opening the confirmation. */
  expectedHead: string;
}
export type TooltipField = [string, string | number, string?];
export interface TooltipEntry {
  /** Human-readable evidence item. */
  label: string;
  /** Semantic status colour or validated hexadecimal work-type colour. */
  color?: string;
  /** Optional verified evidence source. */
  url?: string;
  /** Supporting detail, not HTML markup. */
  detail?: string;
  /** Recorded identity for an optional portrait. */
  person?: Person;
}
export interface Tooltip {
  /** Noninteractive control help uses tooltip semantics; evidence defaults to a dialog. */
  role?: "tooltip" | "dialog";
  /** Provenance label shown above the title. */
  source: string;
  /** Accessible heading describing the inspected datum. */
  title: string;
  /** Label/value pairs with optional semantic colours. */
  fields: TooltipField[];
  /** Detailed recorded people, builds or source events. */
  entries?: TooltipEntry[];
  /** Group reviewer entries by their recorded required flag. */
  groupReviewers?: boolean;
  /** Limitations or interpretation guidance. */
  note?: string;
  /** Evidence source link. */
  url?: string;
  /** Semantic or validated work-type colour for the accent. */
  accent?: string;
}
