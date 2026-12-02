import * as z from "zod/mini";
import {
    classify,
    commentAuthors,
    missingCommentAvatarReferences,
    evidenceDetails,
    light,
    reviewParticipants,
    columns,
    prUrl,
    retainChecks,
} from "./model.mjs";
import type { CommentAvatarReference } from "./evidence.mjs";

const text = z.nullish(z.string());
const scopeSchema = z.looseObject({
    organization: z.string(),
    project: z.string(),
    repository: z.string(),
});
const configSchema = z.extend(scopeSchema, {
    prs: z.array(
        z.looseObject({
            id: z.number(),
            ui: z.optional(z.boolean()),
            sessions: z.nullish(z.array(z.unknown())),
        }),
    ),
    workItemIds: z.array(z.number()),
});
const selectionSchema = z.looseObject({
    prs: z.array(z.unknown()),
    workItemIds: z.array(z.unknown()),
});
const checkSchema = z.looseObject({
    color: z.optional(z.string()),
    text: z.optional(z.string()),
    detail: z.optional(z.string()),
    observedAt: z.optional(z.string()),
    revision: z.optional(z.string()),
    stale: z.optional(z.boolean()),
    refreshError: z.optional(z.string()),
});
const eventSchema = z.looseObject({
    id: z.string(),
    date: z.string(),
    kind: z.string(),
    source: z.string(),
});
const buildSchema = z.looseObject({
    id: z.nullish(z.union([z.number(), z.string()])),
    name: z.string(),
    status: text,
    color: z.string(),
    url: z.string(),
});
const evidenceSchema = z.looseObject({
    requiredPoliciesPassed: z.optional(z.boolean()),
    events: z.nullish(z.array(eventSchema)),
    threads: z.nullish(
        z.looseObject({ active: z.number(), other: z.number() }),
    ),
    builds: z.nullish(z.array(buildSchema)),
    mergeRevision: text,
});
const rowSchema = z.looseObject({
    url: z.string(),
    title: text,
    status: text,
    head: text,
    observedAt: text,
    workItemIds: z.nullish(z.array(z.number())),
    checks: z.nullish(z.record(z.string(), checkSchema)),
    commentAuthors: z.optional(z.unknown()),
    evidence: z.nullish(evidenceSchema),
});
const itemSchema = z.looseObject({
    id: z.number(),
    scope: z.nullish(
        z.looseObject({
            organization: text,
            project: text,
        }),
    ),
});
const previousSchema = z.looseObject({
    rows: z.nullish(z.array(rowSchema)),
    workItems: z.nullish(z.array(itemSchema)),
    updatedAt: text,
});
const prSchema = z.looseObject({
    pullRequestId: z.number(),
    title: z.string(),
    status: z.string(),
    mergeStatus: text,
    isDraft: z.nullish(z.boolean()),
    lastMergeSourceCommit: z.nullish(z.looseObject({ commitId: text })),
    lastMergeCommit: z.nullish(z.looseObject({ commitId: text })),
    workItemRefs: z.nullish(
        z.array(z.looseObject({ id: z.union([z.number(), z.string()]) })),
    ),
});
const guid = z
    .string()
    .check(z.regex(/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i));
const repositorySchema = z.looseObject({
    id: guid,
    name: z.string(),
    projectReference: z.looseObject({ id: guid, name: z.string() }),
});
type Call = (tool: string, args: Record<string, unknown>) => Promise<unknown>;
type WorkItems = (
    config: z.infer<typeof configSchema>,
    ids: number[],
    previous: unknown,
    errors: string[],
) => Promise<z.infer<typeof itemSchema>[]>;
const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

