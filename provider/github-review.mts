import * as z from "zod/mini";
import type { Row, Snapshot } from "../ui/contracts";
import {
    parseGithubPullRequest,
    parseGithubViewer,
} from "../ui/github-pr-schema";
import { parseResult } from "./discovery.mjs";

const requestSchema = z.strictObject({
    prUrl: z.string().check(z.url()),
    expectedHead: z.string().check(z.regex(/^[0-9a-f]{40,64}$/i)),
    requestId: z
        .string()
        .check(
            z.regex(
                /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
            ),
        ),
});
const sourceSchema = z.strictObject({
    account: z.string().check(z.minLength(1)),
    organization: z.string().check(z.minLength(1)),
    repository: z.string().check(z.minLength(1)),
});
const toolListSchema = z.looseObject({
    tools: z.array(z.looseObject({ name: z.string() })),
});
const toolResultSchema = z.looseObject({
    isError: z.optional(z.boolean()),
    content: z.optional(
        z.array(
            z.looseObject({ type: z.string(), text: z.optional(z.string()) }),
        ),
    ),
});
const copilotReviewerPattern = /^copilot-pull-request-reviewer(?:\[bot\])?$/i;

type GithubReviewSource = {
    account: string;
    organization: string;
    repository: string;
};
type GithubReviewRequest = z.infer<typeof requestSchema>;
type GithubReviewRow = Pick<
    Row,
    "url" | "status" | "head" | "scope" | "stale" | "checks" | "evidence"
>;
type GithubReviewCall = (
    toolName: string,
    args: Record<string, unknown>,
) => Promise<unknown>;
type GithubReviewRequester = ((
    source: GithubReviewSource,
    input: GithubReviewRequest,
) => Promise<{ status: "submitted" }>) & {
    reset: (targets: string[]) => void;
    available: () => Promise<boolean>;
};

/** Identifies one selected account's requestable GitHub pull request. */
export function githubReviewTargetKey(
    source: GithubReviewSource,
    prUrl: string,
) {
    return [source.account, source.organization, source.repository, prUrl]
        .map((value) => value.toLowerCase())
        .join("/");
}

function isCopilotReviewer(name: string) {
    return (
        copilotReviewerPattern.test(name) || name.toLowerCase() === "copilot"
    );
}

/** Returns whether Copilot already appears among the recorded review requests. */
export function copilotReviewAlreadyRequested(
    row: Pick<GithubReviewRow, "evidence">,
): boolean {
    return !!row.evidence?.reviewers?.some((reviewer) =>
        isCopilotReviewer(reviewer.name),
    );
}

/** Explains why a GitHub Copilot review request is not currently available. */
export function githubReviewUnavailableReason(
    row: GithubReviewRow,
    capabilityAvailable: boolean,
): string {
    if (row.scope?.provider !== "github")
        return "This action is only available for GitHub pull requests.";
    if (!capabilityAvailable)
        return "The GitHub MCP connection does not expose Copilot review requests.";
    if (!row.scope.account)
        return "Select a GitHub account and refresh the dashboard.";
    if (row.status !== "Active")
        return "Only open, non-draft GitHub pull requests can be requested for review.";
    if (!row.head) return "Refresh the dashboard to identify the PR revision.";
    if (row.stale || row.checks.requested.stale)
        return "Refresh the dashboard to update outstanding review requests.";
    if (row.evidence?.reviewRequestsKnown !== true)
        return "Refresh the dashboard to verify outstanding GitHub review requests.";
    if (copilotReviewAlreadyRequested(row))
        return "A Copilot review is already requested for this PR.";
    return "";
}

/** Validates the selected GitHub PR against the current dashboard snapshot. */
export function prepareGithubReviewRequest(
    snapshot: Partial<Snapshot>,
    input: unknown,
): { source: GithubReviewSource; request: GithubReviewRequest } {
    const parsed = z.safeParse(requestSchema, input);
    if (!parsed.success) throw new Error("Invalid GitHub review request.");
    const request = parsed.data;
    const row = snapshot.rows?.find((item) => item.url === request.prUrl);
    if (!row)
        throw new Error(
            "This PR is no longer in the dashboard. Refresh before requesting a review.",
        );
    const reason = githubReviewUnavailableReason(row, true);
    if (reason) throw new Error(reason);
    if (row.head !== request.expectedHead)
        throw new Error(
            "The PR revision changed. Refresh and reopen the review request.",
        );
    if (
        row.scope?.provider !== "github" ||
        !row.scope.account ||
        !row.scope.organization ||
        !row.scope.repository
    )
        throw new Error(
            "The selected GitHub account or repository is unavailable.",
        );
    return {
        source: {
            account: row.scope.account,
            organization: row.scope.organization,
            repository: row.scope.repository,
        },
        request,
    };
}

