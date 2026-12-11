import { expect, test, vi } from "vitest";
import * as z from "zod/mini";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRefreshController } from "./refresh-controller.mjs";
import { createProjectFetcher } from "./project-fetch.mjs";
import { createSnapshotStore } from "./snapshot-store.mjs";
import { groupChatPrs } from "./groups.mjs";
import { prUrl } from "./requests.mjs";

test("records successful discovery and sprint observations without advancing them on cache hits or failed reads", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
    try {
        let current: unknown = {
            config: {
                title: "Synthetic",
                organization: "synthetic",
                project: "project",
                repository: "repo",
                prs: [],
                workItemIds: [],
            },
            rows: [],
            workItems: [],
        };
        let fail = false;
        const refresh = createRefreshController(
            () => Promise.resolve(current),
            (_id, data) => {
                current = data;
                return Promise.resolve();
            },
            () => Promise.resolve({ rows: [], workItems: [], errors: [] }),
            () =>
                fail
                    ? Promise.reject(new Error("Discovery unavailable"))
                    : Promise.resolve([]),
            new Map(),
            new Set(),
            new Map(),
            undefined,
            undefined,
            undefined,
            (_source, errors) => {
                if (fail) errors.push("Sprint unavailable");
                return Promise.resolve([]);
            },
        );
        const observation = new Date().toISOString();
        expect(await refresh("test", true)).toMatchObject({
            discoveryObservedAt: observation,
            discoveryStale: false,
            sprintsObservedAt: observation,
        });
        vi.setSystemTime(Date.now() + 120_000);
        fail = true;
        expect(await refresh("test")).toMatchObject({
            discoveryObservedAt: observation,
            discoveryStale: true,
            sprintsObservedAt: observation,
        });
        vi.setSystemTime(Date.now() + 600_000);
        const failed = await refresh("test", true);
        expect(failed).toMatchObject({
            discoveryObservedAt: observation,
            discoveryStale: true,
            sprintErrors: ["Sprint unavailable"],
        });
        expect(failed).toMatchObject({ sprintsObservedAt: undefined });
    } finally {
        vi.useRealTimers();
    }
});

test("keeps sprint permission failures separate from the regular refresh across work-item refresh intervals", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
    try {
        let current: unknown = {
            config: {
                title: "Synthetic",
                organization: "synthetic",
                project: "project",
                repository: "repo",
                prs: [],
                workItemIds: [1],
            },
            rows: [],
            workItems: [],
        };
        const readSprints = vi.fn((_source: unknown, errors: string[]) => {
            errors.push("Sprint information requires Azure sign-in.");
            return Promise.resolve([]);
        });
        const refresh = createRefreshController(
            () => Promise.resolve(current),
            (_id, data) => {
                current = data;
                return Promise.resolve();
            },
            () => Promise.resolve({ rows: [], workItems: [], errors: [] }),
            () => Promise.resolve([]),
            new Map(),
            new Set(),
            new Map(),
            undefined,
            undefined,
            undefined,
            readSprints,
        );
        const expected = {
            errors: [],
            sprintErrors: ["Sprint information requires Azure sign-in."],
            sprints: [],
        };
        expect(await refresh("test", true)).toMatchObject(expected);
        vi.setSystemTime(Date.now() + 120000);
        expect(await refresh("test")).toMatchObject(expected);
        expect(readSprints).toHaveBeenCalledExactlyOnceWith(
            { organization: "synthetic", project: "project" },
            expected.sprintErrors,
        );
    } finally {
        vi.useRealTimers();
    }
});

