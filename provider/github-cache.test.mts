import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createGithubActivityCache } from "./github-cache.mjs";

test("reuses recent activity without another GitHub read", async () => {
    let reads = 0;
    const activity = {
        scope: "account",
        observedAt: new Date().toISOString(),
        sources: [],
    };
    const cached = createGithubActivityCache(
        () => "unused",
        () => "unused",
        () => Promise.resolve({ githubActivity: activity }),
        () => {
            reads++;
            return Promise.resolve({});
        },
    );
    expect(await cached("default")).toEqual(activity);
    expect(reads).toBe(0);
});

test("replaces a recent legacy organization-scoped cache", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "radar-github-test-"));
    try {
        const path = join(workspace, "radar-dashboards", "default.json");
        const activity = {
            scope: "account",
            observedAt: new Date().toISOString(),
            sources: [],
        };
        const cached = createGithubActivityCache(
            () => path,
            () => workspace,
            () =>
                Promise.resolve({
                    githubActivity: {
                        observedAt: activity.observedAt,
                        sources: [],
                    },
                }),
            () => Promise.resolve(activity),
        );
        expect(await cached("default")).toEqual(activity);
        expect(
            JSON.parse(await readFile(path + ".github-activity.json", "utf8")),
        ).toEqual(activity);
    } finally {
        await rm(workspace, { recursive: true, force: true });
    }
});

test("writes a fresh synthetic activity snapshot to the workspace", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "radar-github-test-"));
    try {
        const activity = { observedAt: "2026-01-01", sources: [] };
        const path = join(workspace, "radar-dashboards", "default.json");
        const cached = createGithubActivityCache(
            () => path,
            () => workspace,
            () => Promise.resolve({}),
            () => Promise.resolve(activity),
        );
        expect(await cached("default")).toEqual(activity);
        expect(
            JSON.parse(await readFile(path + ".github-activity.json", "utf8")),
        ).toEqual(activity);
    } finally {
        await rm(workspace, { recursive: true, force: true });
    }
});
