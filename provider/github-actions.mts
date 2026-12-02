import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
    parseGithubPullRequest,
    parseGithubViewer,
    githubMergeMethodSchema,
} from "../ui/github-pr-schema";
import { parseResult } from "./discovery.mjs";

const sha = z.string().regex(/^[0-9a-f]{40,64}$/i);
const rowSchema = z.object({
    id: z.number().int().positive(),
    url: z.url(),
    status: z.string(),
    head: sha,
    stale: z.boolean().optional(),
    mergeStatus: z.string().optional(),
    checks: z.record(
        z.string(),
        z.object({
            color: z.string().optional(),
            stale: z.boolean().optional(),
        }),
    ),
    scope: z.object({
        provider: z.literal("github"),
        account: z.string().min(1),
        organization: z.string().min(1),
        repository: z.string().min(1),
    }),
});
const snapshotSchema = z.looseObject({
    rows: z.array(
        z.looseObject({
            url: z.string(),
            checks: z.record(z.string(), z.looseObject({})),
        }),
    ),
});
const requestSchema = z.object({ url: z.url(), expectedHead: sha });
const toolsSchema = z.object({
    tools: z.array(
        z.object({
            name: z.string(),
            inputSchema: z
                .object({
                    properties: z.record(z.string(), z.unknown()).optional(),
                })
                .optional(),
        }),
    ),
});
const propertySchema = z.object({
    type: z.unknown().optional(),
    enum: z.array(z.unknown()).optional(),
    anyOf: z.array(z.unknown()).optional(),
});
type Row = z.infer<typeof rowSchema>;
type Pr = ReturnType<typeof parseGithubPullRequest>;
type Call = (name: string, args: Record<string, unknown>) => Promise<unknown>;
type List = () => Promise<unknown>;
type Load = (id: string) => Promise<unknown>;
type Save = (
    id: string,
    snapshot: z.infer<typeof snapshotSchema>,
) => Promise<void>;

const target = (row: Row) => ({
    owner: row.scope.organization,
    repo: row.scope.repository,
    pullNumber: row.id,
});
const verifiedRow = (input: unknown, head: string, status: string) => {
    const row = rowSchema.parse(input);
    const expectedUrl = `https://github.com/${encodeURIComponent(row.scope.organization)}/${encodeURIComponent(row.scope.repository)}/pull/${String(row.id)}`;
    if (
        row.url.toLowerCase() !== expectedUrl.toLowerCase() ||
        row.stale ||
        row.head !== head ||
        row.status.toLowerCase() !== status
    )
        throw new Error(
            "The GitHub PR changed or is stale. Refresh and review it again.",
        );
    if (
        status === "active" &&
        Object.entries(row.checks).some(
            ([key, check]) =>
                ["build", "reviewers", "comments"].includes(key) &&
                (check.stale ||
                    check.color === "red" ||
                    check.color === "amber"),
        )
    )
        throw new Error(
            "Resolve the recorded GitHub checks and review feedback, then refresh before merging.",
        );
    return row;
};
const accepts = (input: unknown, value: string | boolean): boolean => {
    const parsed = propertySchema.safeParse(input);
    if (!parsed.success) return false;
    const property = parsed.data;
    if (property.enum) return property.enum.includes(value);
    if (property.anyOf)
        return property.anyOf.some((entry) => accepts(entry, value));
    return (
        property.type === undefined ||
        property.type === typeof value ||
        (Array.isArray(property.type) && property.type.includes(typeof value))
    );
};
const requireTools = async (
    list: List,
    write: string,
    field: string,
    value: string | boolean,
) => {
    const { tools } = toolsSchema.parse(await list());
    if (
        !["get_me", "pull_request_read", write].every((name) =>
            tools.some((tool) => tool.name === name),
        ) ||
        !accepts(
            tools.find((tool) => tool.name === write)?.inputSchema
                ?.properties?.[field],
            value,
        )
    )
        throw new Error(
            `GitHub MCP does not advertise a compatible ${write} ${field} write. Open the PR in GitHub instead.`,
        );
};
const verifyAccount = async (call: Call, row: Row) => {
    const viewer = parseGithubViewer(parseResult(await call("get_me", {})));
    if (viewer.login.toLowerCase() !== row.scope.account.toLowerCase())
        throw new Error(
            "GitHub MCP is signed in to a different account than the selected account.",
        );
    return viewer.login;
};
const readPr = async (call: Call, row: Row) => {
    const pr = parseGithubPullRequest(
        parseResult(
            await call("pull_request_read", { method: "get", ...target(row) }),
        ),
    );
    if (
        pr.number !== row.id ||
        pr.html_url.toLowerCase() !== row.url.toLowerCase() ||
        pr.base.repo.full_name.toLowerCase() !==
            `${row.scope.organization}/${row.scope.repository}`.toLowerCase() ||
        pr.head.sha !== row.head
    )
        throw new Error(
            "GitHub returned a different PR or revision. Refresh and review it again.",
        );
    return pr;
};
const verifyOpen = (pr: Pr, draft: boolean) => {
    if (pr.state !== "open" || pr.merged || pr.draft !== draft)
        throw new Error(
            "The GitHub PR is no longer in the reviewed draft/open state.",
        );
};
const mergeStrategy = (pr: Pr) => {
    if (pr.base.repo.allow_merge_commit !== false) return "merge";
    if (pr.base.repo.allow_squash_merge) return "squash";
    if (pr.base.repo.allow_rebase_merge) return "rebase";
    throw new Error(
        "GitHub did not report an available merge method. Open the PR in GitHub.",
    );
};
const verifyMergeable = (pr: Pr) => {
    verifyOpen(pr, false);
    if (pr.mergeable !== true || pr.mergeable_state !== "clean")
        throw new Error(
            "GitHub has not reported this PR ready to merge. Check required reviews and checks in GitHub.",
        );
    if (!pr.head.ref || !pr.base.ref || !pr.base.sha)
        throw new Error(
            "GitHub did not return the source and target revisions needed to review this merge.",
        );
};