test("recovers a failed first read after disconnect and retains completed history outside active cards", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T12:00:00Z"));
    try {
        const config = {
            title: "Synthetic",
            organization: "example",
            project: "11111111-1111-4111-8111-111111111111",
            repository: "22222222-2222-4222-8222-222222222222",
            prs: [
                {
                    id: 1,
                    sessions: [{ id: "chat", url: "ghapp://session/chat" }],
                },
            ],
            workItemIds: [],
        };
        let current: unknown = { config, rows: [], workItems: [] };
        let available = true;
        let fails = true;
        let reads = 0;
        const groups = [
            {
                id: "group",
                name: "Synthetic",
                kind: "Coordinator",
                chats: [{ id: "chat", url: "ghapp://session/chat" }],
            },
        ];
        const refresh = createRefreshController(
            () => Promise.resolve(current),
            (_id, data) => {
                current = data;
                return Promise.resolve();
            },
            createProjectFetcher(
                (tool) => {
                    if (tool === "pipelines_build")
                        return Promise.resolve({ items: [] });
                    if (tool !== "repo_pull_request")
                        return Promise.resolve([]);
                    reads++;
                    return fails
                        ? Promise.reject(new Error("Connection closed"))
                        : Promise.resolve({
                              pullRequestId: 1,
                              title: "Finished work",
                              status: "Completed",
                          });
                },
                () => Promise.resolve([]),
            ),
            () => Promise.resolve(groups),
            new Map(),
            new Set(),
            new Map(),
            undefined,
            undefined,
            () =>
                Promise.resolve([
                    {
                        provider: "azureDevops",
                        available,
                        errors: available ? [] : ["Server not connected"],
                    },
                ]),
        );
        const result = z.looseObject({
            rows: z.array(
                z.looseObject({
                    url: z.string(),
                    status: z.string(),
                    sessions: z.array(z.looseObject({ id: z.string() })),
                }),
            ),
        });
        const first = result.parse(await refresh("dashboard", true));
        expect(first.rows[0]).toMatchObject({
            title: "Unable to read PR",
            stale: true,
            lastAttemptedAt: new Date().toISOString(),
        });
        expect(first.rows[0].observedAt).toBeUndefined();
        expect(groupChatPrs(groups, first.rows)[0].prs).toHaveLength(1);
        available = false;
        vi.setSystemTime(Date.now() + 60000);
        const disconnected = result.parse(await refresh("dashboard"));
        expect(reads).toBe(1);
        expect(disconnected.rows[0].lastAttemptedAt).toBe(
            first.rows[0].lastAttemptedAt,
        );
        expect(disconnected.rows[0].observedAt).toBeUndefined();
        available = true;
        fails = false;
        vi.setSystemTime(Date.now() + 60000);
        const recovered = result.parse(await refresh("dashboard"));
        expect(reads).toBe(2);
        expect(recovered.errors).toEqual([]);
        expect(recovered.rows[0]).toMatchObject({
            url: prUrl(config, 1),
            status: "Completed",
            observedAt: new Date().toISOString(),
        });
        expect(recovered.rows[0].stale).toBeUndefined();
        expect(recovered.rows[0].refreshError).toBeUndefined();
        expect(groupChatPrs(groups, recovered.rows)[0].prs).toEqual([]);
        expect(recovered.rows).toHaveLength(1);
        expect(current).toMatchObject({ rows: [{ status: "Completed" }] });
    } finally {
        vi.useRealTimers();
    }
});

test("reports connector failures without treating unlinked chats as discovery errors", async () => {
    let current: unknown = {
        config: { title: "Radar", prs: [], workItemIds: [] },
        rows: [],
        errors: [],
    };
    const checked: string[][] = [];
    const refresh = createRefreshController(
        () => Promise.resolve(current),
        (_id, data) => {
            current = data;
            return Promise.resolve();
        },
        createProjectFetcher(
            () => Promise.reject(new Error("No guessed PR reads allowed")),
            () =>
                Promise.reject(new Error("No guessed work item reads allowed")),
        ),
        () =>
            Promise.resolve([
                {
                    id: "group",
                    name: "Synthetic group",
                    kind: "Coordinator",
                    chats: [
                        {
                            id: "unresolved",
                            url: "ghapp://sessions/unresolved",
                        },
                    ],
                },
            ]),
        new Map(),
        new Set(),
        new Map(),
        undefined,
        undefined,
        (providers) => {
            checked.push(providers);
            return Promise.resolve([
                {
                    provider: "azureDevops",
                    errors: ["synthetic MCP tool discovery failed"],
                },
            ]);
        },
    );
    const refreshed = await refresh("default", true);
    expect(refreshed).toMatchObject({
        rows: [],
        errors: ["synthetic MCP tool discovery failed"],
    });
    expect(current).toMatchObject({
        errors: ["synthetic MCP tool discovery failed"],
    });
    expect(checked).toEqual([["azureDevops", "github"]]);
});

test("keeps successfully discovered unlinked chats visible without an error", async () => {
    let current: unknown = {
        config: { title: "Radar", prs: [], workItemIds: [] },
        rows: [],
        errors: [],
    };
    const group = {
        id: "group",
        name: "Synthetic group",
        kind: "Coordinator",
        chats: [{ id: "unlinked" }],
    };
    const refresh = createRefreshController(
        () => Promise.resolve(current),
        (_id, data) => {
            current = data;
            return Promise.resolve();
        },
        () => Promise.resolve({ rows: [], workItems: [], errors: [] }),
        () => Promise.resolve([group]),
        new Map(),
        new Set(),
        new Map(),
    );
    expect(await refresh("default", true)).toMatchObject({
        rows: [],
        groups: [group],
        errors: [],
    });
});

