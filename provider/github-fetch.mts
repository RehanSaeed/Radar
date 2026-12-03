import { z } from "zod";
import {
    chatSchema,
    rowSchema,
    scopeSchema,
    workItemSchema,
} from "../ui/schemas";
import { columns } from "./pr-status.mjs";
import {
    createGithubReader,
    createGithubApi,
    githubPendingRow,
    githubPrRow,
    githubSessionPrs,
    type GithubApi,
} from "./github-pr.mjs";
import { readGithubIssues } from "./github-issues.mjs";

const sourceSchema = z.object({
    account: z.string().min(1),
    organization: z.string().min(1),
    repository: z.string().min(1),
});
const projectSchema = sourceSchema.extend({
    prs: z.array(
        z.object({
            id: z.number().int().positive(),
            sessions: z.array(chatSchema),
        }),
    ),
});
const cachedRowSchema = rowSchema.extend({
    scope: scopeSchema.extend({
        provider: z.literal("github"),
        account: z.string(),
    }),
    lastAttemptedAt: z.string().optional(),
    refreshError: z.string().nullish(),
});
const snapshotSchema = z.object({
    rows: z.array(z.unknown()).optional(),
    workItems: z.array(z.unknown()).optional(),
});

export function discoverGithubPrs(
    source: unknown,
    items: unknown[],
    sessionId: string,
) {
    return githubSessionPrs(sourceSchema.parse(source), items, sessionId);
}

export function createGithubProjectFetcher(
    call: (tool: string, args: Record<string, unknown>) => Promise<unknown>,
) {
    return async (
        input: unknown,
        previous: unknown,
        selection: { urls: Set<string> },
        cooldowns: Record<string, number>,
        clients: Map<string, Promise<GithubApi>>,
    ) => {
        const source = projectSchema.parse(input);
        const account = source.account.toLowerCase();
        const snapshot = snapshotSchema.parse(previous);
        const previousRows = snapshot.rows || [];
        const rows: unknown[] = [];
        const workItems: z.infer<typeof workItemSchema>[] = [];
        const errors: string[] = [];
        let reader: Awaited<ReturnType<typeof createGithubReader>> | undefined;
        let failure: Error | undefined;
        for (const options of source.prs) {
            const unknown = githubPendingRow(
                source,
                options,
                "Awaiting first PR read",
            );
            const candidate = previousRows.find((row) => {
                const match = z
                    .object({
                        url: z.string(),
                        scope: z
                            .object({
                                provider: z.string(),
                                account: z.string().optional(),
                            })
                            .optional(),
                    })
                    .safeParse(row);
                return (
                    match.success &&
                    match.data.url.toLowerCase() ===
                        unknown.url.toLowerCase() &&
                    match.data.scope?.provider === "github" &&
                    match.data.scope.account?.toLowerCase() === account
                );
            });
            const last = candidate
                ? cachedRowSchema.parse(candidate)
                : undefined;
            const previousItems = (snapshot.workItems || [])
                .flatMap((item) => {
                    const parsed = workItemSchema.safeParse(item);
                    return parsed.success ? [parsed.data] : [];
                })
                .filter(
                    (item) =>
                        last?.workItemIds.includes(item.id) &&
                        item.scope?.provider === "github" &&
                        item.scope.account?.toLowerCase() === account &&
                        item.scope.organization.toLowerCase() ===
                            source.organization.toLowerCase() &&
                        item.scope.repository.toLowerCase() ===
                            source.repository.toLowerCase(),
                );
            if (!selection.urls.has(unknown.url)) {
                rows.push(
                    last ? { ...last, sessions: options.sessions } : unknown,
                );
                workItems.push(...previousItems);
                continue;
            }
            try {
                if ((cooldowns[account] || 0) > Date.now())
                    throw new Error(
                        `GitHub cooldown for selected account ${source.account} until ${new Date(cooldowns[account]).toISOString()}.`,
                    );
                if (failure) throw failure;
                reader ??= await createGithubReader(source, {
                    clients,
                    call,
                    onCooldown: (until) => {
                        cooldowns[account] = Math.max(
                            cooldowns[account] || 0,
                            until,
                        );
                    },
                });
                if ((cooldowns[account] || 0) > Date.now())
                    throw new Error(
                        `GitHub cooldown for selected account ${source.account} until ${new Date(cooldowns[account]).toISOString()}.`,
                    );
                const pr = await reader(options.id);
                for (const error of pr.signals?.errors || [])
                    errors.push(`GitHub PR #${String(options.id)}: ${error}`);
                const api = await createGithubApi(source, { call, clients });
                const issues = await readGithubIssues(
                    api,
                    source,
                    unknown.url,
                    pr.body,
                );
                const retained = issues.failed
                    ? previousItems
                          .filter(
                              (item) =>
                                  !issues.items.some(
                                      (fresh) => fresh.id === item.id,
                                  ),
                          )
                          .map((item) => ({ ...item, stale: true }))
                    : [];
                if (issues.failed)
                    errors.push(
                        `GitHub PR #${String(options.id)}: Some issue links could not be read. Check the GitHub connector and issue access.`,
                    );
                const linked = [...issues.items, ...retained];
                workItems.push(...linked);
                rows.push({
                    ...githubPrRow(source, options, pr),
                    workItemIds: linked.map((item) => item.id),
                    lastAttemptedAt: new Date().toISOString(),
                });
            } catch (error) {
                const retry = z
                    .object({ retryAt: z.number().optional() })
                    .safeParse(error);
                const retryAt = retry.success ? retry.data.retryAt : undefined;
                if (!reader || retryAt)
                    failure =
                        error instanceof Error
                            ? error
                            : new Error(String(error));
                if (retryAt)
                    cooldowns[account] = Math.max(
                        cooldowns[account] || 0,
                        retryAt,
                    );
                const message =
                    error instanceof Error ? error.message : String(error);
                errors.push(`GitHub PR #${String(options.id)}: ${message}`);
                const pending = githubPendingRow(
                    source,
                    options,
                    "Unable to read PR",
                );
                const checks = { ...(last?.checks || pending.checks) };
                for (const [key] of columns)
                    checks[key] = { ...checks[key], stale: true };
                rows.push({
                    ...(last || pending),
                    sessions: options.sessions,
                    status: last?.status || "Unavailable",
                    stale: true,
                    refreshError: message,
                    lastAttemptedAt: new Date().toISOString(),
                    checks,
                });
                workItems.push(
                    ...previousItems.map((item) => ({ ...item, stale: true })),
                );
            }
        }
        return { rows, workItems, errors };
    };
}