/** Publishes a selected GitHub draft only after account, target and head checks. */
export async function publishGithubPullRequest(
    call: Call,
    list: List,
    input: unknown,
    expectedHead: string,
) {
    const row = verifiedRow(input, expectedHead, "draft");
    await requireTools(list, "update_pull_request", "draft", false);
    await verifyAccount(call, row);
    verifyOpen(await readPr(call, row), true);
    try {
        parseResult(
            await call("update_pull_request", { ...target(row), draft: false }),
        );
        verifyOpen(await readPr(call, row), false);
    } catch (error) {
        throw new Error(
            `GitHub did not confirm Ready for review: ${error instanceof Error ? error.message : String(error)}. Check the PR in GitHub before retrying.`,
        );
    }
}

/** Creates expiring, one-shot GitHub merge confirmations using the selected account. */
export function createGithubMergeController(
    call: Call,
    list: List,
    load: Load,
    save: Save,
    pending: Map<string, Promise<unknown>>,
    mutatingDashboards: Set<string>,
) {
    const plans = new Map<
        string,
        { dashboardId: string; row: Row; pr: Pr; expires: number }
    >();
    const mutatingPrs = new Set<string>();
    const selected = async (dashboardId: string, url: string, head: string) => {
        if (pending.has(dashboardId)) await pending.get(dashboardId);
        const snapshot = snapshotSchema.parse(await load(dashboardId));
        const row = verifiedRow(
            snapshot.rows.find((entry) => entry.url === url),
            head,
            "active",
        );
        if (row.mergeStatus?.toLowerCase() !== "succeeded")
            throw new Error("Refresh the GitHub PR to verify its merge state.");
        return row;
    };
    const prepare = async (dashboardId: string, input: unknown) => {
        for (const [id, plan] of plans)
            if (plan.expires < Date.now()) plans.delete(id);
        if (mutatingDashboards.has(dashboardId))
            throw new Error("Another PR update is in progress.");
        const request = requestSchema.parse(input);
        const row = await selected(
            dashboardId,
            request.url,
            request.expectedHead,
        );
        await requireTools(
            list,
            "merge_pull_request",
            "expectedHeadSha",
            row.head,
        );
        const identity = await verifyAccount(call, row);
        const pr = await readPr(call, row);
        verifyMergeable(pr);
        const strategy = mergeStrategy(pr);
        const requestId = randomUUID();
        plans.set(requestId, {
            dashboardId,
            row,
            pr,
            expires: Date.now() + 120000,
        });
        return {
            requestId,
            identity,
            organization: row.scope.organization,
            project: row.scope.repository,
            repository: row.scope.repository,
            title: pr.title,
            id: row.id,
            source: pr.head.ref,
            target: pr.base.ref,
            head: row.head,
            strategy,
        };
    };
    const complete = async (dashboardId: string, input: unknown) => {
        const { requestId, mergeMethod } = z
            .object({
                requestId: z.uuid(),
                mergeMethod: githubMergeMethodSchema.optional(),
            })
            .parse(input);
        const plan = plans.get(requestId);
        plans.delete(requestId);
        if (
            !plan ||
            plan.dashboardId !== dashboardId ||
            plan.expires < Date.now()
        )
            throw new Error(
                "The confirmation expired. Review the GitHub PR again.",
            );
        const key = plan.row.url.toLowerCase();
        if (mutatingDashboards.has(dashboardId) || mutatingPrs.has(key))
            throw new Error("Another PR update is in progress.");
        mutatingDashboards.add(dashboardId);
        mutatingPrs.add(key);
        try {
            const row = await selected(
                dashboardId,
                plan.row.url,
                plan.row.head,
            );
            if (
                row.scope.account !== plan.row.scope.account ||
                row.scope.organization !== plan.row.scope.organization ||
                row.scope.repository !== plan.row.scope.repository ||
                row.id !== plan.row.id
            )
                throw new Error(
                    "The selected GitHub account or repository changed. Review the PR again.",
                );
            await requireTools(
                list,
                "merge_pull_request",
                "expectedHeadSha",
                row.head,
            );
            await verifyAccount(call, row);
            const pr = await readPr(call, row);
            verifyMergeable(pr);
            const method = mergeMethod || mergeStrategy(plan.pr);
            const allowed = {
                merge: pr.base.repo.allow_merge_commit,
                squash: pr.base.repo.allow_squash_merge,
                rebase: pr.base.repo.allow_rebase_merge,
            };
            if (allowed[method] === false)
                throw new Error(
                    "The selected merge method is disabled in this GitHub repository.",
                );
            await requireTools(
                list,
                "merge_pull_request",
                "merge_method",
                method,
            );
            if (
                pr.title !== plan.pr.title ||
                pr.head.ref !== plan.pr.head.ref ||
                pr.base.ref !== plan.pr.base.ref ||
                pr.base.sha !== plan.pr.base.sha ||
                mergeStrategy(pr) !== mergeStrategy(plan.pr)
            )
                throw new Error(
                    "The GitHub merge target or method changed. Review the PR again.",
                );
            try {
                z.object({ merged: z.literal(true) }).parse(
                    parseResult(
                        await call("merge_pull_request", {
                            ...target(row),
                            expectedHeadSha: row.head,
                            merge_method: method,
                        }),
                    ),
                );
                const merged = await readPr(call, row);
                if (!merged.merged || merged.state !== "closed")
                    throw new Error(
                        "GitHub has not confirmed the PR is merged.",
                    );
            } catch (error) {
                throw new Error(
                    `The merge was not confirmed: ${error instanceof Error ? error.message : String(error)}. No automatic retry will be made. Check the PR in GitHub.`,
                );
            }
            try {
                const snapshot = snapshotSchema.parse(await load(dashboardId));
                const saved = snapshot.rows.find(
                    (entry) => entry.url === row.url,
                );
                if (!saved)
                    throw new Error("The PR is no longer in the dashboard.");
                saved.status = "Completed";
                saved.stale = true;
                for (const check of Object.values(saved.checks))
                    check.stale = true;
                await save(dashboardId, snapshot);
            } catch (error) {
                throw new Error(
                    `GitHub confirmed the merge, but the dashboard could not save the result: ${error instanceof Error ? error.message : String(error)}. Refresh the dashboard.`,
                );
            }
            return { status: "completed" as const };
        } finally {
            mutatingDashboards.delete(dashboardId);
            mutatingPrs.delete(key);
        }
    };
    return { prepare, complete };
}