test("coalesces concurrent refreshes and retains discovery errors", async () => {
    let release: () => void = () => {
        throw new Error("Missing test release.");
    };
    let started: () => void = () => {
        throw new Error("Missing test notification.");
    };
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const began = new Promise<void>((resolve) => {
        started = resolve;
    });
    let reads = 0;
    let writes = 0;
    let fetches = 0;
    let state: unknown = {
        config: {
            title: "Synthetic",
            organization: "example",
            project: "project",
            repository: "repo",
            prs: [{ id: 1 }],
            workItemIds: [],
        },
        rows: [],
        errors: [],
        updatedAt: null,
    };
    const pending = new Map<string, Promise<unknown>>();
    const refresh = createRefreshController(
        () => {
            reads++;
            return Promise.resolve(state);
        },
        (_id, data) => {
            writes++;
            state = data;
            return Promise.resolve();
        },
        async () => {
            fetches++;
            started();
            await gate;
            return {
                rows: [{ url: "https://example.test/pr/1", sessions: [] }],
                workItems: [],
                errors: [],
            };
        },
        () => Promise.reject(new Error("Discovery unavailable")),
        pending,
        new Set(),
        new Map(),
    );
    const first = refresh("dashboard");
    await began;
    const second = refresh("dashboard");
    release();
    const [left, right] = await Promise.all([first, second]);
    expect(left).toEqual(right);
    expect(fetches).toBe(1);
    expect(writes).toBe(1);
    expect(reads).toBe(2);
    expect(left).toMatchObject({
        rows: [{ url: "https://example.test/pr/1" }],
        errors: ["Copilot group discovery: Discovery unavailable"],
    });
    expect(pending.size).toBe(0);
});

test("discards a refresh started before an identity change and refreshes again", async () => {
    let release: () => void = () => {
        throw new Error("Missing test release.");
    };
    let started: () => void = () => {
        throw new Error("Missing test notification.");
    };
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const began = new Promise<void>((resolve) => {
        started = resolve;
    });
    let state: unknown = {
        config: {
            title: "Synthetic",
            organization: "example",
            project: "project",
            repository: "repo",
            prs: [{ id: 1 }],
            workItemIds: [],
        },
        rows: [],
        errors: [],
        updatedAt: null,
    };
    const saved: unknown[] = [];
    let identity = "cli";
    let identityChangedAt = 0;
    const fetchProject = vi.fn(async () => {
        const reader = identity;
        if (reader === "cli") {
            started();
            await gate;
        }
        return {
            rows: [
                {
                    url: "https://example.test/pr/1",
                    sessions: [],
                    status: reader,
                },
            ],
            workItems: [],
            errors: [],
        };
    });
    const pending = new Map<string, Promise<unknown>>();
    const refresh = createRefreshController(
        () => Promise.resolve(state),
        (_id, data) => {
            saved.push(data);
            state = data;
            return Promise.resolve();
        },
        fetchProject,
        () => Promise.resolve([]),
        pending,
        new Set(),
        new Map(),
        undefined,
        undefined,
        undefined,
        undefined,
        () => identityChangedAt,
    );
    const old = refresh("dashboard", true);
    await began;
    identity = "microsoft";
    identityChangedAt = Date.now();
    const current = refresh("dashboard", true);
    release();
    expect(await old).toMatchObject({ rows: [] });
    expect(await current).toMatchObject({
        rows: [{ status: "microsoft" }],
    });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ rows: [{ status: "microsoft" }] });
    expect(fetchProject).toHaveBeenCalledTimes(2);
    expect(pending.size).toBe(0);
    identity = "signed-out";
    identityChangedAt = Date.now() + 1;
    expect(await refresh("dashboard", true)).toMatchObject({
        rows: [{ status: "signed-out" }],
    });
});

test("respects disabled auto-refresh and cooldown without contacting providers", async () => {
    let current: Record<string, unknown> = {
        config: { title: "Synthetic", prs: [], workItemIds: [] },
        rows: [],
        errors: [],
        autoRefreshEnabled: false,
    };
    const refresh = createRefreshController(
        () => Promise.resolve(current),
        () => Promise.reject(new Error("Unexpected save")),
        () => Promise.reject(new Error("Unexpected read")),
        () => Promise.reject(new Error("Unexpected discovery")),
        new Map(),
        new Set(),
        new Map(),
    );
    expect(await refresh("dashboard")).toMatchObject({
        autoRefreshEnabled: false,
    });
    current = { ...current, nextRefreshAt: Date.now() + 60000 };
    expect(await refresh("dashboard", true)).toMatchObject({
        errors: [expect.stringContaining("requested a cooldown")],
    });
});

