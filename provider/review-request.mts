import { z } from "zod";
import { parseResult } from "./discovery.mjs";
import {
    parseGithubPullRequest,
    parseGithubViewer,
} from "../ui/github-pr-schema";

const requestSchema = z.object({
    url: z.url(),
    expectedHead: z.string().regex(/^[a-f0-9]{40,64}$/i),
    login: z.string().regex(/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i),
    reviewerId: z.number().int().positive().optional(),
    requestId: z.uuid().optional(),
});
const rowSchema = z.object({
    id: z.number().int().positive(),
    url: z.string(),
    status: z.string(),
    head: z.string().optional(),
    stale: z.boolean().optional(),
    scope: z.object({
        provider: z.literal("github"),
        organization: z.string().min(1),
        repository: z.string().min(1),
        account: z.string().min(1),
    }),
});
const collaboratorSchema = z.object({
    login: z.string(),
    id: z.number().int().positive(),
    role_name: z.string(),
});
const collaboratorsSchema = z.object({
    items: z.array(collaboratorSchema),
    nextPage: z.number().int().nonnegative(),
});
const searchSchema = z.object({
    incomplete_results: z.boolean(),
    items: z.array(
        z.object({ login: z.string(), id: z.number().int().positive() }),
    ),
});

type Call = (tool: string, args: Record<string, unknown>) => Promise<unknown>;
type Load = (id: string) => Promise<unknown>;

