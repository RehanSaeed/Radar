import { mkdir, readFile } from "node:fs/promises";
import * as z from "zod/mini";
import { sprintSchema } from "./sprint.mjs";
import { adoScopeKey } from "./ado-activity.mjs";
import { adoActivitySchema } from "./calendar.mjs";
import {
    columns,
    dashboardGroups,
    light,
    retainChecks,
    reviewApprovalColor,
} from "./model.mjs";
import { writeJsonAtomically } from "./persistence.mjs";

const text = z.nullish(z.string());
const chatSchema = z.looseObject({ id: text, url: text });
const groupSchema = z.looseObject({
    id: z.string(),
    name: z.string(),
    kind: z.string(),
    url: text,
    chats: z.array(chatSchema),
});
const persistedGroupSchema = z.looseObject({
    id: z.string(),
    name: z.optional(z.string()),
    kind: z.optional(z.string()),
    url: text,
    chats: z.array(chatSchema),
});
const checkSchema = z.looseObject({
    color: z.optional(z.string()),
    text: z.optional(z.string()),
    detail: z.optional(z.string()),
    observedAt: z.optional(z.string()),
    revision: z.optional(z.string()),
    stale: z.optional(z.boolean()),
    refreshError: z.optional(z.string()),
    blockingCount: z.optional(z.number()),
});
const scopeSchema = z.looseObject({
    provider: text,
    account: text,
    organization: text,
    project: text,
    repository: text,
});
const rowSchema = z.looseObject({
    url: z.string(),
    title: text,
    status: text,
    stale: z.optional(z.boolean()),
    refreshError: text,
    head: text,
    observedAt: text,
    lastAttemptedAt: text,
    workItemIds: z.nullish(z.array(z.number())),
    scope: z.nullish(scopeSchema),
    checks: z.nullish(z.partialRecord(z.string(), checkSchema)),
    sessions: z.optional(z.array(chatSchema)),
});
const itemSchema = z.looseObject({
    id: z.number(),
    scope: z.nullish(scopeSchema),
    observedAt: text,
    stale: z.optional(z.boolean()),
});
const sourceSchema = z.looseObject({
    provider: text,
    account: text,
    organization: text,
    repository: text,
    workItemIds: z.nullish(z.array(z.number())),
});
const configSchema = z.extend(sourceSchema, {
    projects: z.nullish(z.array(sourceSchema)),
    projectSession: z.nullish(
        z.looseObject({ name: z.optional(z.string()), url: text }),
    ),
});
const snapshotSchema = z.looseObject({
    config: z.nullish(configSchema),
    rows: z.nullish(z.array(rowSchema)),
    workItems: z.nullish(z.array(itemSchema)),
    sprints: z.optional(z.array(sprintSchema)),
    sprintErrors: z.optional(z.array(z.string())),
    groups: z.optional(z.array(persistedGroupSchema)),
    errors: z.nullish(z.array(z.string())),
    updatedAt: text,
    nextRefreshAt: z.nullish(z.number()),
    autoRefreshEnabled: z.optional(z.boolean()),
    githubActivity: z.optional(z.unknown()),
    adoActivity: z.optional(adoActivitySchema),
    githubCooldowns: z.optional(z.record(z.string(), z.number())),
});
const backupSchema = z.looseObject({
    rows: z.nullish(z.array(rowSchema)),
    workItems: z.nullish(z.array(itemSchema)),
    updatedAt: text,
});
const presenceSchema = z.partialRecord(
    z.string(),
    z.looseObject({
        status: z.string(),
        observedAt: z.string(),
        text: z.string(),
    }),
);
const missing = (error: unknown) =>
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === "ENOENT";
const rowBackupKey = (row: z.infer<typeof rowSchema>) => {
    if (row.scope?.provider === "github")
        return [
            row.url.toLowerCase(),
            "github",
            row.scope.account?.toLowerCase() || "",
        ].join("|");
    return row.url;
};

