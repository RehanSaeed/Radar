import * as z from "zod/mini";
import {
    refreshInterval,
    refreshProjectSelection,
    validateConfig,
} from "./model.mjs";
import type { GithubApi } from "./github-pr.mjs";
import { sprintSchema, type Sprint } from "./sprint.mjs";

const text = z.nullish(z.string());
const chatSchema = z.looseObject({ id: text, url: text });
const projectSchema = z.looseObject({
    provider: text,
    account: text,
    organization: text,
    project: text,
    repository: text,
    prs: z.array(
        z.looseObject({
            id: z.number(),
            sessions: z.optional(z.array(chatSchema)),
        }),
    ),
    workItemIds: z.array(z.number()),
});
const configuredProjectSchema = z.extend(projectSchema, {
    provider: z.optional(z.string()),
    organization: z.string(),
    project: z.string(),
    repository: z.string(),
});
const githubProjectSchema = z.extend(projectSchema, {
    provider: z.literal("github"),
    account: z.string(),
    organization: z.string(),
    repository: z.string(),
    discoveryFailed: z.optional(z.boolean()),
});
const configSchema = z.looseObject({
    projects: z.nullish(z.array(projectSchema)),
});
const groupSchema = z.looseObject({
    id: z.string(),
    name: z.string(),
    kind: z.string(),
    url: text,
    chats: z.array(chatSchema),
});
const rowSchema = z.looseObject({
    id: z.optional(z.number()),
    url: z.string(),
    lastAttemptedAt: text,
    observedAt: text,
    stale: z.optional(z.boolean()),
    sessions: z.optional(z.array(chatSchema)),
    scope: z.nullish(
        z.looseObject({
            provider: text,
            account: text,
            organization: text,
            project: text,
            repository: text,
        }),
    ),
});
const workItemSchema = z.looseObject({
    id: z.number(),
    url: text,
    scope: z.nullish(
        z.looseObject({
            provider: text,
            account: text,
            organization: text,
            project: text,
            repository: text,
        }),
    ),
});
const diagnosticSchema = z.looseObject({
    provider: z.string(),
    available: z.optional(z.boolean()),
    errors: z.array(z.string()),
});
const snapshotSchema = z.looseObject({
    config: z.optional(z.unknown()),
    rows: z.nullish(z.array(rowSchema)),
    workItems: z.nullish(z.array(workItemSchema)),
    groups: z.optional(z.array(groupSchema)),
    errors: z.nullish(z.array(z.string())),
    updatedAt: text,
    startedAt: text,
    workItemsAttemptedAt: text,
    nextRefreshAt: z.nullish(z.number()),
    autoRefreshEnabled: z.optional(z.boolean()),
    githubCooldowns: z.optional(z.record(z.string(), z.number())),
    sprints: z.optional(z.array(sprintSchema)),
    sprintErrors: z.optional(z.array(z.string())),
    sprintsObservedAt: text,
    discoveryObservedAt: text,
    discoveryStale: z.optional(z.boolean()),
});
const resultSchema = z.looseObject({
    rows: z.array(
        z.looseObject({ url: z.string(), sessions: z.array(chatSchema) }),
    ),
    workItems: z.array(z.looseObject({ url: text })),
    errors: z.array(z.string()),
});
export type RefreshSelection = ReturnType<typeof refreshProjectSelection>;
type ProjectFetcher = (
    config: unknown,
    previous: unknown,
    selection: RefreshSelection,
) => Promise<unknown>;
export type GithubRefreshAdapters = {
    sessionPrs?: (project: unknown, items: unknown[]) => unknown;
    fetchProject?: (
        config: unknown,
        previous: unknown,
        selection: RefreshSelection,
        cooldowns: Record<string, number>,
        clients: Map<string, Promise<GithubApi>>,
    ) => Promise<unknown>;
};
export type ProjectDiscovery = () => Promise<{
    groups: unknown;
    items: unknown;
}>;
type Load = (id: string) => Promise<unknown>;
type Save = (id: string, snapshot: unknown) => Promise<void>;
const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
const githubRowsForProject = (
    rows: z.infer<typeof rowSchema>[],
    project: z.infer<typeof projectSchema>,
    message: string,
) =>
    rows
        .filter(
            (row) =>
                row.scope?.provider === "github" &&
                row.scope.account?.toLowerCase() ===
                    project.account?.toLowerCase() &&
                row.scope.organization?.toLowerCase() ===
                    project.organization?.toLowerCase() &&
                row.scope.repository?.toLowerCase() ===
                    project.repository?.toLowerCase(),
        )
        .map((row) => ({
            ...row,
            sessions: row.sessions || [],
            stale: true,
            refreshError: message,
        }));