test("resolves GitHub PRs from native discovery and forwards them to the injected fetcher", async () => {
    let current: unknown = {
        config: {
            title: "Synthetic",
            projects: ["repo", "repo-2"].map((repository) => ({
                title: "Synthetic source",
                provider: "github",
                account: "copilot-user",
                organization: "example",
                repository,
                prs: [],
                workItemIds: [],
            })),
        },
        rows: [],
        workItems: [],
        errors: [],
        updatedAt: null,
    };
    const clientMaps: Map<string, unknown>[] = [];
    const refresh = createRefreshController(
        () => Promise.resolve(current),
        (_id, data) => {
            current = data;
            return Promise.resolve();
        },
        () => Promise.reject(new Error("ADO fetcher should not run")),
        () => Promise.reject(new Error("Legacy discovery should not run")),
        new Map(),
        new Set(),
        new Map(),
        {
            sessionPrs: (project, items) => {
                expect(project).toMatchObject({
                    provider: "github",
                    organization: "example",
                });
                expect(items).toEqual([{ id: "session-1" }]);
                const source = z.parse(
                    z.looseObject({ repository: z.string() }),
                    project,
                );
                const id = source.repository === "repo" ? 12 : 13;
                return [
                    {
                        id,
                        sessions: [
                            {
                                id: "session-1",
                                url: "https://copilot.test/session/1",
                            },
                        ],
                    },
                ];
            },
            fetchProject: (
                project,
                _previous,
                selection,
                cooldowns,
                clients,
            ) => {
                const source = z.parse(
                    z.looseObject({
                        repository: z.string(),
                        prs: z.array(z.looseObject({ id: z.number() })),
                    }),
                    project,
                );
                const id = source.repository === "repo" ? 12 : 13;
                const url = `https://github.com/example/${source.repository}/pull/${String(id)}`;
                expect(source.prs).toMatchObject([{ id }]);
                expect(selection.urls.has(url)).toBe(true);
                cooldowns["copilot-user"] = Date.now() + 50000;
                clientMaps.push(clients);
                return Promise.resolve({
                    rows: [
                        {
                            id,
                            url,
                            sessions: [
                                {
                                    id: "session-1",
                                    url: "https://copilot.test/session/1",
                                },
                            ],
                            scope: {
                                provider: "github",
                                account: "copilot-user",
                                organization: "example",
                                repository: source.repository,
                            },
                        },
                    ],
                    workItems: [],
                    errors: [],
                });
            },
        },
        () =>
            Promise.resolve({
                groups: [],
                items: [{ id: "session-1" }],
            }),
    );

    const refreshed = await refresh("dashboard", true);
    expect(refreshed).toMatchObject({
        rows: [{ id: 12 }, { id: 13 }],
        errors: [],
    });
    expect(
        z.parse(
            z.looseObject({
                githubCooldowns: z.record(z.string(), z.number()),
            }),
            refreshed,
        ).githubCooldowns["copilot-user"],
    ).toBeGreaterThan(Date.now());
    expect(clientMaps).toHaveLength(2);
    expect(clientMaps[0]).toBe(clientMaps[1]);
});

test("keeps last-known GitHub associations scoped to the selected account on discovery failure", async () => {
    const url = "https://github.com/example/repo/pull/12";
    const rows = ["account-a", "account-b"].map((account) => ({
        id: 12,
        url,
        title: account,
        status: "Open",
        sessions: [
            {
                id: `${account}-session`,
                url: `https://copilot.test/${account}`,
            },
        ],
        scope: {
            provider: "github",
            account,
            organization: "example",
            repository: "repo",
        },
    }));
    let current: unknown = {
        config: {
            title: "Synthetic",
            provider: "github",
            account: "account-a",
            organization: "example",
            repository: "repo",
            prs: [],
            workItemIds: [],
        },
        rows,
        workItems: [],
        errors: [],
        updatedAt: null,
    };
    const refresh = createRefreshController(
        () => Promise.resolve(current),
        (_id, data) => {
            current = data;
            return Promise.resolve();
        },
        () => Promise.resolve({ rows: [], workItems: [], errors: [] }),
        () => Promise.resolve([]),
        new Map(),
        new Set(),
        new Map(),
        {
            sessionPrs: () => [],
            fetchProject: () =>
                Promise.reject(
                    new Error("Must not fetch after discovery failure"),
                ),
        },
        () => Promise.reject(new Error("Synthetic discovery failure")),
    );

    await expect(refresh("dashboard", true)).resolves.toMatchObject({
        rows: [
            {
                id: 12,
                title: "account-a",
                scope: { account: "account-a" },
                stale: true,
            },
        ],
        errors: ["Copilot group discovery: Synthetic discovery failure"],
    });
});

