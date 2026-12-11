import { test } from "vitest";
import assert from "node:assert/strict";
import { createGithubActivityReader } from "./github.mjs";

const mcp = (value: unknown) =>
    Promise.resolve({
        content: [{ type: "text", text: JSON.stringify(value) }],
    });

const now = new Date("2026-03-04T12:00:00Z");

test("counts PRs opened per day from GitHub MCP search", async () => {
    const calls: [string, Record<string, unknown>][] = [];
    const read = createGithubActivityReader((tool, args) => {
        calls.push([tool, args]);
        if (tool === "get_me")
            return mcp({
                login: "synthetic",
                profile_url: "https://github.com/synthetic",
            });
        return mcp({
            total_count: 2,
            incomplete_results: false,
            items: [
                { created_at: "2026-03-03T10:00:00Z" },
                { created_at: "2026-03-03T11:00:00Z" },
            ],
        });
    });
    const result = await read(now);
    const [source] = result.sources;
    assert.equal(source.login, "synthetic");
    assert.equal(
        source.days.find((day) => day.date === "2026-03-03")?.count,
        2,
    );
    assert.equal(source.days.at(-1)?.date, "2026-03-04");
    assert.equal(source.days.at(-1)?.count, 0);
    assert.deepEqual(result.errors, []);
    assert.match(
        String(calls[1][1].query),
        /^author:synthetic created:\d{4}-\d{2}-\d{2}\.\.2026-03-04$/,
    );
});

test("reports truncated search results as errors", async () => {
    let page = 0;
    const read = createGithubActivityReader((tool) => {
        if (tool === "get_me") return mcp({ login: "busy" });
        page++;
        return mcp({
            total_count: 1500,
            items: Array.from({ length: 100 }, () => ({
                created_at: "2026-03-01T00:00:00Z",
            })),
        });
    });
    const result = await read(now);
    assert.equal(page, 10);
    assert.match(result.errors.join(), /newest 1000 of 1500/);
});

test("propagates MCP failures", async () => {
    const read = createGithubActivityReader(() =>
        Promise.reject(Error("GitHub MCP unavailable")),
    );
    await assert.rejects(read(now), /GitHub MCP unavailable/);
});
