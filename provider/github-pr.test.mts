import { test } from "vitest";
import assert from "node:assert/strict";
import {
    createGithubReader,
    githubPendingRow,
    githubPrRow,
    githubSessionPrs,
} from "./github-pr.mjs";

const source = {
    account: "selected",
    organization: "example",
    repository: "repo",
};
const pr = {
    number: 12,
    html_url: "https://github.com/example/repo/pull/12",
    title: "Synthetic change",
    state: "open",
    draft: false,
    merged: false,
    mergeable_state: "unknown",
    head: { sha: "a".repeat(40) },
    base: { repo: { full_name: "example/repo" } },
};
const result = (data: unknown) => ({ structuredContent: data });

test("discovery is limited to native PR associations in the selected repository", () => {
    const items = [
        {
            type: "session",
            id: "one",
            app_url: "ghapp://sessions/one",
            created_pr_repo: "EXAMPLE/repo",
            created_pr_number: 12,
        },
        {
            type: "session",
            id: "two",
            app_url: "ghapp://sessions/two",
            created_pr_repo: "other/repo",
            created_pr_number: 12,
        },
        {
            type: "chat",
            id: "three",
            app_url: "ghapp://sessions/three",
            created_pr_repo: "example/repo",
            created_pr_number: 12,
        },
        {
            type: "session",
            id: "four",
            app_url: "ghapp://sessions/four",
            created_pr_repo: "example/repo",
            created_pr_number: 0,
        },
        {
            type: "session",
            id: "five",
            app_url: "ghapp://sessions/five",
            created_pr_repo: "example/repo",
            created_pr_number: 13,
            is_my_copilot: true,
        },
    ];
    assert.deepEqual(
        githubSessionPrs(source, items, "self").map((item) => [
            item.id,
            item.sessions.map((session) => session.id),
        ]),
        [[12, ["one"]]],
    );
    assert.deepEqual(githubSessionPrs(source, items, "one"), []);
    assert.deepEqual(
        githubSessionPrs(source, [{ unexpected: true }, null], "self"),
        [],
    );
});

test("the selected MCP account is verified and PR metadata is validated", async () => {
    const calls: { tool: string; args: Record<string, unknown> }[] = [];
    const call = (tool: string, args: Record<string, unknown>) => {
        calls.push({ tool, args });
        return Promise.resolve(
            result(tool === "get_me" ? { login: "selected" } : pr),
        );
    };
    const read = await createGithubReader(source, { call });
    const output = await read(12);
    assert.equal(output.title, pr.title);
    assert.deepEqual(calls, [
        { tool: "get_me", args: {} },
        {
            tool: "pull_request_read",
            args: {
                method: "get",
                owner: "example",
                repo: "repo",
                pullNumber: 12,
            },
        },
    ]);

    const row = githubPrRow(source, { id: 12, sessions: [] }, output);
    assert.equal(row.url, pr.html_url);
    assert.equal(row.checks.build.color, "gray");
    assert.equal(row.mergeStatus, "Unknown");
    assert.equal(row.scope.account, "selected");
    const pending = githubPendingRow(
        source,
        { id: 12, sessions: [] },
        "Waiting",
    );
    assert.equal("observedAt" in pending, false);
    assert.match(pending.checks.build.detail || "", /have not been read/);

    await assert.rejects(
        createGithubReader(source, {
            call: () => Promise.resolve(result({ login: "other" })),
        }),
        /different account/,
    );
    const wrong = await createGithubReader(source, {
        call: (tool) =>
            Promise.resolve(
                result(
                    tool === "get_me"
                        ? { login: "selected" }
                        : { ...pr, number: 13 },
                ),
            ),
    });
    await assert.rejects(wrong(12), /unexpected pull request/);
    for (const invalid of [
        { ...pr, draft: "false" },
        { ...pr, state: "merged" },
        { ...pr, html_url: "not a URL" },
        { ...pr, head: { sha: "not-a-commit" } },
        { ...pr, head: { sha: "a".repeat(39) } },
        { ...pr, head: { sha: "a".repeat(65) } },
    ]) {
        const malformed = await createGithubReader(source, {
            call: (tool) =>
                Promise.resolve(
                    result(tool === "get_me" ? { login: "selected" } : invalid),
                ),
        });
        await assert.rejects(malformed(12), /invalid pull request data/);
    }
    await assert.rejects(
        createGithubReader(source, {
            call: () =>
                Promise.resolve({
                    isError: true,
                    content: [{ type: "text", text: "Permission denied" }],
                }),
        }),
        /Permission denied/,
    );
});

test("one verified account is reused across selected repositories", async () => {
    let viewers = 0;
    const clients = new Map();
    const call = (tool: string, args: Record<string, unknown>) => {
        if (tool === "get_me") {
            viewers++;
            return Promise.resolve(result({ login: "selected" }));
        }
        return Promise.resolve(
            result(
                args.repo === "other"
                    ? {
                          ...pr,
                          html_url: "https://github.com/example/other/pull/12",
                          base: { repo: { full_name: "example/other" } },
                      }
                    : pr,
            ),
        );
    };
    const first = await createGithubReader(source, { call, clients });
    const second = await createGithubReader(
        { ...source, repository: "other" },
        { call, clients },
    );
    await first(12);
    await second(12);
    assert.equal(viewers, 1);
});

test("GitHub throttling establishes account cooldowns and honors server guidance", async () => {
    const now = () => 1_000_000;
    const cooldowns: number[] = [];
    const throttle = {
        isError: true,
        content: [
            {
                type: "text",
                text: "GitHub API rate limit exceeded. Retry after 2m30s.",
            },
        ],
    };
    await assert.rejects(
        createGithubReader(source, {
            call: () => Promise.resolve(throttle),
            now,
            onCooldown: (until) => cooldowns.push(until),
        }),
        (error: unknown) =>
            error instanceof Error &&
            "retryAt" in error &&
            error.retryAt === 1_150_000,
    );
    assert.equal(cooldowns[0], 1_150_000);

    await assert.rejects(
        createGithubReader(source, {
            call: () => Promise.reject(new Error("429 throttled")),
            now,
        }),
        (error: unknown) =>
            error instanceof Error &&
            "retryAt" in error &&
            error.retryAt === 1_060_000,
    );
    const headerError = Object.assign(new Error("Rate limited"), {
        headers: { "retry-after": "90", "x-ratelimit-remaining": "0" },
    });
    await assert.rejects(
        createGithubReader(source, {
            call: () => Promise.reject(headerError),
            now,
            onCooldown: (until) => cooldowns.push(until),
        }),
        (error: unknown) =>
            error instanceof Error &&
            "retryAt" in error &&
            error.retryAt === 1_090_000,
    );

    const read = await createGithubReader(source, {
        call: (tool) =>
            Promise.resolve(
                tool === "get_me"
                    ? result({ login: "selected" })
                    : {
                          ...result(pr),
                          _meta: {
                              headers: {
                                  "x-ratelimit-remaining": "0",
                                  "x-ratelimit-reset": "1300",
                              },
                          },
                      },
            ),
        now,
        onCooldown: (until) => cooldowns.push(until),
    });
    await read(12);
    assert.equal(cooldowns.at(-1), 1_300_000);
});