test("keeps last-known Azure DevOps data without raw tool errors when its MCP is unavailable", async () => {
    const scope = {
        provider: "azure-devops",
        organization: "example",
        project: "project",
        repository: "repo",
    };
    let current: unknown = {
        config: {
            title: "Synthetic",
            organization: "example",
            project: "project",
            repository: "repo",
            prs: [{ id: 1, sessions: [{ id: "chat", url: "ghapp://chat" }] }],
            workItemIds: [7],
        },
        rows: [
            {
                id: 1,
                url: "https://example.test/pr/1",
                title: "Cached PR",
                sessions: [],
                scope,
            },
        ],
        workItems: [
            {
                id: 7,
                url: "https://example.test/wi/7",
                scope: { organization: "example", project: "project" },
            },
            {
                id: 8,
                url: "https://example.test/wi/8",
                scope: { organization: "other", project: "project" },
            },
            {
                id: 9,
                url: "https://github.com/example/project/issues/9",
                scope: {
                    provider: "github",
                    organization: "example",
                    project: "project",
                    repository: "project",
                },
            },
        ],
        errors: [],
        updatedAt: null,
    };
    const unavailable =
        "azure-devops MCP tool discovery failed: Server not connected.";
    const refresh = createRefreshController(
        () => Promise.resolve(current),
        (_id, data) => {
            current = data;
            return Promise.resolve();
        },
        createProjectFetcher(
            () => Promise.reject(new Error("Tool not found on azure-devops")),
            () => Promise.reject(new Error("Tool not found on azure-devops")),
        ),
        () => Promise.resolve([]),
        new Map(),
        new Set(),
        new Map(),
        undefined,
        undefined,
        () =>
            Promise.resolve([
                {
                    provider: "azureDevops",
                    available: false,
                    errors: [unavailable],
                },
            ]),
    );
    await expect(refresh("dashboard", true)).resolves.toMatchObject({
        rows: [
            {
                id: 1,
                title: "Cached PR",
                stale: true,
                sessions: [{ id: "chat" }],
            },
        ],
        workItems: [{ id: 7, stale: true }],
        errors: [unavailable],
    });
});

test("refreshes and persists a configured synthetic PR through the typed provider", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-refresh-"));
    try {
        const path = join(directory, "dashboard.json");
        const backoff = new Map<string, number>();
        const store = createSnapshotStore(
            () => path,
            () => directory,
            backoff,
        );
        await store.save("dashboard", {
            config: {
                title: "Synthetic",
                organization: "example",
                project: "project",
                repository: "repo",
                prs: [{ id: 1 }],
                workItemIds: [],
            },
            rows: [],
            workItems: [],
            errors: [],
            updatedAt: null,
        });
        const fetchProject = createProjectFetcher(
            (name) =>
                Promise.resolve(
                    name === "repo_repository"
                        ? {
                              id: "11111111-1111-4111-8111-111111111111",
                              name: "repo",
                              projectReference: {
                                  id: "22222222-2222-4222-8222-222222222222",
                                  name: "project",
                              },
                          }
                        : name === "repo_pull_request"
                          ? {
                                pullRequestId: 1,
                                title: "Synthetic PR",
                                status: "Active",
                            }
                          : name === "pipelines_build"
                            ? { items: [] }
                            : [],
                ),
            () => Promise.resolve([]),
        );
        const refresh = createRefreshController(
            store.load,
            store.save,
            fetchProject,
            () => Promise.resolve([]),
            new Map(),
            new Set(),
            backoff,
        );
        await expect(refresh("dashboard", true)).resolves.toMatchObject({
            rows: [{ id: 1, title: "Synthetic PR", status: "Active" }],
            errors: [],
        });
        expect(await store.load("dashboard")).toMatchObject({
            rows: [{ id: 1, title: "Synthetic PR", status: "Active" }],
        });
    } finally {
        await rm(directory, { recursive: true });
    }
});
