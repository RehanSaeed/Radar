import * as z from "zod/mini";
import {
    refreshInterval,
    refreshProjectSelection,
    validateConfig,
} from "./model.mjs";

const text = z.nullish(z.string());
const projectSchema = z.looseObject({
    organization: text,
    project: text,
    repository: text,
    prs: z.array(z.looseObject({ id: z.number() })),
    workItemIds: z.array(z.number()),
});
const configuredProjectSchema = z.extend(projectSchema, {
    organization: z.string(),
    project: z.string(),
    repository: z.string(),
});
const configSchema = z.looseObject({
    projects: z.nullish(z.array(projectSchema)),
});
const chatSchema = z.looseObject({ url: text });
const groupSchema = z.looseObject({
    id: z.string(),
    chats: z.array(chatSchema),
});
const rowSchema = z.looseObject({
    url: z.string(),
    lastAttemptedAt: text,
    observedAt: text,
});
const snapshotSchema = z.looseObject({
    config: z.optional(z.unknown()),
    rows: z.nullish(z.array(rowSchema)),
    groups: z.optional(z.array(groupSchema)),
    errors: z.nullish(z.array(z.string())),
    updatedAt: text,
    workItemsAttemptedAt: text,
    nextRefreshAt: z.nullish(z.number()),
    autoRefreshEnabled: z.optional(z.boolean()),
});
const resultSchema = z.looseObject({
    rows: z.array(
        z.looseObject({ url: z.string(), sessions: z.array(chatSchema) }),
    ),
    workItems: z.array(z.looseObject({ url: text })),
    errors: z.array(z.string()),
});
type Selection = ReturnType<typeof refreshProjectSelection>;
type ProjectFetcher = (
    config: unknown,
    previous: unknown,
    selection: Selection,
) => Promise<unknown>;
type Load = (id: string) => Promise<unknown>;
type Save = (id: string, snapshot: unknown) => Promise<void>;
const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

export function createRefreshController(
    load: Load,
    save: Save,
    fetchProject: ProjectFetcher,
    discoverProjects: () => Promise<unknown>,
    pending: Map<string, Promise<unknown>>,
    mutatingDashboards: Set<string>,
    organizationBackoff: Map<string | undefined, number>,
) {
    return async function refresh(
        id: string,
        manual = false,
    ): Promise<unknown> {
        if (pending.has(id)) return pending.get(id);
        if (mutatingDashboards.has(id)) return load(id);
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
                    organizationBackoff.set(
                        project.organization?.toLowerCase(),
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
                Date.now() - Date.parse(old.updatedAt) < cacheInterval
            )
                return old;
            const startedAt = new Date().toISOString();
            const rows: z.infer<typeof resultSchema>["rows"] = [];
            const workItems: z.infer<typeof resultSchema>["workItems"] = [];
            const errors: string[] = [];
            let groups = old.groups || [];
            try {
                groups = z.parse(
                    z.array(groupSchema),
                    await discoverProjects(),
                );
            } catch (error) {
                errors.push(`Copilot group discovery: ${errorMessage(error)}`);
            }
            const selection = refreshProjectSelection(
                projects
                    .filter((project) => project.prs.length)
                    .map((project) =>
                        z.parse(configuredProjectSchema, project),
                    ),
                {
                    rows: old.rows?.map((row) => ({
                        url: row.url,
                        lastAttemptedAt: row.lastAttemptedAt || undefined,
                        observedAt: row.observedAt || undefined,
                    })),
                    updatedAt: old.updatedAt || undefined,
                    workItemsAttemptedAt: old.workItemsAttemptedAt || undefined,
                },
                manual,
            );
            for (const project of projects) {
                const data = z.parse(
                    resultSchema,
                    await fetchProject(project, old, selection),
                );
                rows.push(...data.rows);
                workItems.push(...data.workItems);
                errors.push(...data.errors);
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
                ...projects.map(
                    (project) =>
                        organizationBackoff.get(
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
                rows: uniqueRows,
                workItems: uniqueItems,
                errors,
                startedAt,
                updatedAt: new Date().toISOString(),
                nextRefreshAt,
                workItemsAttemptedAt,
            };
            await save(id, data);
            return load(id);
        })();
        pending.set(id, job);
        try {
            return await job;
        } finally {
            pending.delete(id);
        }
    };
}
