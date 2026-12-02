import { z } from "zod";
import type { WorkItem } from "../ui/contracts";
import type { GithubApi, GithubPrSource } from "./github-pr.mjs";

const issueSchema = z.object({
    issue: z.object({
        number: z.number().int().positive(),
        html_url: z.url(),
        title: z.string(),
        state: z.string(),
        updated_at: z.string().nullish(),
        assignees: z.array(z.object({ login: z.string() })).optional(),
        closed_by_pull_requests: z
            .object({
                total_count: z.number().int().nonnegative(),
                references: z.array(z.object({ url: z.url() })),
            })
            .optional(),
    }),
});

export async function readGithubIssues(
    api: GithubApi,
    source: GithubPrSource,
    prUrl: string,
    body: string | null | undefined,
) {
    const escape = (value: string) =>
        value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const repository = `${escape(source.organization)}/${escape(source.repository)}`;
    const references = new RegExp(
        `(?<![\\w/.-])(?:https://github\\.com/${repository}/issues/|${repository}#|#)([1-9]\\d*)\\b`,
        "gi",
    );
    const ids = [
        ...new Set(
            [...(body || "").matchAll(references)]
                .map((match) => Number(match[1]))
                .filter(Number.isSafeInteger),
        ),
    ].slice(0, 20);
    const scope = {
        provider: "github",
        account: source.account,
        organization: source.organization,
        project: source.repository,
        repository: source.repository,
    };
    const items: WorkItem[] = [];
    let failed = false;
    for (const id of ids) {
        try {
            const { issue } = issueSchema.parse(
                await api("issue_read", {
                    method: "get",
                    owner: source.organization,
                    repo: source.repository,
                    issue_number: id,
                }),
            );
            const expected = `https://github.com/${encodeURIComponent(source.organization)}/${encodeURIComponent(source.repository)}/issues/${String(id)}`;
            const pullUrl = `https://github.com/${encodeURIComponent(source.organization)}/${encodeURIComponent(source.repository)}/pull/${String(id)}`;
            if (
                issue.number === id &&
                issue.html_url.toLowerCase() === pullUrl.toLowerCase()
            )
                continue;
            if (
                issue.number !== id ||
                issue.html_url.toLowerCase() !== expected.toLowerCase() ||
                !issue.closed_by_pull_requests
            )
                throw new Error("Unexpected issue identity.");
            if (
                issue.closed_by_pull_requests.references.some(
                    (reference) =>
                        reference.url.toLowerCase() === prUrl.toLowerCase(),
                )
            ) {
                items.push({
                    id,
                    url: issue.html_url,
                    title: issue.title,
                    state: issue.state,
                    type: "Issue",
                    scope,
                    assignedTo:
                        issue.assignees
                            ?.map((person) => person.login)
                            .join(", ") || "Unassigned",
                    changedAt: issue.updated_at,
                    observedAt: new Date().toISOString(),
                });
            }
        } catch {
            failed = true;
        }
    }
    return { items, failed };
}
