import { z } from "zod";

const viewerSchema = z.object({ login: z.string().min(1) });
const pullRequestSchema = z.object({
  number: z.number().int().positive(),
  html_url: z.url(),
  title: z.string(),
  state: z.enum(["open", "closed"]),
  draft: z.boolean(),
  merged: z.boolean(),
  mergeable_state: z.string().optional(),
  head: z.object({ sha: z.string().regex(/^[0-9a-f]{40,64}$/i) }),
  base: z.object({ repo: z.object({ full_name: z.string().min(1) }) }),
});

export const parseGithubViewer = (data: unknown) => viewerSchema.parse(data);
export const parseGithubPullRequest = (data: unknown) =>
  pullRequestSchema.parse(data);