const githubItemsForProject = (
    items: NonNullable<z.infer<typeof snapshotSchema>["workItems"]>,
    source: z.infer<typeof githubProjectSchema>,
) =>
    items
        .filter(
            (item) =>
                item.scope?.provider === "github" &&
                item.scope.account?.toLowerCase() ===
                    source.account.toLowerCase() &&
                item.scope.organization?.toLowerCase() ===
                    source.organization.toLowerCase() &&
                item.scope.repository?.toLowerCase() ===
                    source.repository.toLowerCase(),
        )
        .map((item) => ({ ...item, stale: true }));
const sameText = (left?: string | null, right?: string | null) =>
    left?.toLowerCase() === right?.toLowerCase();
const cachedAzureDevopsProject = (
    old: z.infer<typeof snapshotSchema>,
    project: z.infer<typeof projectSchema>,
    message: string,
) => ({
    rows: project.prs.flatMap((pr) =>
        (old.rows || [])
            .filter(
                (row) =>
                    row.id === pr.id &&
                    row.scope?.provider === "azure-devops" &&
                    sameText(row.scope.organization, project.organization) &&
                    sameText(row.scope.project, project.project) &&
                    sameText(row.scope.repository, project.repository),
            )
            .map((row) => ({
                ...row,
                sessions: pr.sessions || [],
                stale: true,
                refreshError: message,
            })),
    ),
    workItems: (old.workItems || [])
        .filter(
            (item) =>
                item.scope?.provider !== "github" &&
                sameText(item.scope?.organization, project.organization) &&
                sameText(item.scope?.project, project.project),
        )
        .map((item) => ({ ...item, stale: true })),
    errors: [],
});

