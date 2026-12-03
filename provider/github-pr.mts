import * as z from "zod/mini";
import type { Chat, Row } from "../ui/contracts";
import { columns } from "./pr-status.mjs";
import { light } from "./evidence.mjs";
import { parseResult } from "./discovery.mjs";
import { readGithubEvidence } from "./github-evidence.mjs";
import {
    parseGithubPullRequest,
    parseGithubViewer,
} from "../ui/github-pr-schema";

const sessionItemSchema = z.looseObject({
    type: z.optional(z.unknown()),
    id: z.optional(z.unknown()),
    app_url: z.optional(z.unknown()),
    is_my_copilot: z.optional(z.unknown()),
    created_pr_repo: z.optional(z.unknown()),
    created_pr_number: z.optional(z.unknown()),
    name: z.optional(z.unknown()),
    title: z.optional(z.unknown()),
});
const resultSchema = z.looseObject({
    isError: z.optional(z.boolean()),
    content: z.optional(
        z.array(
            z.looseObject({ type: z.string(), text: z.optional(z.string()) }),
        ),
    ),
    headers: z.optional(
        z.record(z.string(), z.union([z.string(), z.number()])),
    ),
    _meta: z.optional(
        z.nullish(
            z.looseObject({
                headers: z.optional(
                    z.record(z.string(), z.union([z.string(), z.number()])),
                ),
            }),
        ),
    ),
});
const thrownErrorSchema = z.looseObject({
    headers: z.optional(
        z.record(z.string(), z.union([z.string(), z.number()])),
    ),
    _meta: z.optional(
        z.nullish(
            z.looseObject({
                headers: z.optional(
                    z.record(z.string(), z.union([z.string(), z.number()])),
                ),
            }),
        ),
    ),
});

export type GithubPrSource = {
    /** Selected GitHub login; MCP identity must match this account. */
    account: string;
    /** Owner or organization of the selected repository. */
    organization: string;
    /** Selected repository name. */
    repository: string;
};

export type GithubPullRequest = ReturnType<typeof parseGithubPullRequest> & {
    /** Account-verified observations, with explicit per-read failures. */
    signals?: Awaited<ReturnType<typeof readGithubEvidence>>;
};
/** Account-verified wrapper around the GitHub MCP read tools. */
export type GithubApi = (
    toolName: "get_me" | "pull_request_read" | "issue_read",
    args: Record<string, unknown>,
) => Promise<unknown>;
export type GithubSessionPr = {
    /** Pull request number associated with these discovered sessions. */
    id: number;
    /** Native Copilot sessions that expose this repository/PR association. */
    sessions: Chat[];
};
type GithubScope = NonNullable<Row["scope"]> & {
    provider: "github";
    account: string;
};
export type GithubPrRow = Omit<Row, "scope"> & { scope: GithubScope };

export type GithubReaderOptions = {
    /** Invokes a GitHub MCP tool and returns its untrusted result. */
    call: (toolName: string, args: Record<string, unknown>) => Promise<unknown>;
    /** Supplies a deterministic clock for cooldown calculations. */
    now?: () => number;
    /** Persists the selected account's cooldown deadline. */
    onCooldown?: (until: number) => void;
    /** Reuses an identity-verified MCP client within one refresh. */
    clients?: Map<string, Promise<GithubApi>>;
};

function githubPrUrl(source: GithubPrSource, id: number): string {
    return `https://github.com/${encodeURIComponent(source.organization)}/${encodeURIComponent(source.repository)}/pull/${String(id)}`;
}

function errorText(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
}

function isValidationError(error: unknown): boolean {
    return (
        error instanceof Error &&
        (error.name === "$ZodError" || error.name === "ZodError")
    );
}