export function createReviewRequestController(call: Call, load: Load) {
    const pending = new Set<string>();
    const attempts = new Set<string>();
    const invoke = async (tool: string, args: Record<string, unknown>) =>
        parseResult(await call(tool, args));

    async function readPr(args: {
        owner: string;
        repo: string;
        pullNumber: number;
    }) {
        return parseGithubPullRequest(
            await invoke("pull_request_read", { method: "get", ...args }),
        );
    }

    async function prepare(dashboardId: string, input: unknown) {
        const request = requestSchema.parse(input);
        const snapshot = z
            .object({ rows: z.array(z.unknown()) })
            .parse(await load(dashboardId));
        const raw = snapshot.rows.find((entry) => {
            const candidate = z.object({ url: z.string() }).safeParse(entry);
            return candidate.success && candidate.data.url === request.url;
        });
        const row = rowSchema.parse(raw);
        if (
            row.stale ||
            row.status !== "Active" ||
            row.head !== request.expectedHead
        )
            throw new Error(
                "The PR changed or is stale. Refresh before requesting review.",
            );
        const scope = row.scope;
        const identity = parseGithubViewer(await invoke("get_me", {}));
        if (identity.login.toLowerCase() !== scope.account.toLowerCase())
            throw new Error(
                "GitHub is signed in to a different account than the selected account.",
            );
        const args = {
            owner: scope.organization,
            repo: scope.repository,
            pullNumber: row.id,
        };
        const pr = await readPr(args);
        const expectedUrl = `https://github.com/${encodeURIComponent(scope.organization)}/${encodeURIComponent(scope.repository)}/pull/${String(row.id)}`;
        if (
            row.url.toLowerCase() !== expectedUrl.toLowerCase() ||
            pr.html_url.toLowerCase() !== expectedUrl.toLowerCase() ||
            pr.base.repo.full_name.toLowerCase() !==
                `${scope.organization}/${scope.repository}`.toLowerCase() ||
            pr.number !== row.id ||
            pr.head.sha !== request.expectedHead ||
            pr.state !== "open" ||
            pr.draft ||
            pr.merged
        )
            throw new Error(
                "The PR changed or is unavailable. Refresh before requesting review.",
            );
        if (!pr.requested_reviewers)
            throw new Error("GitHub did not expose current review requests.");
        if (
            pr.requested_reviewers.some(
                (item) =>
                    (typeof item === "string"
                        ? item
                        : item.login
                    ).toLowerCase() === request.login.toLowerCase(),
            )
        )
            throw new Error(
                "This reviewer already has a pending review request.",
            );
        const search = searchSchema.parse(
            await invoke("search_users", {
                query: `${request.login} in:login`,
                perPage: 100,
            }),
        );
        if (search.incomplete_results)
            throw new Error(
                "GitHub user search is incomplete; try again later.",
            );
        const user = search.items.find(
            (item) => item.login.toLowerCase() === request.login.toLowerCase(),
        );
        if (
            !user ||
            (request.reviewerId !== undefined && request.reviewerId !== user.id)
        )
            throw new Error("GitHub could not verify the selected user.");
        let reviewer: z.infer<typeof collaboratorSchema> | undefined;
        let viewer: z.infer<typeof collaboratorSchema> | undefined;
        let page = 1;
        for (let count = 0; count < 10; count++) {
            const result = collaboratorsSchema.parse(
                await invoke("list_repository_collaborators", {
                    owner: scope.organization,
                    repo: scope.repository,
                    page,
                    perPage: 100,
                }),
            );
            reviewer ??= result.items.find(
                (item) =>
                    item.id === user.id &&
                    item.login.toLowerCase() === user.login.toLowerCase(),
            );
            viewer ??= result.items.find(
                (item) =>
                    item.login.toLowerCase() === identity.login.toLowerCase(),
            );
            if (reviewer && viewer) break;
            if (!result.nextPage) break;
            if (result.nextPage <= page)
                throw new Error(
                    "GitHub returned invalid collaborator pagination.",
                );
            page = result.nextPage;
        }
        if (!reviewer)
            throw new Error(
                "The selected user was not verified as a repository collaborator.",
            );
        if (
            !viewer ||
            !["write", "maintain", "admin"].includes(
                viewer.role_name.toLowerCase(),
            )
        )
            throw new Error(
                "Repository write permission could not be verified for the selected GitHub account.",
            );
        return { request, args, user };
    }

    return {
        async lookup(dashboardId: string, input: unknown) {
            const { user } = await prepare(dashboardId, input);
            return { login: user.login, id: user.id };
        },
        async submit(dashboardId: string, input: unknown) {
            const request = requestSchema.parse(input);
            if (!request.requestId || !request.reviewerId)
                throw new Error("Invalid review request.");
            if (attempts.has(request.requestId))
                throw new Error(
                    "This request was already attempted. Check GitHub before retrying.",
                );
            if (pending.has(request.url))
                throw new Error(
                    "A review request for this PR is already pending.",
                );
            pending.add(request.url);
            try {
                const prepared = await prepare(dashboardId, request);
                const current = await readPr(prepared.args);
                if (
                    current.number !== prepared.args.pullNumber ||
                    current.html_url.toLowerCase() !==
                        request.url.toLowerCase() ||
                    current.head.sha !== request.expectedHead ||
                    current.state !== "open" ||
                    current.draft ||
                    current.merged ||
                    !current.requested_reviewers ||
                    current.requested_reviewers.some(
                        (item) =>
                            (typeof item === "string"
                                ? item
                                : item.login
                            ).toLowerCase() ===
                            prepared.user.login.toLowerCase(),
                    )
                )
                    throw new Error(
                        "The PR or its review requests changed. Refresh and review it before trying again.",
                    );
                attempts.add(request.requestId);
                try {
                    await invoke("update_pull_request", {
                        ...prepared.args,
                        reviewers: [prepared.user.login],
                    });
                } catch (error) {
                    throw new Error(
                        `Review request was not confirmed: ${error instanceof Error ? error.message : String(error)}. Check GitHub before retrying.`,
                    );
                }
                let verified;
                try {
                    verified = await readPr(prepared.args);
                } catch (error) {
                    throw new Error(
                        `Request sent, but verification failed: ${error instanceof Error ? error.message : String(error)}. Check GitHub before retrying.`,
                    );
                }
                if (
                    verified.number !== prepared.args.pullNumber ||
                    verified.html_url.toLowerCase() !==
                        request.url.toLowerCase() ||
                    verified.head.sha !== request.expectedHead ||
                    verified.base.repo.full_name.toLowerCase() !==
                        `${prepared.args.owner}/${prepared.args.repo}`.toLowerCase() ||
                    !verified.requested_reviewers?.some(
                        (item) =>
                            (typeof item === "string"
                                ? item
                                : item.login
                            ).toLowerCase() ===
                            prepared.user.login.toLowerCase(),
                    )
                )
                    throw new Error(
                        "GitHub did not confirm the review request. Check the PR before retrying.",
                    );
                return { verified: true, login: prepared.user.login };
            } finally {
                pending.delete(request.url);
            }
        },
    };
}
