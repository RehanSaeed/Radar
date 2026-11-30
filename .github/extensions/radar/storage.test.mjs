import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrateDashboardStorage } from "./storage.mjs";

test("legacy dashboard state moves intact once, including sidecars and nested caches", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "radar-storage-"));
    try {
        const legacy = join(workspace, "scheduling-dashboards");
        await mkdir(join(legacy, "avatar-cache"), { recursive: true });
        const files = ["custom-id.json", "custom-id.json.preferences.json", "custom-id.json.last-known.json", join("avatar-cache", "synthetic")];
        for (const file of files) await writeFile(join(legacy, file), "Synthetic " + file);
        await migrateDashboardStorage(workspace);
        await assert.rejects(readFile(join(legacy, "custom-id.json")), { code: "ENOENT" });
        for (const file of files) assert.equal(await readFile(join(workspace, "radar-dashboards", file), "utf8"), "Synthetic " + file);
        await migrateDashboardStorage(workspace);
        assert.deepEqual(await readdir(workspace), ["radar-dashboards"]);
    } finally { await rm(workspace, { recursive: true, force: true }); }
});

test("fresh installs and existing Radar-only state need no migration", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "radar-storage-"));
    try {
        await migrateDashboardStorage(workspace);
        assert.deepEqual(await readdir(workspace), []);
        await mkdir(join(workspace, "radar-dashboards"));
        await writeFile(join(workspace, "radar-dashboards", "default.json"), "Synthetic current state");
        await migrateDashboardStorage(workspace);
        assert.equal(await readFile(join(workspace, "radar-dashboards", "default.json"), "utf8"), "Synthetic current state");
    } finally { await rm(workspace, { recursive: true, force: true }); }
});

test("a migration collision reports the conflict without overwriting either directory", async () => {
    const workspace = await mkdtemp(join(tmpdir(), "radar-storage-"));
    try {
        for (const name of ["scheduling-dashboards", "radar-dashboards"]) {
            await mkdir(join(workspace, name));
            await writeFile(join(workspace, name, "same-id.json"), "Synthetic " + name);
        }
        await assert.rejects(migrateDashboardStorage(workspace), /Both legacy and Radar dashboard directories exist/);
        for (const name of ["scheduling-dashboards", "radar-dashboards"])
            assert.equal(await readFile(join(workspace, name, "same-id.json"), "utf8"), "Synthetic " + name);
    } finally { await rm(workspace, { recursive: true, force: true }); }
});