export function createRefreshController(
    load: Load,
    save: Save,
    fetchProject: ProjectFetcher,
    discoverProjects: () => Promise<unknown>,
    pending: Map<string, Promise<unknown>>,
    mutatingDashboards: Set<string>,
    organizationBackoff: Map<string | undefined, number>,
    github?: GithubRefreshAdapters,
    discoverProjectData?: ProjectDiscovery,
    checkConnectors?: (providers: string[]) => Promise<unknown>,
    readSprints?: (
        source: { organization: string; project: string },
        errors: string[],
    ) => Promise<Sprint[]>,
    identityChangedAt: () => number = () => 0,
) {
    const pendingIdentity = new Map<string, number>();
    return async function refresh(
        id: string,
        manual = false,
    ): Promise<unknown> {
        const current = pending.get(id);
        if (current) {
            if (pendingIdentity.get(id) === identityChangedAt()) return current;
            // Results started under a previous identity are discarded; wait and refresh again.
            await current.catch(() => undefined);
            const next = pending.get(id);
            if (next) return next;
        }
        if (mutatingDashboards.has(id)) return load(id);
        const identity = identityChangedAt();
        const job = (async () => {
            const old = z.parse(snapshotSchema, await load(id));
            const config = validateConfig(
                old.config || { title: "Radar", prs: [], workItemIds: [] },
            );
            const parsed = z.parse(configSchema, config);
            const projects = parsed.projects || [
                z.parse(projectSchema, config),
            ];
            if ((old.nextRefreshAt || 0) > Date.now()) {
                for (const project of projects)
                    if (project.provider !== "github" && project.organization)
                        organizationBackoff.set(
                            project.organization.toLowerCase(),
                            old.nextRefreshAt || 0,
                        );
                return {
                    ...old,
                    errors: [
                        ...new Set([
                            ...(old.errors || []),
                            "Azure DevOps requested a cooldown; cached records remain visible until " +
                                new Date(
                                    old.nextRefreshAt || 0,
                                ).toLocaleTimeString() +
                                ".",
                        ]),
                    ],
                };
            }
            if (!manual && old.autoRefreshEnabled === false) return old;
            const cacheInterval = manual ? 60000 : refreshInterval;
            if (
                old.updatedAt &&
                Date.now() - Date.parse(old.updatedAt) < cacheInterval &&
                Date.parse(old.startedAt || old.updatedAt) >= identity
            )
                return old;
            const startedAt = new Date().toISOString();
            const rows: z.infer<typeof resultSchema>["rows"] = [];
            const workItems: z.infer<typeof resultSchema>["workItems"] = [];
            const errors: string[] = [];
            const unavailableProviders = new Set<string>();
            if (checkConnectors) {
                try {
                    const configured = projects.filter(
                        (project) =>
                            project.organization ||
                            project.prs.length ||
                            project.workItemIds.length,
                    );
                    const diagnostics = z.parse(
                        z.array(diagnosticSchema),
                        await checkConnectors(
                            configured.length
                                ? configured.map((project) =>
                                      project.provider === "github"
                                          ? "github"
                                          : "azureDevops",
                                  )
                                : ["azureDevops", "github"],
                        ),
                    );
                    for (const diagnostic of diagnostics) {
                        errors.push(...diagnostic.errors);
                        if (diagnostic.available === false)
                            unavailableProviders.add(diagnostic.provider);
                    }
                } catch (error) {
                    errors.push(`MCP prerequisites: ${errorMessage(error)}`);
                }
            }
            let groups = old.groups || [];
            let discoveryObservedAt = old.discoveryObservedAt;
            let discoveryStale = true;
            let discoveryItems: unknown[] | null = null;
            let discoveryFailed = false;
            try {
                if (discoverProjectData) {
                    const discovery = z.parse(
                        z.looseObject({
                            groups: z.array(groupSchema),
                            items: z.array(z.unknown()),
                        }),
                        await discoverProjectData(),
                    );
                    groups = discovery.groups;
                    discoveryItems = discovery.items;
                    discoveryObservedAt = new Date().toISOString();
                    discoveryStale = false;
                } else {
                    groups = z.parse(
                        z.array(groupSchema),
                        await discoverProjects(),
                    );
                    discoveryObservedAt = new Date().toISOString();
                    discoveryStale = false;
                    discoveryFailed = projects.some(
                        (project) => project.provider === "github",
                    );
                    if (discoveryFailed)
                        errors.push(
                            "Copilot discovery returned groups only; GitHub PR associations are unavailable.",
                        );
                }
            } catch (error) {
                errors.push(`Copilot group discovery: ${errorMessage(error)}`);
                discoveryFailed = true;
            }
            const cooldowns = { ...(old.githubCooldowns || {}) };
            const githubClients = new Map<string, Promise<GithubApi>>();
            const projectSources = projects.map((project) => {
                if (project.provider !== "github") return project;
                const source = z.parse(githubProjectSchema, project);
                let sessionResolverFailed = false;
                if (discoveryItems && github?.sessionPrs) {
                    try {
                        const prs = z.parse(
                            z.array(
                                z.looseObject({
                                    id: z.number(),
                                    sessions: z.optional(z.array(chatSchema)),
                                }),
                            ),
                            github.sessionPrs(source, discoveryItems),
                        );
                        if (prs.length > 30) {
                            errors.push(
                                `GitHub ${source.organization}/${source.repository}: more than 30 linked PRs; narrow the selected scope.`,
                            );
                            return { ...source, prs: [] };
                        }
                        return { ...source, prs };
                    } catch (error) {
                        sessionResolverFailed = true;
                        errors.push(
                            `GitHub ${source.organization}/${source.repository}: PR association discovery failed: ${errorMessage(error)}`,
                        );
                    }
                }
                if (
                    !discoveryFailed &&
                    discoveryItems &&
                    !sessionResolverFailed
                )
                    errors.push(
                        `GitHub ${source.organization}/${source.repository}: session PR resolver is unavailable.`,
                    );
                const account = source.account.toLowerCase();
                const organization = source.organization.toLowerCase();
                const repository = source.repository.toLowerCase();
                const prs = (old.rows || [])
                    .filter(
                        (row) =>
                            row.scope?.provider === "github" &&
                            row.scope.account?.toLowerCase() === account &&
                            row.scope.organization?.toLowerCase() ===
                                organization &&
                            row.scope.repository?.toLowerCase() === repository,
                    )
                    .flatMap((row) =>
                        row.id === undefined
                            ? []
                            : [
                                  {
                                      id: row.id,
                                      sessions: row.sessions || [],
                                  },
                              ],
                    );
                return { ...source, prs, discoveryFailed: true };
            });
            const selection = refreshProjectSelection(
                projectSources
                    .filter((project) => project.prs.length)
                    .map((project) =>
                        z.parse(configuredProjectSchema, {
                            ...project,
                            provider: project.provider || undefined,
                            project: project.project || "",
                        }),
                    ),
                {
                    rows: old.rows?.map((row) => ({
                        url: row.url,
                        lastAttemptedAt: row.lastAttemptedAt || undefined,
                        observedAt: row.observedAt || undefined,
                        stale: row.stale,
                    })),
                    updatedAt: old.updatedAt || undefined,
                    workItemsAttemptedAt: old.workItemsAttemptedAt || undefined,
                },
                manual,
            );
            for (const project of projectSources) {
                let result: unknown;
                if (project.provider === "github") {
                    const source = z.parse(githubProjectSchema, project);
                    if (source.discoveryFailed) {
                        result = {
                            rows: githubRowsForProject(
                                old.rows || [],
                                source,
                                "Copilot discovery failed; associations are last-known.",
                            ).filter((row) =>
                                source.prs.some((pr) => pr.id === row.id),
                            ),
                            workItems: githubItemsForProject(
                                old.workItems || [],
                                source,
                            ),
                            errors: [],
                        };
                    } else if (!github?.fetchProject) {
                        result = {
                            rows: githubRowsForProject(
                                old.rows || [],
                                source,
                                "GitHub project fetcher is unavailable; showing last-known data.",
                            ).filter((row) =>
                                source.prs.some((pr) => pr.id === row.id),
                            ),
                            workItems: githubItemsForProject(
                                old.workItems || [],
                                source,
                            ),
                            errors: [
                                `GitHub ${source.organization}/${source.repository}: project fetcher is unavailable.`,
                            ],
                        };
                    } else {
                        try {
                            result = await github.fetchProject(
                                source,
                                old,
                                selection,
                                cooldowns,
                                githubClients,
                            );
                        } catch (error) {
                            const message = errorMessage(error);
                            result = {
                                rows: githubRowsForProject(
                                    old.rows || [],
                                    source,
                                    message,
                                ).filter((row) =>
                                    source.prs.some((pr) => pr.id === row.id),
                                ),
                                workItems: githubItemsForProject(
                                    old.workItems || [],
                                    source,
                                ),
                                errors: [
                                    `GitHub ${source.organization}/${source.repository}: ${message}`,
                                ],
                            };
                        }
                    }
                } else if (unavailableProviders.has("azureDevops")) {
                    result = cachedAzureDevopsProject(
                        old,
                        project,
                        "Azure DevOps MCP is unavailable; showing last-known data.",
                    );
                } else {
                    result = await fetchProject(project, old, selection);
                }
                const data = z.parse(resultSchema, result);
                rows.push(...data.rows);
                workItems.push(...data.workItems);
                errors.push(...data.errors);
            }
            let sprints = old.sprints;
            let sprintErrors = old.sprintErrors;
            let sprintsObservedAt = old.sprintsObservedAt;
            if (readSprints && (selection.refreshWorkItems || !sprints)) {
                const sources = new Map(
                    projectSources.flatMap(
                        ({ provider, organization, project }) =>
                            provider !== "github" && organization && project
                                ? [
                                      [
                                          `${organization}/${project}`.toLowerCase(),
                                          { organization, project },
                                      ] as const,
                                  ]
                                : [],
                    ),
                );
                sprints = [];
                sprintErrors = [];
                for (const source of sources.values())
                    sprints.push(...(await readSprints(source, sprintErrors)));
                sprintsObservedAt = sprintErrors.length
                    ? undefined
                    : new Date().toISOString();
            }
            const byUrl = new Map<
                string,
                z.infer<typeof resultSchema>["rows"][number]
            >();
            for (const row of rows) {
                const previous = byUrl.get(row.url);
                if (previous)
                    row.sessions = [
                        ...new Map(
                            [...previous.sessions, ...row.sessions].map(
                                (chat) => [chat.url, chat],
                            ),
                        ).values(),
                    ];
                byUrl.set(row.url, row);
            }
            const uniqueRows = [...byUrl.values()];
            const uniqueItems = [
                ...new Map(workItems.map((item) => [item.url, item])).values(),
            ];
            const nextRefreshAt = Math.max(
                0,
                ...projects.map((project) =>
                    project.provider === "github"
                        ? 0
                        : organizationBackoff.get(
                              project.organization?.toLowerCase(),
                          ) || 0,
                ),
            );
            const workItemsAttemptedAt = selection.refreshWorkItems
                ? startedAt
                : old.workItemsAttemptedAt || old.updatedAt || startedAt;
            const data = {
                config,
                groups,
                discoveryObservedAt,
                discoveryStale,
                rows: uniqueRows,
                workItems: uniqueItems,
                ...(sprints ? { sprints } : {}),
                ...(sprintErrors ? { sprintErrors } : {}),
                sprintsObservedAt,
                errors,
                startedAt,
                updatedAt: new Date().toISOString(),
                nextRefreshAt,
                githubCooldowns: cooldowns,
                workItemsAttemptedAt,
            };
            if (identityChangedAt() !== identity) return load(id);
            await save(id, data);
            return load(id);
        })();
        pending.set(id, job);
        pendingIdentity.set(id, identity);
        try {
            return await job;
        } finally {
            if (pending.get(id) === job) {
                pending.delete(id);
                pendingIdentity.delete(id);
            }
        }
    };
}
