import { z } from "zod";
import { adoActivitySchema } from "../provider/calendar.mjs";
export { adoActivitySchema };
import { sprintSchema } from "../provider/sprint.mjs";
export const colorSchema = z.enum(["green", "amber", "red", "gray"]);
export const signalSchema = z.enum([
  "build",
  "autocomplete",
  "reviewers",
  "comments",
  "presence",
  "requested",
  "screenshots",
  "diff",
]);
const freshness = {
  stale: z.boolean().optional(),
  observedAt: z.string().optional(),
};
const activityFields = {
  activity: z.enum(["busy", "idle", "unknown"]).optional(),
  needsInput: z.boolean().optional(),
  busySeconds: z.number().nullish(),
};
export const chatSchema = z.object({
  id: z.string().optional(),
  url: z.string(),
  name: z.string(),
  ...activityFields,
});
export const groupSchema = z.object({
  id: z.string(),
  name: z.string(),
  url: z.string().nullish(),
  kind: z.string(),
  chats: z.array(chatSchema),
});
export const scopeSchema = z.object({
  provider: z.string().optional(),
  /** Selected GitHub login used to guard repository mutations. */
  account: z.string().optional(),
  organization: z.string(),
  project: z.string(),
  repository: z.string(),
});
export const personSchema = z.object({
  name: z.string(),
  avatarUrl: z.string().nullish(),
  color: colorSchema.optional(),
  required: z.boolean().optional(),
  verdict: z.string().optional(),
  count: z.number().optional(),
  isGroup: z.boolean().optional(),
  vote: z.number().nullish(),
});
const checkSchema = z.object({
  ...freshness,
  color: colorSchema,
  text: z.string(),
  detail: z.string().optional(),
  url: z.string().optional(),
});
const buildSchema = z.object({
  id: z.number(),
  name: z.string(),
  status: z.string(),
  color: colorSchema,
  url: z.string(),
});
const eventSchema = z.object({
  id: z.string(),
  date: z.string(),
  kind: z.string(),
  source: z.string(),
});
export const rowSchema = z.object({
  ...freshness,
  id: z.number(),
  url: z.string(),
  title: z.string(),
  status: z.string(),
  /** Last attempted PR read, distinct from a successful observation. */
  lastAttemptedAt: z.string().optional(),
  /** Recorded read failure; never evidence that a PR completed. */
  refreshError: z.string().optional(),
  mergeStatus: z.string().optional(),
  head: z.string().optional(),
  scope: scopeSchema.optional(),
  sessions: z.array(chatSchema).optional(),
  workItemIds: z.array(z.number()),
  checks: z.record(signalSchema, checkSchema),
  reviewers: z.array(personSchema).optional(),
  commentAuthors: z.array(personSchema).nullish(),
  evidence: z
    .object({
      builds: z.array(buildSchema).optional(),
      reviewers: z.array(personSchema).optional(),
      /** Whether GitHub returned the outstanding user-reviewer list. */
      reviewRequestsKnown: z.boolean().optional(),
      /** Whether blocking Azure DevOps policies passed for this revision. */
      requiredPoliciesPassed: z.boolean().optional(),
      /** Time the blocking-policy result was verified for this revision. */
      requiredPoliciesObservedAt: z.string().optional(),
      /** Source revision associated with the blocking-policy result. */
      requiredPoliciesHead: z.string().optional(),
      events: z.array(eventSchema).optional(),
      activityPartial: z.boolean().optional(),
      threads: z.object({ active: z.number(), other: z.number() }).nullish(),
      screenshotCount: z.number().optional(),
      autoCompleteBy: z.string().nullish(),
    })
    .optional(),
});
export const workItemSchema = z.object({
  ...freshness,
  id: z.number(),
  /** Confirmed parent work item ID returned by the source relationship metadata. */
  parentId: z.number().int().positive().optional(),
  url: z.string().optional(),
  title: z.string().optional(),
  type: z.string().optional(),
  state: z.string().optional(),
  scope: scopeSchema.optional(),
  assignedTo: z.string().optional(),
  assignedAvatar: z.string().nullish(),
  originalEstimate: z.number().nonnegative().nullish(),
  remainingWork: z.number().nonnegative().nullish(),
  completedWork: z.number().nonnegative().nullish(),
  remainingWorkState: z.string().optional(),
  priority: z.number().nullish(),
  severity: z.string().nullish(),
  area: z.string().nullish(),
  iteration: z.string().nullish(),
  changedAt: z.string().nullish(),
  typeColor: z.string().optional(),
  iconUrl: z.string().optional(),
});
export const daySchema = z.object({
  date: z.string(),
  count: z.number().int().nonnegative().nullable(),
  events: z.array(eventSchema).optional(),
});
export const githubSourceSchema = z.object({
  organization: z.string().optional(),
  login: z.string(),
  url: z.string(),
  days: z.array(daySchema),
  restricted: z.number().optional(),
});
export const githubActivitySchema = z.object({
  ...freshness,
  scope: z.literal("account").optional(),
  sources: z.array(githubSourceSchema),
  errors: z.array(z.string()).optional(),
});
export const snapshotSchema = z.object({
  config: z
    .looseObject({
      organization: z.string().optional(),
      project: z.string().optional(),
      repository: z.string().optional(),
      projectSession: chatSchema.optional(),
    })
    .nullable(),
  groups: z.array(groupSchema).optional(),
  rows: z.array(rowSchema),
  workItems: z.array(workItemSchema),
  sprints: z.array(sprintSchema).optional(),
  sprintErrors: z.array(z.string()).optional(),
  sprintsObservedAt: z.string().nullish(),
  discoveryObservedAt: z.string().nullish(),
  discoveryStale: z.boolean().optional(),
  errors: z.array(z.string()),
  columns: z.array(z.tuple([signalSchema, z.string()])),
  updatedAt: z.string().nullish(),
  nextRefreshAt: z.number().optional(),
  autoRefreshEnabled: z.boolean().optional(),
  githubActivity: githubActivitySchema.optional(),
  adoActivity: adoActivitySchema.optional(),
});
export const activitySchema = z.object({
  observedAt: z.string(),
  scope: z.string().nullish(),
  sessions: z.array(z.object({ id: z.string(), ...activityFields })),
});
export const avatarSchema = z.object({ image: z.string().nullable() });
export const fetchedAvatarSchema = z.object({ image: z.string() });
export const invalidationSchema = z.object({ invalidated: z.literal(true) });
export const browserAvatarSchema = z.object({ permitted: z.literal(true) });
export const preferencesSchema = z.object({ autoRefreshEnabled: z.boolean() });
export const autocompleteSchema = z.object({
  enabled: z.boolean(),
  verified: z.literal(true),
});
export const completionPlanSchema = z.object({
  requestId: z.uuid(),
  identity: z.string().min(1),
  organization: z.string(),
  project: z.string(),
  repository: z.string(),
  strategy: z.string(),
  title: z.string(),
  id: z.number(),
  source: z.string(),
  target: z.string(),
  head: z.string(),
});
export const completionResultSchema = z.object({
  status: z.literal("completed"),
});
export const publishSchema = z.object({ verified: z.literal(true) });
export const receiptSchema = z.object({
  status: z.string(),
  count: z.number().optional(),
});
