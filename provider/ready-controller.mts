import { z } from "zod";
import { parseResult } from "./discovery.mjs";
import {
    parseGithubPullRequest,
    parseGithubViewer,
} from "../ui/github-pr-schema";

const requestSchema = z.object({
    url: z.url(),
    expectedHead: z.string().regex(/^[0-9a-f]{40,64}$/i),
});
const rowSchema = z.looseObject({
    id: z.number().int().positive(),
    url: z.string(),
    status: z.string(),
    head: z.string().optional(),
    stale: z.boolean().optional(),
    checks: z.record(z.string(), z.looseObject({})),
    scope: z.optional(
        z.looseObject({
            provider: z.string().optional(),
            organization: z.string().min(1),
            project: z.string().min(1),
            repository: z.string().min(1),
            account: z.string().optional(),
        }),
    ),
});
const snapshotSchema = z.looseObject({ rows: z.array(rowSchema) });
const toolsSchema = z.object({
    tools: z.array(
        z.object({ name: z.string(), inputSchema: z.unknown().optional() }),
    ),
});
const schemaObject = z.looseObject({
    type: z.optional(z.unknown()),
    enum: z.optional(z.array(z.unknown())),
    anyOf: z.optional(z.array(z.unknown())),
    properties: z.optional(z.record(z.string(), z.unknown())),
});
const adoSchema = z.object({
    pullRequestId: z.number(),
    status: z.string(),
    isDraft: z.boolean(),
    lastMergeSourceCommit: z.object({ commitId: z.string() }),
});
type Call = (
    server: string,
    name: string,
    args: Record<string, unknown>,
) => Promise<unknown>;
type List = (server: string) => Promise<unknown>;
type Load = (id: string) => Promise<unknown>;
type Save = (
    id: string,
    snapshot: z.infer<typeof snapshotSchema>,
) => Promise<void>;

function acceptsFalse(input: unknown): boolean {
    const schema = schemaObject.safeParse(input);
    if (!schema.success) return false;
    if (schema.data.enum) return schema.data.enum.includes(false);
    if (schema.data.anyOf) return schema.data.anyOf.some(acceptsFalse);
    return (
        schema.data.type === undefined ||
        schema.data.type === "boolean" ||
        (Array.isArray(schema.data.type) &&
            schema.data.type.includes("boolean"))
    );
}

async function requireCapability(
    list: List,
    server: string,
    name: string,
    field: string,
) {
    const { tools } = toolsSchema.parse(await list(server));
    const tool = tools.find((entry) => entry.name === name);
    const schema = schemaObject.safeParse(tool?.inputSchema);
    if (!schema.success || !acceptsFalse(schema.data.properties?.[field]))
        throw new Error(
            `${server} does not advertise a compatible ${name} ${field} write. Open the PR in the provider instead.`,
        );
}