/** Creates a one-shot, account-verified requester for GitHub Copilot reviews. */
export function createGithubReviewRequester(
    call: GithubReviewCall,
    listTools: () => Promise<unknown>,
): GithubReviewRequester {
    const attempted = new Map<string, string>();
    const pending = new Set<string>();
    const available = async () => {
        const { tools } = z.parse(toolListSchema, await listTools());
        const names = new Set(tools.map((tool) => tool.name));
        return ["get_me", "pull_request_read", "request_copilot_review"].every(
            (toolName) => names.has(toolName),
        );
    };
    const request: GithubReviewRequester = Object.assign(
        async (
            source: GithubReviewSource,
            input: GithubReviewRequest,
        ): Promise<{ status: "submitted" }> => {
            const parsed = z.safeParse(requestSchema, input);
            if (!parsed.success)
                throw new Error("Invalid GitHub review request.");
            const requestInput = parsed.data;
            const validatedSource = z.parse(sourceSchema, source);
            const parsedUrl = new URL(requestInput.prUrl);
            const path = /^\/([^/]+)\/([^/]+)\/pull\/([1-9]\d*)\/?$/.exec(
                parsedUrl.pathname,
            );
            if (
                parsedUrl.origin !== "https://github.com" ||
                parsedUrl.search ||
                parsedUrl.hash ||
                !path ||
                decodeURIComponent(path[1]).toLowerCase() !==
                    validatedSource.organization.toLowerCase() ||
                decodeURIComponent(path[2]).toLowerCase() !==
                    validatedSource.repository.toLowerCase()
            )
                throw new Error(
                    "The pull request URL does not match the selected GitHub repository.",
                );
            const pullNumber = Number(path[3]);
            if (!Number.isSafeInteger(pullNumber))
                throw new Error("Invalid GitHub pull request number.");
            const target = githubReviewTargetKey(
                validatedSource,
                requestInput.prUrl,
            );
            const key = target + "/" + requestInput.expectedHead.toLowerCase();
            if (attempted.has(key))
                throw new Error(
                    "This PR review request was already attempted. Refresh the dashboard before trying again.",
                );
            if (pending.has(key))
                throw new Error(
                    "A Copilot review request is already being submitted for this PR.",
                );
            pending.add(key);
            try {
                const { tools } = z.parse(toolListSchema, await listTools());
                const availableTools = new Set(tools.map((tool) => tool.name));
                const required = [
                    "get_me",
                    "pull_request_read",
                    "request_copilot_review",
                ];
                const missing = required.filter(
                    (toolName) => !availableTools.has(toolName),
                );
                if (missing.length)
                    throw new Error(
                        `GitHub MCP is missing required review tools: ${missing.join(", ")}.`,
                    );

                const viewer = parseGithubViewer(
                    parseResult(await call("get_me", {})),
                );
                if (
                    viewer.login.toLowerCase() !==
                    validatedSource.account.toLowerCase()
                )
                    throw new Error(
                        "GitHub MCP is signed in to a different account than the selected account.",
                    );

                const pullRequest = parseGithubPullRequest(
                    parseResult(
                        await call("pull_request_read", {
                            method: "get",
                            owner: validatedSource.organization,
                            repo: validatedSource.repository,
                            pullNumber,
                        }),
                    ),
                );
                const expectedUrl = `https://github.com/${encodeURIComponent(validatedSource.organization)}/${encodeURIComponent(validatedSource.repository)}/pull/${String(pullNumber)}`;
                if (
                    pullRequest.number !== pullNumber ||
                    pullRequest.html_url.toLowerCase() !==
                        expectedUrl.toLowerCase() ||
                    pullRequest.base.repo.full_name.toLowerCase() !==
                        `${validatedSource.organization}/${validatedSource.repository}`.toLowerCase()
                )
                    throw new Error(
                        "GitHub returned unexpected pull request data.",
                    );
                if (
                    pullRequest.state !== "open" ||
                    pullRequest.draft ||
                    pullRequest.merged
                )
                    throw new Error(
                        "Only open, non-draft GitHub pull requests can be requested for review.",
                    );
                if (pullRequest.head.sha !== requestInput.expectedHead)
                    throw new Error(
                        "The PR revision changed. Refresh and reopen the review request.",
                    );
                if (!pullRequest.requested_reviewers)
                    throw new Error(
                        "GitHub did not return outstanding reviewer requests. Refresh before requesting a review.",
                    );
                if (
                    pullRequest.requested_reviewers.some((reviewer) =>
                        isCopilotReviewer(
                            typeof reviewer === "string"
                                ? reviewer
                                : reviewer.login,
                        ),
                    )
                )
                    throw new Error(
                        "A Copilot review is already requested for this PR.",
                    );

                attempted.set(key, target);
                const result = z.parse(
                    toolResultSchema,
                    await call("request_copilot_review", {
                        owner: validatedSource.organization,
                        repo: validatedSource.repository,
                        pullNumber,
                    }),
                );
                if (result.isError)
                    throw new Error(
                        result.content
                            ?.filter((item) => item.type === "text")
                            .map((item) => item.text || "")
                            .join("\n") ||
                            "GitHub did not confirm the Copilot review request.",
                    );
                return { status: "submitted" };
            } finally {
                pending.delete(key);
            }
        },
        {
            reset: (targets: string[]) => {
                const refreshed = new Set(targets);
                for (const [key, target] of attempted) {
                    if (refreshed.has(target)) attempted.delete(key);
                }
            },
            available,
        },
    );
    return request;
}
