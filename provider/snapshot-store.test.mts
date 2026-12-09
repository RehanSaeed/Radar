import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { writeJsonAtomically } from "./persistence.mjs";
import { createSnapshotStore } from "./snapshot-store.mjs";

test("restores explicitly stale rows and work items from last-known data", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-store-"));
    try {
        const path = join(directory, "dashboard.json");
        const store = createSnapshotStore(
            () => path,
            () => directory,
            new Map(),
        );
        const config = {
            organization: "example",
            workItemIds: [10],
        };
        const row = {
            url: "https://example.test/pr/1",
            title: "Synthetic PR",
            status: "Active",
            lastAttemptedAt: "2026-01-01T00:00:00Z",
            sessions: [
                { id: "last-known-chat", url: "https://copilot.test/last" },
            ],
            checks: {
                build: { color: "green", text: "Passed", detail: "Passed" },
            },
            observedAt: "2026-01-01T00:00:00Z",
            workItemIds: [10],
            scope: { organization: "example" },
        };
        await store.save("dashboard", {
            config,
            rows: [row],
            workItems: [{ id: 10, scope: { organization: "example" } }],
            errors: [],
            updatedAt: "2026-01-01T00:00:00Z",
        });
        await store.save("dashboard", {
            config,
            rows: [
                {
                    ...row,
                    status: "Unavailable",
                    stale: true,
                    lastAttemptedAt: "2026-01-02T00:00:00Z",
                    sessions: [
                        {
                            id: "current-chat",
                            url: "https://copilot.test/current",
                        },
                    ],
                    checks: {},
                },
            ],
            workItems: [],
            errors: [],
            updatedAt: "2026-01-02T00:00:00Z",
        });
        const loaded = await store.load("dashboard");
        expect(loaded.rows).toMatchObject([
            {
                title: "Synthetic PR",
                status: "Active",
                lastAttemptedAt: "2026-01-02T00:00:00Z",
                sessions: [
                    {
                        id: "current-chat",
                        url: "https://copilot.test/current",
                    },
                ],
                stale: true,
                checks: { build: { color: "green", stale: true } },
            },
        ]);
        expect(loaded.workItems).toMatchObject([{ id: 10, stale: true }]);
        expect(loaded.errors).toContain(
            "Latest work-item read failed; showing clearly marked last-known metadata until Azure DevOps recovers.",
        );
    } finally {
        await rm(directory, { recursive: true });
    }
});

test("loads scoped preferences, presence and cooldown while rejecting invalid state", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-store-"));
    try {
        const path = join(directory, "dashboard.json");
        const backoff = new Map<string, number>();
        const store = createSnapshotStore(
            () => path,
            () => directory,
            backoff,
        );
        const url = "https://example.test/pr/1";
        const until = Date.now() + 60000;
        await writeJsonAtomically(path, {
            config: { organization: "Example" },
            rows: [{ url, checks: {} }],
            workItems: [],
            errors: [],
            discoveryObservedAt: "2026-01-01T12:00:00Z",
            discoveryStale: true,
            sprintsObservedAt: "2026-01-01T11:00:00Z",
        });

        await writeJsonAtomically(path + ".cooldown.json", { until });
        await writeJsonAtomically(path + ".preferences.json", {
            autoRefreshEnabled: false,
        });
        await writeJsonAtomically(path + ".presence.json", {
            [url]: {
                status: "required",
                text: "Synthetic observation",
                observedAt: new Date().toISOString(),
            },
        });
        const loaded = await store.load("dashboard");
        expect(loaded).toMatchObject({
            discoveryObservedAt: "2026-01-01T12:00:00Z",
            discoveryStale: true,
            sprintsObservedAt: "2026-01-01T11:00:00Z",
        });
        expect(backoff.get("example")).toBe(until);
        expect(loaded.autoRefreshEnabled).toBe(false);
        expect(loaded.rows).toMatchObject([
            { checks: { presence: { color: "red", stale: false } } },
        ]);
        await writeJsonAtomically(path, { rows: "invalid" });
        await expect(store.load("dashboard")).rejects.toThrow();
    } finally {
        await rm(directory, { recursive: true });
    }
});

