import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import {
    adoScopeKey,
    adoIdentityKey,
    createAdoActivityCache,
    createAdoActivityReader,
} from "./ado-activity.mjs";
import { adoActivitySchema } from "./calendar.mjs";

const config = {
    projects: [
        { organization: "synthetic", project: "project", repository: "repo" },
    ],
};
const now = new Date("2026-12-08T12:00:00Z");
const own = { uniqueName: "self@example.test", displayName: "Self" };
const other = { uniqueName: "other@example.test", displayName: "Other" };
const pr = (id: number, creationDate = "2025-12-07T01:00:00Z") => ({
    pullRequestId: id,
    creationDate,
    createdBy: id === 101 ? own : other,
});
const comment = (id: number, author: unknown = own) => ({
    id,
    author,
    content: "Synthetic comment",
    publishedDate: "2025-12-07T02:00:00Z",
});
const response = (tool: string, args: Record<string, unknown>): unknown => {
    expect(args.orgName).toBe("synthetic");
    if (tool === "repo_repository") return { id: "repo-id" };
    if (tool === "repo_pull_request" && args.top === 1) return [pr(101)];
    if (tool === "repo_pull_request") {
        expect(args).toMatchObject({
            action: "list",
            status: "All",
            repositoryId: "repo-id",
        });
        if (args.iAmReviewer) return [pr(1), pr(500, "2025-01-01T00:00:00Z")];
        expect(args.createdByMe).toBe(true);
        return args.skip === 0
            ? Array.from({ length: 100 }, (_, index) => pr(index + 1))
            : [pr(101)];
    }
    if (tool === "repo_pull_request_thread") {
        expect(args.pullRequestId).not.toBe(500);
        return [
            {
                id: 1,
                comments: [
                    comment(1),
                    comment(2, other),
                    comment(5, `Self <${own.uniqueName.toUpperCase()}>`),
                    { ...comment(3), commentType: "system" },
                    { ...comment(4), isDeleted: true },
                ],
            },
        ];
    }
    throw new Error(`Unexpected synthetic request: ${tool}`);
};
const read = (tool: string, args: Record<string, unknown>) =>
    Promise.resolve(response(tool, args));

test("reads own PR and comment activity through the MCP across the displayed year", async () => {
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
    expect(activity.days[0].count).toBe(203);
    expect(
        activity.days[0].events.filter((event) => event.kind === "PR opened"),
    ).toHaveLength(1);
    expect(
        activity.days[0].events.filter((event) => event.kind === "Comment"),
    ).toHaveLength(202);
    expect(activity.days.at(-1)?.count).toBe(0);
    expect(adoActivitySchema.parse(activity)).toEqual(activity);
});

test.each(["comment", "identity"])(
    "failed %s coverage leaves unknown totals, not zeroes",
    async (failure) => {
        const activity = await createAdoActivityReader((tool, args) => {
            if (failure === "comment" && tool === "repo_pull_request_thread")
                return Promise.reject(new Error("Synthetic access failure"));
            if (failure === "identity" && args.top === 1)
                return Promise.resolve([]);
            return read(tool, args);
        })(config, now);
        expect(activity.partial).toBe(true);
        expect(activity.errors.join(" ")).toContain(
            failure === "comment"
                ? "Synthetic access failure"
                : "does not expose the signed-in user",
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
