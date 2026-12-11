import * as z from "zod/mini";
import { mkdir, readFile } from "node:fs/promises";
import { dirname } from "node:path";
import {
    activityCalendar,
    adoActivitySchema,
    adoEventSchema,
    type AdoActivity,
} from "./calendar.mjs";
import { writeJsonAtomically } from "./persistence.mjs";
import {
    missingAdoUser,
    readAdoUser,
    sameAdoUser,
    type AdoCall,
} from "./ado-user.mjs";

const sourceSchema = z.object({
    organization: z.string(),
    project: z.string(),
    repository: z.string(),
});
const configuredSourceSchema = z.looseObject({
    provider: z.optional(z.string()),
    organization: z.optional(z.string()),
    project: z.optional(z.string()),
    repository: z.optional(z.string()),
});
const configSchema = z.extend(configuredSourceSchema, {
    projects: z.optional(z.array(configuredSourceSchema)),
});
type Source = z.infer<typeof sourceSchema>;
type Event = z.infer<typeof adoEventSchema>;
const personSchema = z.looseObject({ uniqueName: z.string() });
const prSchema = z.looseObject({
    pullRequestId: z.int(),
    creationDate: z.string(),
    createdBy: personSchema,
});
const threadSchema = z.looseObject({
    id: z.int(),
    isDeleted: z.optional(z.boolean()),
    comments: z.optional(
        z.array(
            z.looseObject({
                id: z.int(),
                author: z.optional(z.unknown()),
                commentType: z.optional(z.union([z.string(), z.number()])),
                isDeleted: z.optional(z.boolean()),
                content: z.optional(z.string()),
                publishedDate: z.optional(z.string()),
                firstPublishedDate: z.optional(z.string()),
            }),
        ),
    ),
});
const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
export const adoSources = (input: unknown): Source[] => {
    if (input === null || input === undefined) return [];
    const config = configSchema.parse(input);
    const candidates = config.projects ?? [config];
    const sources = candidates
        .filter(
            (source) =>
                source.provider !== "github" &&
                source.organization &&
                source.project &&
                source.repository,
        )
        .map((source) => sourceSchema.parse(source));
    return [
        ...new Map(
            sources.map((source) => [
                JSON.stringify(
                    Object.values(source).map((value) => value.toLowerCase()),
                ),
                source,
            ]),
        ).values(),
    ];
};
export const adoScopeKey = (input: unknown) =>
    JSON.stringify(
        adoSources(input)
            .map((source) =>
                [source.organization, source.project, source.repository].map(
                    (value) => value.toLowerCase(),
                ),
            )
            .sort((left, right) =>
                JSON.stringify(left).localeCompare(JSON.stringify(right)),
            ),
    );

const identityKey = (identities: Map<string, string>) =>
    JSON.stringify(
        [...identities].sort(([left], [right]) => left.localeCompare(right)),
    );
const projectsOf = (config: unknown) => {
    const projects = new Map<string, Source[]>();
    for (const source of adoSources(config)) {
        const key = JSON.stringify([
            source.organization.toLowerCase(),
            source.project.toLowerCase(),
        ]);
        projects.set(key, [...(projects.get(key) || []), source]);
    }
    return [...projects.values()];
};
export const adoIdentityKey = async (call: AdoCall, config: unknown) => {
    const identities = new Map<string, string>();
    for (const [{ organization, project }] of projectsOf(config)) {
        const key = organization.toLowerCase();
        if (!identities.has(key))
            identities.set(
                key,
                (
                    await readAdoUser(call, organization, project)
                )?.uniqueName.toLowerCase() ?? "",
            );
    }
    return identityKey(identities);
};

const pageSize = 100;
const maximumPages = 20;

/**
 * Reads PR and comment contributions through the Azure DevOps MCP. Build
 * history is omitted because MCP build results do not identify repositories.
 */
