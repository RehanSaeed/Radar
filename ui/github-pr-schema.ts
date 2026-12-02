import { z } from "zod";

const viewerSchema = z.object({ login: z.string().min(1) });
export const githubMergeMethodSchema = z.enum(["merge", "squash", "rebase"]);
const userSchema = z.object({
  login: z.string(),
  avatar_url: z.string().nullish(),
});
const pullRequestSchema = z.object({
  number: z.number().int().positive(),
  html_url: z.url(),
  title: z.string(),
  state: z.enum(["open", "closed"]),
  draft: z.boolean(),
  merged: z.boolean(),
  body: z.string().nullish(),
  auto_merge: z
    .object({ enabled_by: z.union([z.string(), userSchema]).nullish() })
    .nullish(),
  requested_reviewers: z.array(z.union([z.string(), userSchema])).optional(),
  requested_teams: z.array(z.object({ name: z.string() })).optional(),
  mergeable_state: z.string().optional(),
  mergeable: z.boolean().nullish(),
  head: z.object({
    sha: z.string().regex(/^[0-9a-f]{40,64}$/i),
    ref: z.string().min(1).optional(),
  }),
  base: z.object({
    sha: z
      .string()
      .regex(/^[0-9a-f]{40,64}$/i)
      .optional(),
    ref: z.string().min(1).optional(),
    repo: z.object({
      full_name: z.string().min(1),
      allow_merge_commit: z.boolean().optional(),
      allow_squash_merge: z.boolean().optional(),
      allow_rebase_merge: z.boolean().optional(),
    }),
  }),
});

export const parseGithubViewer = (data: unknown) => viewerSchema.parse(data);
export const parseGithubPullRequest = (data: unknown) =>
  pullRequestSchema.parse(data);
export const parseGithubStatus = (data: unknown) =>
  z
    .object({
      sha: z.string(),
      state: z.string(),
      total_count: z.number().int().nonnegative(),
      statuses: z.array(z.object({ context: z.string(), state: z.string() })),
    })
    .parse(data);
export const parseGithubChecks = (data: unknown) =>
  z
    .object({
      total_count: z.number().int().nonnegative(),
      check_runs: z.array(
        z.object({
          id: z.number(),
          name: z.string(),
          head_sha: z.string().optional(),
          status: z.string(),
          conclusion: z.string().nullish(),
          html_url: z.string().nullish(),
        }),
      ),
    })
    .parse(data);
export const parseGithubReviews = (data: unknown) =>
  z
    .array(
      z.object({
        user: userSchema.nullish(),
        state: z.string(),
        commit_id: z.string().optional(),
        submitted_at: z.string().nullish(),
      }),
    )
    .parse(data);
export const parseGithubThreads = (data: unknown) =>
  z
    .object({
      pageInfo: z.object({ hasNextPage: z.boolean() }),
      review_threads: z.array(
        z.object({
          is_resolved: z.boolean(),
          total_count: z.number().int().nonnegative(),
        }),
      ),
    })
    .parse(data);
