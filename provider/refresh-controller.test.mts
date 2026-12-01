import { expect, test } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRefreshController } from "./refresh-controller.mjs";
import { createProjectFetcher } from "./project-fetch.mjs";
import { createSnapshotStore } from "./snapshot-store.mjs";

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
                    name === "repo_pull_request"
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