export function createProjectFetcher(
    call: Call,
    fetchWorkItems: WorkItems,
    fetchAvatarThreads?: (
        source: string,
        references: CommentAvatarReference[],
    ) => Promise<unknown>,
    readPolicies?: (input: {
        id: number;
        scope: { organization: string; project: string; repository: string };
        head: string;
        merge: string;
    }) => Promise<boolean>,
) {
    return async function fetchProject(
        configInput: unknown,
        previousInput: unknown,
        selection: { refreshWorkItems: boolean; urls: Set<string> },
    ) {
        const selectionInput = z.parse(selectionSchema, configInput);
        if (!selectionInput.prs.length && !selectionInput.workItemIds.length)
            return { rows: [], workItems: [], errors: [] };
        const config = z.parse(configSchema, configInput);
        const previous = z.parse(previousSchema, previousInput);
        const common = {
            orgName: config.organization,
            project: config.project,
        };
        let repositoryScope:
            | Promise<{
                  orgName: string;
                  project: string;
                  repositoryId: string;
              }>
            | undefined;
        const resolveRepository = () => {
            repositoryScope ??= (async () => {
                if (
                    z.safeParse(guid, config.project).success &&
                    z.safeParse(guid, config.repository).success
                )
                    return { ...common, repositoryId: config.repository };
                const repository = z.parse(
                    repositorySchema,
                    await call("repo_repository", {
                        ...common,
                        action: "get",
                        repositoryNameOrId: config.repository,
                    }),
                );
                const matches = (selection: string, id: string, name: string) =>
                    [id, name].some(
                        (value) =>
                            value.toLowerCase() === selection.toLowerCase(),
                    );
                if (
                    !matches(
                        config.repository,
                        repository.id,
                        repository.name,
                    ) ||
                    !matches(
                        config.project,
                        repository.projectReference.id,
                        repository.projectReference.name,
                    )
                )
                    throw new Error(
                        "Azure DevOps repository lookup returned an unexpected scope.",
                    );
                return {
                    orgName: config.organization,
                    project: repository.projectReference.id,
                    repositoryId: repository.id,
                };
            })();
            return repositoryScope;
        };
        const errors: string[] = [];
        const configuredUrls = new Set(
            config.prs.map((options) => prUrl(config, options.id)),
        );
        const knownIds = [
            ...new Set([
                ...config.workItemIds,
                ...(previous.rows || [])
                    .filter((row) => configuredUrls.has(row.url))
                    .flatMap((row) => row.workItemIds || []),
            ]),
        ];
        const workItems = selection.refreshWorkItems
            ? await fetchWorkItems(config, knownIds, previous, errors)
            : (previous.workItems || []).filter(
                  (item) =>
                      knownIds.includes(item.id) &&
                      item.scope?.organization?.toLowerCase() ===
                          config.organization.toLowerCase() &&
                      item.scope.project?.toLowerCase() ===
                          config.project.toLowerCase(),
              );
        const rows = [];
        for (let offset = 0; offset < config.prs.length; offset += 3) {
            const batch = await Promise.all(
                config.prs.slice(offset, offset + 3).map(async (options) => {
                    const url = prUrl(config, options.id);
                    const last = previous.rows?.find((row) => row.url === url);
                    if (!selection.urls.has(url))
                        return last
                            ? { ...last, sessions: options.sessions || [] }
                            : {
                                  id: options.id,
                                  url,
                                  title: "Awaiting first PR read",
                                  status: "Unavailable",
                                  sessions: options.sessions || [],
                                  workItemIds: [],
                                  checks: Object.fromEntries(
                                      columns.map(([key]) => [
                                          key,
                                          light(
                                              "gray",
                                              "Unknown",
                                              "This PR is waiting for its scheduled first read.",
                                          ),
                                      ]),
                                  ),
                              };
                    const lastAttemptedAt = new Date().toISOString();
                    try {
                        const repository = await resolveRepository();
                        const pr = z.parse(
                            prSchema,
                            await call("repo_pull_request", {
                                ...repository,
                                action: "get",
                                pullRequestId: options.id,
                                includeWorkItemRefs: true,
                            }),
                        );
                        if (pr.pullRequestId !== options.id)
                            throw new Error(
                                "Connector returned an unexpected PR.",
                            );
                        const [threadResult, buildResult] =
                            await Promise.allSettled([
                                (async () => {
                                    const all: unknown[] = [];
                                    for (let skip = 0; ; skip += 100) {
                                        const page = await call(
                                            "repo_pull_request_thread",
                                            {
                                                ...repository,
                                                action: "list",
                                                pullRequestId: options.id,
                                                skip,
                                                top: 100,
                                            },
                                        );
                                        const parsed = z.safeParse(
                                            z.array(z.unknown()),
                                            page,
                                        );
                                        if (!parsed.success)
                                            throw new Error(
                                                "Unexpected thread response.",
                                            );
                                        all.push(...parsed.data);
                                        if (parsed.data.length < 100)
                                            return all;
                                        if (skip >= 1900)
                                            throw new Error(
                                                "Comment results exceed the dashboard's pagination limit.",
                                            );
                                    }
                                })(),
                                call("pipelines_build", {
                                    orgName: repository.orgName,
                                    project: repository.project,
                                    action: "list",
                                    branchName: `refs/pull/${String(options.id)}/merge`,
                                    top: 100,
                                    queryOrder: "QueueTimeDescending",
                                }),
                            ]);
                        for (const [name, result] of [
                            ["Comments", threadResult],
                            ["Builds", buildResult],
                        ] as const) {
                            if (result.status === "rejected")
                                errors.push(
                                    `PR #${String(options.id)} ${name}: ${errorMessage(result.reason)}`,
                                );
                        }
                        const threads =
                            threadResult.status === "fulfilled"
                                ? threadResult.value
                                : null;
                        let authors = commentAuthors(pr, threads);
                        if (
                            fetchAvatarThreads &&
                            authors?.some((author) => !author.avatarUrl)
                        ) {
                            try {
                                const source = `https://dev.azure.com/${encodeURIComponent(repository.orgName)}/${encodeURIComponent(repository.project)}/_apis/git/repositories/${encodeURIComponent(repository.repositoryId)}/pullRequests/${String(options.id)}/threads?api-version=7.1`;
                                authors = commentAuthors(
                                    pr,
                                    threads,
                                    await fetchAvatarThreads(
                                        source,
                                        missingCommentAvatarReferences(
                                            pr,
                                            threads,
                                        ),
                                    ),
                                );
                            } catch (error) {
                                errors.push(
                                    `PR #${String(options.id)} avatar metadata: ${errorMessage(error)}`,
                                );
                            }
                        }
                        const builds =
                            buildResult.status === "fulfilled"
                                ? buildResult.value
                                : null;
                        const checks = retainChecks<
                            z.infer<typeof checkSchema>
                        >(
                            classify(pr, threads, builds, options, url),
                            last?.checks,
                            [
                                ...(threadResult.status === "rejected"
                                    ? ["comments"]
                                    : []),
                                ...(buildResult.status === "rejected"
                                    ? ["build"]
                                    : []),
                            ],
                            last?.observedAt || previous.updatedAt || undefined,
                            last?.head || undefined,
                        );
                        const freshEvidence = evidenceDetails(
                            pr,
                            threads,
                            builds,
                            config,
                            url,
                        );
                        let requiredPoliciesPassed = false;
                        if (
                            readPolicies &&
                            pr.lastMergeSourceCommit?.commitId &&
                            pr.lastMergeCommit?.commitId &&
                            ["build", "reviewers", "comments"].every(
                                (key) =>
                                    checks[key]?.color === "green" &&
                                    !checks[key].stale,
                            )
                        ) {
                            try {
                                requiredPoliciesPassed = await readPolicies({
                                    id: options.id,
                                    scope: config,
                                    head: pr.lastMergeSourceCommit.commitId,
                                    merge: pr.lastMergeCommit.commitId,
                                });
                            } catch (error) {
                                errors.push(
                                    `PR #${String(options.id)} policies: ${errorMessage(error)}`,
                                );
                            }
                        }
                        const evidence = {
                            ...freshEvidence,
                            requiredPoliciesPassed,
                            ...(requiredPoliciesPassed
                                ? {
                                      requiredPoliciesObservedAt:
                                          new Date().toISOString(),
                                      requiredPoliciesHead:
                                          pr.lastMergeSourceCommit?.commitId,
                                  }
                                : {}),
                            events: [
                                ...new Map(
                                    [
                                        ...(last?.evidence?.events || []),
                                        ...freshEvidence.events,
                                    ].map((event) => [event.id, event]),
                                ).values(),
                            ],
                            ...(threads === null && last?.evidence?.threads
                                ? { threads: last.evidence.threads }
                                : {}),
                            ...(builds === null && last?.evidence
                                ? {
                                      builds: last.evidence.builds,
                                      mergeRevision:
                                          last.evidence.mergeRevision,
                                  }
                                : {}),
                        };
                        return {
                            id: options.id,
                            title: pr.title,
                            url,
                            status: pr.isDraft ? "Draft" : pr.status,
                            mergeStatus: pr.mergeStatus,
                            head: pr.lastMergeSourceCommit?.commitId,
                            lastAttemptedAt,
                            observedAt: new Date().toISOString(),
                            workItemIds: (pr.workItemRefs || []).map((item) =>
                                Number(item.id),
                            ),
                            sessions: options.sessions || [],
                            reviewers: reviewParticipants(pr),
                            commentAuthors:
                                threads === null
                                    ? last?.commentAuthors
                                    : authors,
                            evidence,
                            checks,
                        };
                    } catch (error) {
                        const message = errorMessage(error);
                        errors.push(`PR #${String(options.id)}: ${message}`);
                        const unknown = Object.fromEntries(
                            columns.map(([key]) => [
                                key,
                                light("gray", "Unknown", message),
                            ]),
                        );
                        return {
                            ...last,
                            id: options.id,
                            title: last?.title || "Unable to read PR",
                            url,
                            lastAttemptedAt,
                            status: last?.status || "Unavailable",
                            stale: true,
                            refreshError: message,
                            workItemIds: last?.workItemIds || [],
                            sessions: options.sessions || [],
                            evidence: last?.evidence
                                ? { ...last.evidence, activityPartial: true }
                                : undefined,
                            checks: retainChecks<z.infer<typeof checkSchema>>(
                                unknown,
                                last?.checks,
                                columns.map(([key]) => key),
                                last?.observedAt ||
                                    previous.updatedAt ||
                                    undefined,
                                last?.head || undefined,
                            ),
                        };
                    }
                }),
            );
            rows.push(...batch);
        }
        const ids = [
            ...new Set([
                ...config.workItemIds,
                ...rows.flatMap((row) => row.workItemIds || []),
            ]),
        ];
        const newIds = ids.filter((id) => !knownIds.includes(id));
        if (newIds.length)
            workItems.push(
                ...(await fetchWorkItems(config, newIds, previous, errors)),
            );
        const scope = {
            organization: config.organization,
            project: config.project,
            repository: config.repository,
        };
        return {
            rows: rows.map((row) => ({
                ...row,
                scope: { ...scope, provider: "azure-devops" },
            })),
            workItems: workItems
                .filter((item) => ids.includes(item.id))
                .map((item) => ({ ...item, scope })),
            errors,
        };
    };
}
