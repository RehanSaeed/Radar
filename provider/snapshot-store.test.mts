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
            rows: [{ ...row, status: "Unavailable", stale: true, checks: {} }],
            workItems: [],
            errors: [],
            updatedAt: "2026-01-02T00:00:00Z",
        });
        const loaded = await store.load("dashboard");
        expect(loaded.rows).toMatchObject([
            {
                title: "Synthetic PR",
                status: "Active",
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