test("does not report a work-item failure when only a PR is unavailable", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-store-"));
    try {
        const path = join(directory, "dashboard.json");
        const store = createSnapshotStore(
            () => path,
            () => directory,
            new Map(),
        );
        const config = { organization: "example", workItemIds: [10] };
        const item = {
            id: 10,
            scope: { organization: "example" },
            stale: false,
            observedAt: "2026-01-02T00:00:00Z",
        };
        await store.save("dashboard", {
            config,
            rows: [],
            workItems: [item],
            errors: [],
        });
        await store.save("dashboard", {
            config,
            rows: [
                {
                    url: "https://example.test/pr/1",
                    status: "Unavailable",
                    workItemIds: [10],
                    scope: { organization: "example" },
                },
            ],
            workItems: [item],
            errors: ["PR #1: Unavailable"],
        });
        await expect(store.load("dashboard")).resolves.toMatchObject({
            workItems: [item],
            errors: ["PR #1: Unavailable"],
        });
    } finally {
        await rm(directory, { recursive: true });
    }
});

test("keeps GitHub backup rows isolated by account and retains account cooldowns", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-store-"));
    try {
        const path = join(directory, "dashboard.json");
        const store = createSnapshotStore(
            () => path,
            () => directory,
            new Map(),
        );
        const url = "https://github.com/example/repo/pull/1";
        const row = (account: string, title: string) => ({
            id: 1,
            url,
            title,
            status: "Open",
            scope: {
                provider: "github",
                account,
                organization: "example",
                repository: "repo",
            },
            checks: {},
            sessions: [],
        });
        await store.save("dashboard", {
            config: { title: "Test", prs: [], workItemIds: [] },
            rows: [row("account-a", "Account A")],
            workItems: [],
            errors: [],
            updatedAt: "2026-01-01T00:00:00Z",
        });
        await store.save("dashboard", {
            config: { title: "Test", prs: [], workItemIds: [] },
            rows: [row("account-b", "Account B")],
            workItems: [],
            errors: [],
            githubCooldowns: { "account-a": 4102444800000 },
            updatedAt: "2026-01-02T00:00:00Z",
        });
        await store.save("dashboard", {
            config: { title: "Test", prs: [], workItemIds: [] },
            rows: [
                {
                    ...row("account-a", "Unavailable"),
                    status: "Unavailable",
                    stale: true,
                },
            ],
            workItems: [],
            errors: [],
            githubCooldowns: { "account-a": 4102444800000 },
            updatedAt: "2026-01-03T00:00:00Z",
        });

        await expect(store.load("dashboard")).resolves.toMatchObject({
            rows: [{ title: "Account A", scope: { account: "account-a" } }],
            githubCooldowns: { "account-a": 4102444800000 },
        });
    } finally {
        await rm(directory, { recursive: true });
    }
});

test("does not recover work items from GitHub source backups", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-store-"));
    try {
        const path = join(directory, "dashboard.json");
        const store = createSnapshotStore(
            () => path,
            () => directory,
            new Map(),
        );
        const config = {
            title: "Test",
            projects: [
                {
                    provider: "github",
                    organization: "example",
                    workItemIds: [10],
                },
                {
                    provider: "azure-devops",
                    organization: "example",
                    workItemIds: [],
                },
            ],
        };
        await store.save("dashboard", {
            config,
            rows: [],
            workItems: [{ id: 10, scope: { organization: "example" } }],
            errors: [],
            updatedAt: "2026-01-01T00:00:00Z",
        });
        await store.save("dashboard", {
            config,
            rows: [],
            workItems: [],
            errors: [],
            updatedAt: "2026-01-02T00:00:00Z",
        });

        await expect(store.load("dashboard")).resolves.toMatchObject({
            workItems: [],
        });
    } finally {
        await rm(directory, { recursive: true });
    }
});