export function createSnapshotStore(
    filePath: (id: string) => string,
    directory: () => string,
    organizationBackoff: Map<string, number>,
) {
    async function readJson(path: string): Promise<unknown> {
        return JSON.parse(await readFile(path, "utf8")) as unknown;
    }

    async function load(id: string) {
        try {
            const data = z.parse(snapshotSchema, await readJson(filePath(id)));
            data.groups = z.parse(
                z.array(groupSchema),
                dashboardGroups({
                    ...data,
                    rows: data.rows || [],
                    config: data.config || null,
                }).map((group) => ({
                    ...group,
                    name: group.name || "Untitled group",
                    kind: group.kind || "No exposed project association",
                })),
            );
            if (
                data.rows?.some(
                    (row) => row.status === "Unavailable" || row.stale,
                )
            ) {
                try {
                    const backup = z.parse(
                        backupSchema,
                        await readJson(filePath(id) + ".last-known.json"),
                    );
                    for (const row of data.rows) {
                        if (row.status !== "Unavailable" && !row.stale)
                            continue;
                        const last = backup.rows?.find(
                            (item) => rowBackupKey(item) === rowBackupKey(row),
                        );
                        if (!last) continue;
                        const checks = retainChecks(
                            row.checks || {},
                            last.checks,
                            columns.map(([key]) => key),
                            last.observedAt || backup.updatedAt || undefined,
                            last.head || undefined,
                        );
                        const sessions = row.sessions ?? last.sessions;
                        const lastAttemptedAt =
                            row.lastAttemptedAt ?? last.lastAttemptedAt;
                        Object.assign(row, last, {
                            ...(sessions ? { sessions } : {}),
                            ...(lastAttemptedAt ? { lastAttemptedAt } : {}),
                            checks,
                            stale: true,
                            refreshError:
                                row.refreshError ||
                                "Latest PR read failed; showing last-known data.",
                        });
                    }
                } catch (error) {
                    if (!missing(error)) throw error;
                }
            }
            if (
                !data.workItems?.length ||
                data.rows?.some((row) => row.status === "Unavailable")
            ) {
                try {
                    const backup = z.parse(
                        backupSchema,
                        await readJson(filePath(id) + ".metadata.json"),
                    );
                    for (const row of data.rows || []) {
                        if (row.status !== "Unavailable") continue;
                        const last = backup.rows?.find(
                            (item) => rowBackupKey(item) === rowBackupKey(row),
                        );
                        if (last) {
                            row.title = last.title;
                            if (!row.workItemIds?.length)
                                row.workItemIds = last.workItemIds || [];
                            row.stale = true;
                        }
                    }
                    if (backup.workItems?.length) {
                        const sources =
                            data.config?.projects ||
                            (data.config ? [data.config] : []);
                        const recovered = backup.workItems
                            .filter((item) =>
                                sources.some((source) => {
                                    if (source.provider === "github")
                                        return false;
                                    if (
                                        source.organization?.toLowerCase() !==
                                        item.scope?.organization?.toLowerCase()
                                    )
                                        return false;
                                    const ids = [
                                        ...(source.workItemIds || []),
                                        ...(data.rows || [])
                                            .filter(
                                                (row) =>
                                                    row.scope?.organization?.toLowerCase() ===
                                                    source.organization?.toLowerCase(),
                                            )
                                            .flatMap(
                                                (row) => row.workItemIds || [],
                                            ),
                                    ];
                                    return ids.includes(item.id);
                                }),
                            )
                            .map((item) => ({
                                ...item,
                                stale: true,
                                observedAt: item.observedAt || backup.updatedAt,
                            }));
                        if (!data.workItems?.length && recovered.length) {
                            data.workItems = recovered;
                            data.errors = [
                                ...new Set([
                                    ...(data.errors || []),
                                    "Latest work-item read failed; showing clearly marked last-known metadata until Azure DevOps recovers.",
                                ]),
                            ];
                        }
                    }
                } catch (error) {
                    if (!missing(error)) throw error;
                }
            }
            try {
                const cooldown = z.parse(
                    z.looseObject({ until: z.optional(z.number()) }),
                    await readJson(filePath(id) + ".cooldown.json"),
                );
                data.nextRefreshAt = Math.max(
                    data.nextRefreshAt || 0,
                    cooldown.until || 0,
                );
                if (data.nextRefreshAt > Date.now()) {
                    for (const project of data.config?.projects || [
                        data.config,
                    ]) {
                        if (
                            !project?.organization ||
                            project.provider === "github"
                        )
                            continue;
                        const key = project.organization.toLowerCase();
                        organizationBackoff.set(
                            key,
                            Math.max(
                                organizationBackoff.get(key) || 0,
                                data.nextRefreshAt,
                            ),
                        );
                    }
                }
            } catch (error) {
                if (!missing(error)) throw error;
            }
            for (const row of data.rows || []) {
                if (row.checks?.build?.text)
                    row.checks.build.text = row.checks.build.text.replace(
                        /failed \/ canceled/g,
                        "unsuccessful",
                    );
                const check = row.checks?.reviewers;
                if (!check) continue;
                const count = check.text?.match(
                    /^(\d+) required approvals? remaining/,
                );
                if (
                    count ||
                    check.text === "Required approval count unavailable"
                )
                    check.color = reviewApprovalColor(
                        count ? Number(count[1]) : null,
                        (check.blockingCount || 0) > 0 ||
                            /changes requested/.test(check.text || ""),
                    );
            }
            try {
                const observations = z.parse(
                    presenceSchema,
                    await readJson(filePath(id) + ".presence.json"),
                );
                for (const row of data.rows || []) {
                    const observation = observations[row.url];
                    if (!observation) continue;
                    if (!row.checks)
                        throw new Error(
                            "Cannot apply presence to a PR without checks.",
                        );
                    row.checks.presence = {
                        ...light(
                            observation.status === "required" ? "red" : "green",
                            observation.status === "required"
                                ? "Required"
                                : "Verified",
                            "Observed in the signed-in Azure DevOps PR page at " +
                                observation.observedAt +
                                ". " +
                                observation.text,
                            row.url,
                        ),
                        observedAt: observation.observedAt,
                        stale:
                            Date.now() - Date.parse(observation.observedAt) >
                            600000,
                    };
                }
            } catch (error) {
                if (!missing(error)) throw error;
            }
            try {
                const preferences = z.parse(
                    z.looseObject({
                        autoRefreshEnabled: z.optional(z.boolean()),
                    }),
                    await readJson(filePath(id) + ".preferences.json"),
                );
                data.autoRefreshEnabled =
                    preferences.autoRefreshEnabled !== false;
            } catch (error) {
                if (!missing(error)) throw error;
            }
            try {
                data.githubActivity = await readJson(
                    filePath(id) + ".github-activity.json",
                );
            } catch (error) {
                if (!missing(error)) throw error;
            }
            delete data.adoActivity;
            try {
                const activity = adoActivitySchema.parse(
                    await readJson(filePath(id) + ".ado-activity.json"),
                );
                if (activity.scopeKey === adoScopeKey(data.config))
                    data.adoActivity = activity;
            } catch (error) {
                if (!missing(error)) throw error;
            }
            return data;
        } catch (error) {
            if (missing(error))
                return {
                    config: null,
                    rows: [],
                    workItems: [],
                    errors: [],
                    updatedAt: null,
                };
            throw error;
        }
    }

    async function save(id: string, input: unknown) {
        const data = z.parse(snapshotSchema, input);
        const path = filePath(id);
        await mkdir(directory(), { recursive: true });
        await writeJsonAtomically(path, data, 2);
        if (
            data.rows?.some((row) => !row.stale && row.status !== "Unavailable")
        ) {
            const backup = path + ".last-known.json";
            let last: z.infer<typeof backupSchema> = { rows: [] };
            try {
                last = z.parse(backupSchema, await readJson(backup));
            } catch (error) {
                if (!missing(error)) throw error;
            }
            const rows = new Map(
                (last.rows || []).map((row) => [rowBackupKey(row), row]),
            );
            for (const row of data.rows)
                if (!row.stale && row.status !== "Unavailable")
                    rows.set(rowBackupKey(row), row);
            await writeJsonAtomically(backup, {
                rows: [...rows.values()],
                updatedAt: data.updatedAt,
            });
        }
        if (data.workItems?.length)
            await writeJsonAtomically(path + ".metadata.json", {
                workItems: data.workItems,
                rows: data.rows,
                updatedAt: data.updatedAt,
            });
        if ((data.nextRefreshAt || 0) > Date.now())
            await writeJsonAtomically(path + ".cooldown.json", {
                until: data.nextRefreshAt,
            });
    }
    return { load, save };
}