function cooldownFrom(
    text: string,
    headers: Record<string, string | number>,
    now: number,
): number {
    const duration =
        /\bretry after\s+((?:\d+(?:\.\d+)?(?:h|m|s))+)/i.exec(text)?.[1] || "";
    const units = [...duration.matchAll(/(\d+(?:\.\d+)?)(h|m|s)/gi)].reduce(
        (total, match) => {
            const unit = match[2].toLowerCase();
            const seconds =
                unit === "h" ? 3600 : unit === "m" ? 60 : unit === "s" ? 1 : 0;
            return total + Number(match[1]) * seconds;
        },
        0,
    );
    const retryValue = Object.hasOwn(headers, "retry-after")
        ? headers["retry-after"]
        : Object.hasOwn(headers, "Retry-After")
          ? headers["Retry-After"]
          : "";
    const retry = String(retryValue);
    const reset = headers["x-ratelimit-reset"];
    const retrySeconds = Number(retry);
    const retryDate =
        retry && !Number.isFinite(retrySeconds)
            ? Date.parse(retry)
            : Number.NaN;
    const resetSeconds = Number(reset);
    return Math.max(
        now + 60000,
        now + units * 1000,
        retry && Number.isFinite(retrySeconds) ? now + retrySeconds * 1000 : 0,
        Number.isFinite(retryDate) ? retryDate : 0,
        reset && Number.isFinite(resetSeconds) ? resetSeconds * 1000 : 0,
    );
}

function createGithubClient(
    source: GithubPrSource,
    { call, now = Date.now, onCooldown = () => {} }: GithubReaderOptions,
): Promise<GithubApi> {
    let cooldownUntil = 0;
    const api: GithubApi = async (toolName, args) => {
        if (cooldownUntil > now()) {
            const error = new Error(
                `GitHub MCP cooldown for selected account ${source.account}.`,
            );
            Object.assign(error, { retryAt: cooldownUntil });
            throw error;
        }
        let response: unknown;
        try {
            response = await call(toolName, args);
        } catch (error) {
            const parsedError = z.safeParse(thrownErrorSchema, error);
            const errorHeaders = parsedError.success
                ? parsedError.data._meta?.headers || parsedError.data.headers
                : undefined;
            response = {
                isError: true,
                content: [
                    {
                        type: "text",
                        text: `GitHub MCP ${toolName}: ${errorText(error)}`,
                    },
                ],
                ...(errorHeaders ? { headers: errorHeaders } : {}),
            };
        }

        const result = z.parse(resultSchema, response);
        const headers = result._meta?.headers || result.headers || {};
        const text = result.isError
            ? (result.content || [])
                  .filter((item) => item.type === "text")
                  .map((item) => item.text || "")
                  .join("\n")
            : "";
        const limited =
            /\b429\b|rate.limit|throttl/i.test(text) ||
            headers["x-ratelimit-remaining"] === "0" ||
            headers["x-ratelimit-remaining"] === 0;
        if (limited) {
            const until = cooldownFrom(text, headers, now());
            cooldownUntil = until;
            onCooldown(until);
            if (result.isError) {
                const error = new Error(
                    `GitHub MCP requested a cooldown for selected account ${source.account}: ${text}`,
                );
                Object.assign(error, { retryAt: until });
                throw error;
            }
        }
        return parseResult(response);
    };

    return (async () => {
        let viewer: ReturnType<typeof parseGithubViewer>;
        try {
            viewer = parseGithubViewer(await api("get_me", {}));
        } catch (error) {
            if (isValidationError(error))
                throw new Error("GitHub returned invalid account data.");
            throw error;
        }
        if (viewer.login.toLowerCase() !== source.account.toLowerCase())
            throw new Error(
                "GitHub MCP is signed in to a different account than the selected account.",
            );
        return api;
    })();
}

export function githubSessionPrs(
    source: GithubPrSource,
    items: readonly unknown[],
    excludedId: string,
): GithubSessionPr[] {
    const repository =
        `${source.organization}/${source.repository}`.toLowerCase();
    const prs = new Map<number, GithubSessionPr>();
    for (const input of items) {
        const parsed = z.safeParse(sessionItemSchema, input);
        if (!parsed.success) continue;
        const item = parsed.data;
        if (
            item.type !== "session" ||
            item.id === excludedId ||
            item.is_my_copilot ||
            typeof item.app_url !== "string" ||
            typeof item.id !== "string" ||
            typeof item.created_pr_repo !== "string" ||
            item.created_pr_repo.toLowerCase() !== repository ||
            typeof item.created_pr_number !== "number" ||
            !Number.isSafeInteger(item.created_pr_number) ||
            item.created_pr_number <= 0
        )
            continue;
        const id = item.created_pr_number;
        let pr = prs.get(id);
        if (!pr) {
            pr = { id, sessions: [] };
            prs.set(id, pr);
        }
        const name =
            (typeof item.name === "string" && item.name) ||
            (typeof item.title === "string" && item.title) ||
            "Untitled chat";
        pr.sessions.push({ id: item.id, name, url: item.app_url });
    }
    return [...prs.values()];
}