export function createReadyController(
    call: Call,
    list: List,
    load: Load,
    save: Save,
    pending: Map<string, Promise<unknown>>,
    mutatingDashboards: Set<string>,
) {
    const mutations = new Set<string>();
    return async (dashboardId: string, input: unknown) => {
        const request = requestSchema.parse(input);
        if (mutations.has(request.url))
            throw new Error(
                "A ready-for-review update is already pending for this PR. Wait for its result.",
            );
        if (mutatingDashboards.has(dashboardId))
            throw new Error(
                "Another PR setting is being updated. Wait for its result.",
            );
        mutatingDashboards.add(dashboardId);
        mutations.add(request.url);
        try {
            if (pending.has(dashboardId)) await pending.get(dashboardId);
            const snapshot = snapshotSchema.parse(await load(dashboardId));
            const row = snapshot.rows.find(
                (entry) => entry.url === request.url,
            );
            if (
                !row ||
                row.stale ||
                row.status.toLowerCase() !== "draft" ||
                row.head !== request.expectedHead
            )
                throw new Error(
                    "The recorded PR is no longer a fresh draft at the reviewed head. Refresh and review it again.",
                );
            const scope = row.scope;
            if (!scope)
                throw new Error("The PR provider scope is unavailable.");
            const github = scope.provider === "github";
            if (scope.provider && !github)
                throw new Error("This provider is not supported.");
            const server = github ? "github" : "azure-devops";
            const tool = github
                ? "update_pull_request"
                : "repo_pull_request_write";
            await requireCapability(
                list,
                server,
                tool,
                github ? "draft" : "isDraft",
            );
            const invoke = async (
                name: string,
                args: Record<string, unknown>,
            ) => parseResult(await call(server, name, args));
            let read: () => Promise<void>;
            let verify: () => Promise<void>;
            let args: Record<string, unknown>;
            if (github) {
                if (!scope.account)
                    throw new Error(
                        "The selected GitHub account is unavailable.",
                    );
                const viewer = parseGithubViewer(await invoke("get_me", {}));
                if (viewer.login.toLowerCase() !== scope.account.toLowerCase())
                    throw new Error(
                        "GitHub MCP is signed in to a different account than the selected account.",
                    );
                const target = {
                    owner: scope.organization,
                    repo: scope.repository,
                    pullNumber: row.id,
                };
                const inspect = async (draft: boolean) => {
                    const pr = parseGithubPullRequest(
                        await invoke("pull_request_read", {
                            method: "get",
                            ...target,
                        }),
                    );
                    if (
                        pr.number !== row.id ||
                        pr.html_url.toLowerCase() !== row.url.toLowerCase() ||
                        pr.base.repo.full_name.toLowerCase() !==
                            `${scope.organization}/${scope.repository}`.toLowerCase() ||
                        pr.state !== "open" ||
                        pr.merged ||
                        pr.draft !== draft ||
                        pr.head.sha !== request.expectedHead
                    )
                        throw new Error(
                            "GitHub returned a changed or unexpected PR. Check the PR before retrying.",
                        );
                };
                read = () => inspect(true);
                verify = () => inspect(false);
                args = { ...target, draft: false };
            } else {
                const target = {
                    orgName: scope.organization,
                    project: scope.project,
                    repositoryId: scope.repository,
                    pullRequestId: row.id,
                };
                const inspect = async (draft: boolean) => {
                    const pr = adoSchema.parse(
                        await invoke("repo_pull_request", {
                            action: "get",
                            ...target,
                        }),
                    );
                    if (
                        pr.pullRequestId !== row.id ||
                        pr.status.toLowerCase() !== "active" ||
                        pr.isDraft !== draft ||
                        pr.lastMergeSourceCommit.commitId !==
                            request.expectedHead
                    )
                        throw new Error(
                            "Azure DevOps returned a changed or unexpected PR. Check the PR before retrying.",
                        );
                };
                read = () => inspect(true);
                verify = () => inspect(false);
                args = { action: "update", ...target, isDraft: false };
            }
            await read();
            try {
                await invoke(tool, args);
                await verify();
            } catch (error) {
                throw new Error(
                    `The ready-for-review update was not confirmed: ${error instanceof Error ? error.message : String(error)}. Check the PR before retrying.`,
                );
            }
            try {
                const latest = snapshotSchema.parse(await load(dashboardId));
                const saved = latest.rows.find(
                    (entry) => entry.url === row.url,
                );
                if (saved) {
                    saved.status = "Active";
                    saved.stale = true;
                    for (const check of Object.values(saved.checks))
                        check.stale = true;
                    await save(dashboardId, latest);
                }
            } catch (error) {
                throw new Error(
                    `The provider confirmed the PR is ready, but the dashboard could not save the result: ${error instanceof Error ? error.message : String(error)}. Refresh the dashboard.`,
                );
            }
            return { verified: true };
        } finally {
            mutations.delete(request.url);
            mutatingDashboards.delete(dashboardId);
        }
    };
}
