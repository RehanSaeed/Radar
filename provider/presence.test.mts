import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "vitest";
import { createPresenceRecorder } from "./presence.mjs";

test("records presence only for configured PRs and preserves earlier observations", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-presence-"));
    try {
        const path = join(directory, "dashboard.json");
        const urls = ["https://example.test/pr/1", "https://example.test/pr/2"];
        const record = createPresenceRecorder(
            () => path,
            () => Promise.resolve({ rows: urls.map((url) => ({ url })) }),
            () => new Error("Unknown PR"),
        );
        await expect(
            record("dashboard", {
                url: "https://example.test/pr/3",
                status: "required",
                text: "Synthetic",
            }),
        ).rejects.toThrow("Unknown PR");
        await record("dashboard", {
            url: urls[0],
            status: "required",
            text: "First",
        });
        await record("dashboard", {
            url: urls[1],
            status: "verified",
            text: "Second",
        });
        expect(
            JSON.parse(await readFile(path + ".presence.json", "utf8")),
        ).toMatchObject({
            [urls[0]]: { status: "required", text: "First" },
            [urls[1]]: { status: "verified", text: "Second" },
        });
    } finally {
        await rm(directory, { recursive: true });
    }
});
