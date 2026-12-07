import { test } from "vitest";
import assert from "node:assert/strict";
import {
    createRequestScheduler,
    prUrl,
    refreshProjectSelection,
} from "./requests.mjs";

test("GitHub refresh selection uses GitHub URLs", () => {
    const project = {
        provider: "github",
        organization: "example",
        project: "repo",
        repository: "repo",
        prs: [{ id: 7 }],
    };
    const url = "https://github.com/example/repo/pull/7";
    assert.equal(prUrl(project, 7), url);
    assert.deepEqual(
        [...refreshProjectSelection([project], {}, true).urls],
        [url],
    );
});

test("same-organization calls are serialized and spaced across concurrent consumers", async () => {
    let time = 0,
        active = 0;
    const starts: number[] = [],
        scheduler = createRequestScheduler(new Map(), {
            now: () => time,
            pause: (ms) => {
                time += ms;
                return Promise.resolve();
            },
        });
    await Promise.all(
        [1, 2, 3].map(() =>
            scheduler.run("Office", async () => {
                assert.equal(active++, 0);
                starts.push(time);
                await Promise.resolve();
                active--;
            }),
        ),
    );
    assert.deepEqual(starts, [0, 2000, 4000]);
});
test("throttling blocks queued requests and leaves room after server Retry-After", async () => {
    let time = 0,
        calls = 0;
    const backoff = new Map<string, number>(),
        scheduler = createRequestScheduler(backoff, {
            now: () => time,
            pause: (ms) => {
                time += ms;
                return Promise.resolve();
            },
        });
    const results = await Promise.allSettled([
        scheduler.run("Office", () => {
            calls++;
            scheduler.observe("Office", { headers: { "Retry-After": "720" } });
        }),
        scheduler.run("office", () => {
            calls++;
        }),
    ]);
    assert.equal(results[1].status, "rejected");
    assert.equal(calls, 1);
    assert.equal(backoff.get("office"), 750000);
    time = 720000;
    await assert.rejects(
        scheduler.run("office", () => {}),
        /cooldown/,
    );
    time = 750000;
    await scheduler.run("office", () => {
        calls++;
    });
    assert.equal(calls, 2);
});
test("short textual cooldowns get a five-minute floor and ordinary errors do not poison the queue", async () => {
    let time = 0;
    const backoff = new Map<string, number>(),
        scheduler = createRequestScheduler(backoff, {
            now: () => time,
            pause: (ms) => {
                time += ms;
                return Promise.resolve();
            },
        });
    await assert.rejects(
        scheduler.run("office", () => {
            throw Error("Read failed");
        }),
        /Read failed/,
    );
    assert.equal(await scheduler.run("office", () => "recovered"), "recovered");
    scheduler.observe("office", {
        content: [
            { type: "text", text: "Rate limited. Retry after 152 seconds." },
        ],
    });
    assert.equal(backoff.get("office"), time + 300000);
});
test("successful PR data discussing throttling cannot create a cooldown", () => {
    const backoff = new Map<string, number>(),
        scheduler = createRequestScheduler(backoff);
    scheduler.observe("office", {
        content: [
            {
                type: "text",
                text: JSON.stringify({
                    comments: [
                        {
                            content:
                                "Investigating HTTP 429 throttling; retry after 720 seconds.",
                        },
                    ],
                }),
            },
        ],
    });
    scheduler.observe("office", {
        structuredContent: { title: "Handle rate limits" },
        content: [{ type: "text", text: "Handle rate limits" }],
    });
    assert.equal(backoff.size, 0);
    scheduler.observe("office", {
        isError: true,
        content: [
            {
                type: "text",
                text: JSON.stringify({
                    message: "TF400733: request throttled",
                }),
            },
        ],
    });
    assert.ok((backoff.get("office") ?? 0) > Date.now());
});
test("Retry-After gets a bounded safety margin and zero does not invent a pause", async () => {
    let time = 0;
    const backoff = new Map<string, number>(),
        scheduler = createRequestScheduler(backoff, {
            now: () => time,
            pause: (ms) => {
                time += ms;
                return Promise.resolve();
            },
        });
    scheduler.observe("office", { headers: { "Retry-After": "0" } });
    assert.equal(backoff.size, 0);
    scheduler.observe("office", { headers: { "Retry-After": "12" } });
    assert.equal(backoff.get("office"), 13200);
    await assert.rejects(
        scheduler.run("office", () => "too early"),
        /cooldown/,
    );
    time = 12000;
    await assert.rejects(
        scheduler.run("office", () => "too early"),
        /cooldown/,
    );
    time = 13200;
    assert.equal(await scheduler.run("office", () => "allowed"), "allowed");
});
