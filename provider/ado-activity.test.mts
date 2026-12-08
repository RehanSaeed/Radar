import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import {
    adoScopeKey,
    adoIdentityKey,
    createAdoActivityCache,
    createAdoActivityReader,
    type AzurePage,
} from "./ado-activity.mjs";
import { adoActivitySchema } from "./calendar.mjs";

const config = {
    projects: [
        { organization: "synthetic", project: "project", repository: "repo" },
    ],
};
const now = new Date("2026-12-08T12:00:00Z");
const own = { id: "self" };
const other = { id: "other" };
const pr = (id: number) => ({
    pullRequestId: id,
    creationDate: "2025-12-07T01:00:00Z",
    createdBy: id === 101 ? own : other,
});
const comment = (id: number, author = own) => ({
    id,
    author,
    content: "Synthetic comment",
    publishedDate: "2025-12-07T02:00:00Z",
});
const response = (path: string): AzurePage => {
    const url = new URL(path, "https://example.test");
    const query = url.searchParams;
    if (url.pathname.endsWith("/connectionData"))
        return { data: { authenticatedUser: own } };
    if (url.pathname.endsWith("/repositories/repo"))
        return { data: { id: "repo-id" } };
    if (url.pathname.endsWith("/pullRequests")) {
        expect(query.get("searchCriteria.status")).toBe("all");
        expect(query.get("searchCriteria.minTime")).toBe(
            "2025-12-07T00:00:00Z",
        );
        if (query.get("searchCriteria.reviewerId") === "self")
            return { data: { value: [pr(1)] } };
        expect(query.get("searchCriteria.creatorId")).toBe("self");
        return {
            data: {
                value:
                    query.get("$skip") === "0"
                        ? Array.from({ length: 100 }, (_, index) =>
                              pr(index + 1),
                          )
                        : [pr(101)],
            },
        };
    }
    if (url.pathname.endsWith("/threads"))
        return {
            data: {
                value: [
                    {
                        id: 1,
                        comments: [
                            comment(1),
                            comment(2, other),
                            { ...comment(3), commentType: 3 },
                            { ...comment(4), isDeleted: true },
                        ],
                    },
                ],
            },
        };
    if (url.pathname.endsWith("/builds")) {
        expect(query.get("requestedFor")).toBe("self");
        expect(query.get("minTime")).toBe("2025-12-07T00:00:00Z");
        expect(query.get("queryOrder")).toBe("queueTimeAscending");
        expect(query.has("repositoryId")).toBe(false);
        const build = {
            id: 1,
            queueTime: "2025-12-07T03:00:00Z",
            requestedFor: own,
            repository: { id: "repo-id" },
        };
        return query.has("continuationToken")
            ? {
                  data: {
                      value: [
                          { ...build, id: 2 },
                          {
                              ...build,
                              id: 3,
                              repository: { id: "different-repo" },
                          },
                      ],
                  },
              }
            : { data: { value: [build] }, continuationToken: "page 2" };
    }
    throw new Error("Unexpected synthetic request: " + path);
};
const read = (_organization: string, path: string) =>
    Promise.resolve(response(path));

test("reads own activity across the full displayed year, including paginated created and reviewed PRs, builds and comments on others' PRs", async () => {
    const activity = await createAdoActivityReader(read)(
        {
            projects: [
                ...config.projects,
                {
                    provider: "github",
                    organization: "synthetic",
                    repository: "github",
                },
            ],
        },
        now,
    );
    expect(activity.partial).toBe(false);
    expect(activity.errors).toEqual([]);
    expect(activity.start).toBe("2025-12-07");
    expect(activity.end).toBe("2026-12-08");
    expect(activity.days[0].count).toBe(104);
    expect(
        activity.days[0].events.filter((event) => event.kind === "PR opened"),
    ).toHaveLength(1);
    expect(
        activity.days[0].events.filter((event) => event.kind === "Comment"),
    ).toHaveLength(101);
    expect(activity.days.at(-1)?.count).toBe(0);
    expect(adoActivitySchema.parse(activity)).toEqual(activity);
});

test.each(["comment", "continuation", "offset"])(
    "failed %s coverage leaves unknown totals, not zeroes",
    async (failure) => {
        const activity = await createAdoActivityReader(
            async (organization, path) => {
                if (failure === "offset" && path.includes("/pullRequests?"))
                    return response(path.replace(/\$skip=\d+/, "$skip=0"));
                if (failure === "comment" && path.includes("/1/threads"))
                    throw new Error("Synthetic access failure");
                if (failure === "continuation" && path.includes("/builds"))
                    return {
                        data: { value: [] },
                        continuationToken: "repeated",
                    };
                return read(organization, path);
            },
        )(config, now);
        expect(activity.partial).toBe(true);
        expect(activity.errors.join(" ")).toContain(
            failure === "comment" ? "Synthetic access failure" : "repeated",
        );
        expect(activity.days.every((day) => day.count === null)).toBe(true);
    },
);

test("caches independent dashboards, invalidates a changed source scope, and retains known events on partial reads", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-ado-history-"));
    try {
        let currentConfig = config;
        let account = await adoIdentityKey(read, config);
        const fetch = vi.fn(async () =>
            createAdoActivityReader(read)(currentConfig),
        );
        const cache = createAdoActivityCache(
            (id) => join(directory, id + ".json"),
            () => Promise.resolve({ config: currentConfig }),
            fetch,
            () => Promise.resolve(account),
        );
        const [first, concurrent] = await Promise.all([
            cache("one"),
            cache("one"),
        ]);
        expect(first).toBe(concurrent);
        expect(fetch).toHaveBeenCalledTimes(1);
        await cache("one");
        expect(fetch).toHaveBeenCalledTimes(1);
        currentConfig = {
            projects: [{ ...config.projects[0], repository: "another" }],
        };
        expect(adoScopeKey(config)).not.toBe(adoScopeKey(currentConfig));
        await cache("one");
        expect(fetch).toHaveBeenCalledTimes(2);
        const stored: unknown = JSON.parse(
            await readFile(
                join(directory, "one.json.ado-activity.json"),
                "utf8",
            ),
        );
        expect(adoActivitySchema.parse(stored).scopeKey).toBe(
            adoScopeKey(currentConfig),
        );
        currentConfig = config;
        await writeFile(
            join(directory, "one.json.ado-activity.json"),
            JSON.stringify({
                ...first,
                observedAt: new Date(Date.now() - 3_600_001).toISOString(),
            }),
        );
        fetch.mockResolvedValueOnce({
            ...first,
            partial: true,
            errors: ["Synthetic history unavailable"],
            days: first.days.map((day) => ({
                ...day,
                count: null,
                events: [],
            })),
        });
        const partial = await cache("one");
        expect(partial.stale).toBe(true);
        expect(partial.days[0].events).toEqual(first.days[0].events);
        expect(partial.days[0].count).toBeNull();
        account = "another-account";
        fetch.mockResolvedValueOnce({
            ...first,
            identityKey: account,
            partial: true,
            errors: ["Synthetic partial history for another account"],
            days: first.days.map((day) => ({
                ...day,
                count: null,
                events: [],
            })),
        });
        const switched = await cache("one");
        expect(switched.stale).toBeUndefined();
        expect(switched.days.every((day) => day.events.length === 0)).toBe(
            true,
        );
        expect(fetch).toHaveBeenCalledTimes(4);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});
