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
export type AzurePage = {
    /** Validated by the endpoint-specific reader before use. */
    data: unknown;
    /** Continuation header returned by Azure DevOps, if present. */
    continuationToken?: string;
};
type Read = (organization: string, path: string) => Promise<AzurePage>;
const identitySchema = z.object({ id: z.string() });
const prSchema = z.object({
    pullRequestId: z.int(),
    creationDate: z.string(),
    createdBy: identitySchema,
});
const threadSchema = z.object({
    id: z.int(),
    isDeleted: z.optional(z.boolean()),
    comments: z.optional(
        z.array(
            z.object({
                id: z.int(),
                author: z.optional(identitySchema),
                commentType: z.optional(z.union([z.string(), z.number()])),
                isDeleted: z.optional(z.boolean()),
                content: z.optional(z.string()),
                publishedDate: z.optional(z.string()),
                firstPublishedDate: z.optional(z.string()),
            }),
        ),
    ),
});
const buildSchema = z.object({
    id: z.int(),
    queueTime: z.string(),
    requestedFor: identitySchema,
    repository: z.object({ id: z.string() }),
});
const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
const same = (left: string, right: string) =>
    left.toLowerCase() === right.toLowerCase();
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
const readIdentity = async (read: Read, organization: string) =>
    z
        .object({ authenticatedUser: identitySchema })
        .parse(
            (
                await read(
                    organization,
                    "/_apis/connectionData?connectOptions=0&lastChangeId=-1&lastChangeId64=-1",
                )
            ).data,
        ).authenticatedUser;
export const adoIdentityKey = async (read: Read, config: unknown) => {
    const identities = new Map<string, string>();
    for (const { organization } of adoSources(config)) {
        const key = organization.toLowerCase();
        if (!identities.has(key))
            identities.set(
                key,
                (await readIdentity(read, organization)).id.toLowerCase(),
            );
    }
    return identityKey(identities);
};