export async function createGithubApi(
    source: GithubPrSource,
    options: GithubReaderOptions,
): Promise<GithubApi> {
    const clients = options.clients || new Map<string, Promise<GithubApi>>();
    const key = source.account.toLowerCase();
    if (!clients.has(key))
        clients.set(key, createGithubClient(source, options));
    const api = await clients.get(key);
    if (!api) throw new Error("Unable to create the selected GitHub client.");
    return api;
}

export async function createGithubReader(
    source: GithubPrSource,
    options: GithubReaderOptions,
): Promise<(id: number) => Promise<GithubPullRequest>> {
    const api = await createGithubApi(source, options);
    return async (id) => {
        let pr: GithubPullRequest;
        try {
            pr = parseGithubPullRequest(
                await api("pull_request_read", {
                    method: "get",
                    owner: source.organization,
                    repo: source.repository,
                    pullNumber: id,
                }),
            );
        } catch (error) {
            if (isValidationError(error))
                throw new Error("GitHub returned invalid pull request data.");
            throw error;
        }
        const expectedUrl = githubPrUrl(source, id);
        if (
            pr.number !== id ||
            pr.html_url.toLowerCase() !== expectedUrl.toLowerCase() ||
            pr.base.repo.full_name.toLowerCase() !==
                `${source.organization}/${source.repository}`.toLowerCase()
        )
            throw new Error("GitHub returned unexpected pull request data.");
        const signals = await readGithubEvidence(
            api,
            {
                owner: source.organization,
                repo: source.repository,
                pullNumber: id,
            },
            pr,
        );
        const latest = parseGithubPullRequest(
            await api("pull_request_read", {
                method: "get",
                owner: source.organization,
                repo: source.repository,
                pullNumber: id,
            }),
        );
        if (latest.head.sha !== pr.head.sha)
            throw new Error(
                "GitHub PR head changed during evidence reads; refresh again.",
            );
        return {
            ...pr,
            signals,
        };
    };
}

function checksFor(url: string, detail: string): Row["checks"] {
    const checks: Partial<Row["checks"]> = {};
    for (const [key] of columns) {
        checks[key] = light("gray", "Not read", detail, url);
    }
    return checks as Row["checks"];
}

export function githubPrRow(
    source: GithubPrSource,
    options: { id: number; sessions: Chat[] },
    pr: GithubPullRequest,
): GithubPrRow {
    const url = githubPrUrl(source, options.id);
    return {
        id: options.id,
        url,
        title: pr.title,
        status: pr.draft
            ? "Draft"
            : pr.merged
              ? "Completed"
              : pr.state === "closed"
                ? "Abandoned"
                : "Active",
        mergeStatus:
            pr.mergeable_state === "dirty"
                ? "Conflicts"
                : pr.mergeable_state === "clean"
                  ? "Succeeded"
                  : "Unknown",
        head: pr.head.sha,
        sessions: options.sessions,
        workItemIds: [],
        checks:
            pr.signals?.checks ||
            checksFor(
                url,
                "GitHub PR metadata was read, but this check has not been evaluated.",
            ),
        reviewers: pr.signals?.reviewers,
        evidence: pr.signals?.details,
        scope: {
            provider: "github",
            organization: source.organization,
            project: source.repository,
            repository: source.repository,
            account: source.account,
        },
        observedAt: new Date().toISOString(),
    };
}

export function githubPendingRow(
    source: GithubPrSource,
    options: { id: number; sessions: Chat[] },
    title: string,
): Omit<GithubPrRow, "head" | "observedAt"> & { status: "Unavailable" } {
    const url = githubPrUrl(source, options.id);
    return {
        id: options.id,
        url,
        title,
        status: "Unavailable",
        mergeStatus: "Unknown",
        sessions: options.sessions,
        workItemIds: [],
        checks: checksFor(
            url,
            "GitHub PR metadata and checks have not been read.",
        ),
        scope: {
            provider: "github",
            organization: source.organization,
            project: source.repository,
            repository: source.repository,
            account: source.account,
        },
    };
}