export const createAdoActivityReader = (call: AdoCall) => {
    return async (config: unknown, now = new Date()): Promise<AdoActivity> => {
        const dates = activityCalendar([], now).days;
        const start = dates[0].date;
        const end = dates.at(-1)?.date;
        if (!end) throw new Error("Contribution date range is empty.");
        const errors: string[] = [];
        const events = new Map<string, Event>();
        const identities = new Map<string, string>();
        const add = (
            id: string,
            date: string,
            kind: string,
            source: string,
        ) => {
            const timestamp = Date.parse(date);
            if (!Number.isFinite(timestamp))
                throw new Error(
                    "Azure DevOps returned an invalid activity date.",
                );
            const utcDate = new Date(timestamp).toISOString().slice(0, 10);
            if (utcDate >= start && utcDate <= end)
                events.set(id, { id, date: utcDate, kind, source });
        };
        const listPrs = async (
            scope: Record<string, unknown>,
            filter: Record<string, unknown>,
        ) => {
            const prs: z.infer<typeof prSchema>[] = [];
            for (let page = 0; page < maximumPages; page++) {
                const value = z.parse(
                    z.array(prSchema),
                    await call("repo_pull_request", {
                        ...scope,
                        ...filter,
                        action: "list",
                        status: "All",
                        top: pageSize,
                        skip: page * pageSize,
                    }),
                );
                prs.push(...value);
                // PRs are returned newest first and the MCP has no date filter.
                if (
                    value.length < pageSize ||
                    value.some((pr) => pr.creationDate.slice(0, 10) < start)
                )
                    return prs;
            }
            throw new Error(
                `more than ${String(maximumPages * pageSize)} PRs in the contribution period`,
            );
        };
        const projects = projectsOf(config);
        for (const sources of projects) {
            const { organization, project } = sources[0];
            const prefix = `${organization.toLowerCase()}/${project.toLowerCase()}`;
            try {
                const user = await readAdoUser(call, organization, project);
                identities.set(
                    organization.toLowerCase(),
                    user?.uniqueName.toLowerCase() ?? "",
                );
                if (!user) throw new Error(missingAdoUser);
                for (const source of sources) {
                    const repository = z.parse(
                        z.looseObject({ id: z.string() }),
                        await call("repo_repository", {
                            orgName: organization,
                            project,
                            action: "get",
                            repositoryNameOrId: source.repository,
                        }),
                    );
                    const scope = {
                        orgName: organization,
                        project,
                        repositoryId: repository.id,
                    };
                    // Scanning every PR is infeasible in large repositories, so
                    // comments are read from PRs the user created or reviews.
                    const prs = [
                        ...new Map(
                            [
                                ...(await listPrs(scope, {
                                    createdByMe: true,
                                })),
                                ...(await listPrs(scope, {
                                    iAmReviewer: true,
                                })),
                            ].map((pr) => [pr.pullRequestId, pr]),
                        ).values(),
                    ];
                    for (const pr of prs) {
                        const id = `${prefix}/${repository.id}/pr/${String(pr.pullRequestId)}`;
                        const url = `https://dev.azure.com/${encodeURIComponent(organization)}/${encodeURIComponent(project)}/_git/${encodeURIComponent(repository.id)}/pullrequest/${String(pr.pullRequestId)}`;
                        if (sameAdoUser(pr.createdBy, user.uniqueName))
                            add(id, pr.creationDate, "PR opened", url);
                        if (pr.creationDate.slice(0, 10) < start) continue;
                        try {
                            for (let skip = 0; ; skip += pageSize) {
                                const threads = z.parse(
                                    z.array(threadSchema),
                                    await call("repo_pull_request_thread", {
                                        ...scope,
                                        action: "list",
                                        pullRequestId: pr.pullRequestId,
                                        skip,
                                        top: pageSize,
                                    }),
                                );
                                for (const thread of threads) {
                                    if (thread.isDeleted) continue;
                                    for (const comment of thread.comments ||
                                        []) {
                                        if (
                                            comment.isDeleted ||
                                            comment.commentType === "system" ||
                                            comment.commentType === "System" ||
                                            comment.commentType === 3 ||
                                            !comment.content?.trim() ||
                                            !sameAdoUser(
                                                comment.author,
                                                user.uniqueName,
                                            )
                                        )
                                            continue;
                                        const date =
                                            comment.publishedDate ||
                                            comment.firstPublishedDate;
                                        if (!date)
                                            throw new Error(
                                                "Azure DevOps returned a comment without its publication date.",
                                            );
                                        add(
                                            `${id}/thread/${String(thread.id)}/comment/${String(comment.id)}`,
                                            date,
                                            "Comment",
                                            url,
                                        );
                                    }
                                }
                                if (threads.length < pageSize) break;
                            }
                        } catch (error) {
                            throw new Error(
                                `Azure DevOps PR #${String(pr.pullRequestId)} comment history: ${errorMessage(error)}`,
                                { cause: error },
                            );
                        }
                    }
                }
            } catch (error) {
                errors.push(
                    `Azure DevOps ${organization}/${project} contribution history: ${errorMessage(error)}`,
                );
            }
        }
        if (!projects.length)
            errors.push(
                "No Azure DevOps repositories are configured for contribution history.",
            );
        const partial = errors.length > 0;
        return {
            scopeKey: adoScopeKey(config),
            identityKey: identityKey(identities),
            observedAt: new Date().toISOString(),
            start,
            end,
            partial,
            errors,
            days: dates.map(({ date }) => {
                const daily = [...events.values()].filter(
                    (event) => event.date === date,
                );
                return {
                    date,
                    count: partial ? null : daily.length,
                    events: daily,
                };
            }),
        };
    };
};
export const createAdoActivityCache = (
    filePath: (id: string) => string,
    load: (id: string) => Promise<unknown>,
    read: (config: unknown) => Promise<AdoActivity>,
    identify: (config: unknown) => Promise<string>,
) => {
    const pending = new Map<string, Promise<AdoActivity>>();
    return async (id: string) => {
        const running = pending.get(id);
        if (running) return running;
        const work = (async () => {
            const snapshot = z
                .object({ config: z.nullish(z.unknown()) })
                .parse(await load(id));
            const account = await identify(snapshot.config);
            let previous: AdoActivity | undefined;
            try {
                previous = adoActivitySchema.parse(
                    JSON.parse(
                        await readFile(
                            filePath(id) + ".ado-activity.json",
                            "utf8",
                        ),
                    ) as unknown,
                );
            } catch (error) {
                if (!(
                    error instanceof Error &&
                    "code" in error &&
                    error.code === "ENOENT"
                ))
                    throw error;
            }
            const dates = activityCalendar([]).days;
            if (
                previous &&
                previous.identityKey === account &&
                previous.scopeKey === adoScopeKey(snapshot.config) &&
                previous.start === dates[0].date &&
                previous.end === dates.at(-1)?.date &&
                Date.now() - Date.parse(previous.observedAt) <
                    (previous.partial ? 300_000 : 3_600_000)
            )
                return previous;
            const current = await read(snapshot.config);
            if (current.identityKey !== account)
                throw new Error(
                    "The Azure DevOps account changed during the contribution history read. Retry with the intended account.",
                );
            if (
                current.partial &&
                previous?.scopeKey === current.scopeKey &&
                previous.identityKey === account
            ) {
                current.stale = true;
                for (const day of current.days) {
                    const old = previous.days.find(
                        (item) => item.date === day.date,
                    );
                    day.events = [
                        ...new Map(
                            [...(old?.events || []), ...day.events].map(
                                (event) => [event.id, event],
                            ),
                        ).values(),
                    ];
                }
            }
            await mkdir(dirname(filePath(id)), { recursive: true });
            await writeJsonAtomically(
                filePath(id) + ".ado-activity.json",
                current,
                2,
            );
            return current;
        })();
        pending.set(id, work);
        try {
            return await work;
        } finally {
            pending.delete(id);
        }
    };
};