export const createAdoActivityReader = (read: Read) => {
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
        const pages = async <T extends z.ZodMiniType>(
            organization: string,
            path: string,
            schema: T,
            offset = false,
        ) => {
            const items: z.infer<T>[] = [];
            const tokens = new Set<string>();
            let token: string | undefined;
            let priorPage: string | undefined;
            for (let page = 0; ; page++) {
                const suffix = offset
                    ? `&$skip=${String(page * 100)}`
                    : token
                      ? `&continuationToken=${encodeURIComponent(token)}`
                      : "";
                const response = await read(organization, path + suffix);
                const value = z
                    .object({ value: z.array(schema) })
                    .parse(response.data).value;
                items.push(...value);
                if (offset) {
                    if (value.length < 100) return items;
                    const signature = JSON.stringify(value);
                    if (signature === priorPage)
                        throw new Error(
                            "Azure DevOps repeated a contribution page instead of advancing the offset.",
                        );
                    priorPage = signature;
                } else {
                    token = response.continuationToken;
                    if (!token) return items;
                    if (tokens.has(token))
                        throw new Error(
                            "Azure DevOps repeated a contribution continuation token.",
                        );
                    tokens.add(token);
                }
            }
        };
        const projects = new Map<string, Source[]>();
        for (const source of adoSources(config)) {
            const key = JSON.stringify([
                source.organization.toLowerCase(),
                source.project.toLowerCase(),
            ]);
            const sources = projects.get(key) || [];
            sources.push(source);
            projects.set(key, sources);
        }
        for (const sources of projects.values()) {
            const { organization, project } = sources[0];
            const prefix = `${organization.toLowerCase()}/${project.toLowerCase()}`;
            try {
                const authenticatedUser = await readIdentity(
                    read,
                    organization,
                );
                identities.set(
                    organization.toLowerCase(),
                    authenticatedUser.id.toLowerCase(),
                );
                const projectPath = `/${encodeURIComponent(project)}`;
                const repositories = new Set<string>();
                for (const source of sources) {
                    const repository = z
                        .object({ id: z.string() })
                        .parse(
                            (
                                await read(
                                    organization,
                                    `${projectPath}/_apis/git/repositories/${encodeURIComponent(source.repository)}?api-version=7.1`,
                                )
                            ).data,
                        );
                    repositories.add(repository.id.toLowerCase());
                    const path = `${projectPath}/_apis/git/repositories/${encodeURIComponent(repository.id)}/pullRequests`;
                    // Scanning every PR is infeasible in large repositories, so
                    // comments are read from PRs the user created or reviews.
                    const prs = [
                        ...new Map(
                            (
                                await Promise.all(
                                    ["creatorId", "reviewerId"].map((role) =>
                                        pages(
                                            organization,
                                            `${path}?searchCriteria.status=all&searchCriteria.${role}=${encodeURIComponent(authenticatedUser.id)}&searchCriteria.queryTimeRangeType=created&searchCriteria.minTime=${start}T00%3A00%3A00Z&$top=100&api-version=7.1`,
                                            prSchema,
                                            true,
                                        ),
                                    ),
                                )
                            )
                                .flat()
                                .map((pr) => [pr.pullRequestId, pr]),
                        ).values(),
                    ];
                    for (let offset = 0; offset < prs.length; offset += 3)
                        await Promise.all(
                            prs.slice(offset, offset + 3).map(async (pr) => {
                                const id = `${prefix}/${repository.id}/pr/${String(pr.pullRequestId)}`;
                                const url = `https://dev.azure.com/${encodeURIComponent(organization)}/${encodeURIComponent(project)}/_git/${encodeURIComponent(repository.id)}/pullrequest/${String(pr.pullRequestId)}`;
                                if (same(pr.createdBy.id, authenticatedUser.id))
                                    add(id, pr.creationDate, "PR opened", url);
                                try {
                                    const threads = await pages(
                                        organization,
                                        `${path}/${String(pr.pullRequestId)}/threads?api-version=7.1`,
                                        threadSchema,
                                    );
                                    for (const thread of threads) {
                                        if (thread.isDeleted) continue;
                                        for (const comment of thread.comments ||
                                            []) {
                                            if (
                                                comment.isDeleted ||
                                                comment.commentType ===
                                                    "system" ||
                                                comment.commentType ===
                                                    "System" ||
                                                comment.commentType === 3 ||
                                                !comment.content?.trim() ||
                                                !comment.author ||
                                                !same(
                                                    comment.author.id,
                                                    authenticatedUser.id,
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
                                } catch (error) {
                                    throw new Error(
                                        `Azure DevOps PR #${String(pr.pullRequestId)} comment history: ${errorMessage(error)}`,
                                        { cause: error },
                                    );
                                }
                            }),
                        );
                }
                const builds = await pages(
                    organization,
                    `${projectPath}/_apis/build/builds?requestedFor=${encodeURIComponent(authenticatedUser.id)}&minTime=${start}T00%3A00%3A00Z&maxTime=${end}T23%3A59%3A59.999Z&queryOrder=queueTimeAscending&$top=100&api-version=7.1`,
                    buildSchema,
                );
                for (const build of builds) {
                    if (!same(build.requestedFor.id, authenticatedUser.id))
                        throw new Error(
                            "Azure DevOps build history returned a different requested-for identity.",
                        );
                    if (repositories.has(build.repository.id.toLowerCase()))
                        add(
                            `${prefix}/build/${String(build.id)}`,
                            build.queueTime,
                            "Build queued",
                            `https://dev.azure.com/${encodeURIComponent(organization)}/${encodeURIComponent(project)}/_build/results?buildId=${String(build.id)}`,
                        );
                }
            } catch (error) {
                errors.push(
                    `Azure DevOps ${organization}/${project} contribution history: ${errorMessage(error)}`,
                );
            }
        }
        if (!projects.size)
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
