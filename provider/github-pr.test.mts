import { test } from "vitest";
import assert from "node:assert/strict";
import {
    createGithubReader,
    githubPendingRow,
    githubPrRow,
    githubSessionPrs,
} from "./github-pr.mjs";
import { createGithubProjectFetcher } from "./github-fetch.mjs";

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
const evidence: Record<string, unknown> = {
    get_status: {
        sha: pr.head.sha,
        state: "pending",
        total_count: 0,
        statuses: [],
    },
    get_check_runs: {
        total_count: 1,
        check_runs: [
            {
                id: 1,
                name: "Synthetic build",
                status: "completed",
                conclusion: "success",
            },
        ],
    },
    get_reviews: [
        {
            user: { login: "reviewer" },
            state: "APPROVED",
            commit_id: pr.head.sha,
            submitted_at: "2026-01-02T00:00:00Z",
        },
    ],
    get_review_comments: {
        pageInfo: { hasNextPage: false },
        review_threads: [
            { is_resolved: true, total_count: 3 },
            { is_resolved: false, total_count: 2 },
        ],
    },
};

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
            result(
                tool === "get_me"
                    ? { login: "selected" }
                    : evidence[String(args.method)] || pr,
            ),
        );
    };
    const read = await createGithubReader(source, { call });
    const output = await read(12);
    assert.equal(output.title, pr.title);
    assert.deepEqual(calls.slice(0, 2), [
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
    assert.deepEqual(
        calls.slice(2).map((call) => call.args.method),
        [
            "get_status",
            "get_check_runs",
            "get_reviews",
            "get_review_comments",
            "get",
        ],
    );
    assert.ok(
        calls
            .slice(2)
            .every(
                (call) =>
                    call.args.owner === "example" &&
                    call.args.repo === "repo" &&
                    call.args.pullNumber === 12,
            ),
    );

    const row = githubPrRow(source, { id: 12, sessions: [] }, output);
    assert.equal(row.url, pr.html_url);
    assert.equal(row.checks.build.color, "green");
    assert.equal(row.checks.build.text, "1 check passed");
    assert.equal(row.checks.reviewers.text, "1 approved · 0 changes requested");
    assert.equal(row.checks.comments.text, "2 active comments");
    assert.equal(row.reviewers?.[0]?.name, "reviewer");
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
});

test("GitHub fetch populates supported signals and surfaces partial-read failures", async () => {
    const fetch = createGithubProjectFetcher((tool, args) =>
        Promise.resolve(
            args.method === "get_check_runs"
                ? {
                      isError: true,
                      content: [
                          {
                              type: "text",
                              text: "Checks permission denied",
                          },
                      ],
                  }
                : result(
                      tool === "get_me"
                          ? { login: "selected" }
                          : evidence[String(args.method)] || {
                                ...pr,
                                auto_merge: { enabled_by: "selected" },
                                requested_reviewers: ["reviewer"],
                                body: "![Synthetic preview](https://example.test/preview.png)",
                            },
                  ),
        ),
    );
    const output = await fetch(
        { ...source, prs: [{ id: 12, sessions: [] }] },
        { rows: [] },
        { urls: new Set([pr.html_url]) },
        {},
        new Map(),
    );
    const row = output.rows[0];
    assert.ok(row && typeof row === "object" && "checks" in row);
    const parsed = (await import("../ui/schemas")).rowSchema.parse(row);
    assert.equal(parsed.title, pr.title);
    assert.equal(parsed.checks.build.text, "Unknown");
    assert.equal(parsed.checks.comments.text, "2 active comments");
    assert.equal(parsed.checks.autocomplete.text, "On");
    assert.equal(parsed.checks.requested.text, "Reviewers assigned");
    assert.equal(parsed.checks.screenshots.text, "Present");
    assert.match(
        output.errors.join("\n"),
        /get_check_runs:.*Checks permission denied/,
    );
});

test("GitHub fetch shows only verified same-repository issue links and retains them on failed reads", async () => {
    let failIssue = false;
    const calls: number[] = [];
    const fetch = createGithubProjectFetcher((tool, args) => {
        if (tool === "issue_read") {
            const id = Number(args.issue_number);
            calls.push(id);
            if (failIssue)
                return Promise.resolve({
                    isError: true,
                    content: [{ type: "text", text: "private raw error" }],
                });
            if (id === 7)
                return Promise.resolve(
                    result({
                        issue: {
                            number: 7,
                            html_url: "https://github.com/example/repo/pull/7",
                            title: "Another PR",
                            state: "open",
                        },
                    }),
                );
            return Promise.resolve(
                result({
                    issue: {
                        number: id,
                        html_url: `https://github.com/example/repo/issues/${String(id)}`,
                        title: `Issue ${String(id)}`,
                        state: "open",
                        closed_by_pull_requests: {
                            total_count: 1,
                            references: [
                                {
                                    url:
                                        id === 4
                                            ? pr.html_url
                                            : "https://github.com/example/repo/pull/99",
                                },
                            ],
                        },
                    },
                }),
            );
        }
        return Promise.resolve(
            result(
                tool === "get_me"
                    ? { login: "selected" }
                    : evidence[String(args.method)] || {
                          ...pr,
                          body: "Fixes https://github.com/example/repo/issues/4, mentions example/repo#5, other/repo#6 and #7.",
                      },
            ),
        );
    });
    const config = { ...source, prs: [{ id: 12, sessions: [] }] };
    const selection = { urls: new Set([pr.html_url]) };
    const first = await fetch(config, { rows: [] }, selection, {}, new Map());
    const parsed = (await import("../ui/schemas")).rowSchema.parse(
        first.rows[0],
    );
    assert.deepEqual(parsed.workItemIds, [4]);
    assert.deepEqual(calls, [4, 5, 7]);
    assert.equal(first.workItems[0].title, "Issue 4");
    assert.deepEqual(first.errors, []);
    failIssue = true;
    const next = await fetch(config, first, selection, {}, new Map());
    assert.equal(next.workItems[0].stale, true);
    assert.deepEqual(
        (await import("../ui/schemas")).rowSchema.parse(next.rows[0])
            .workItemIds,
        [4],
    );
    assert.match(next.errors.join(" "), /issue links could not be read/i);
    assert.doesNotMatch(next.errors.join(" "), /private raw error/);
});

test("GitHub rejects evidence when the PR head changes during reads", async () => {
    let gets = 0;
    const reader = await createGithubReader(source, {
        call: (tool, args) =>
            Promise.resolve(
                result(
                    tool === "get_me"
                        ? { login: "selected" }
                        : args.method === "get"
                          ? {
                                ...pr,
                                head: {
                                    sha: (++gets === 1 ? "a" : "b").repeat(40),
                                },
                            }
                          : evidence[String(args.method)],
                ),
            ),
    });
    await assert.rejects(reader(12), /head changed during evidence reads/);
});

test("a throttled signal read stops further GitHub calls", async () => {
    const methods: unknown[] = [];
    const reader = await createGithubReader(source, {
        call: (tool, args) => {
            methods.push(args.method || tool);
            return Promise.resolve(
                tool === "get_me"
                    ? result({ login: "selected" })
                    : args.method === "get"
                      ? result(pr)
                      : {
                            isError: true,
                            content: [
                                { type: "text", text: "429 rate limited" },
                            ],
                        },
            );
        },
    });
    await assert.rejects(reader(12), /cooldown/);
    assert.deepEqual(methods, ["get_me", "get", "get_status"]);
});
test("malformed and mismatched GitHub metadata fails validation", async () => {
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
    await assert.rejects(read(12), /cooldown/);
    assert.equal(cooldowns.at(-1), 1_300_000);
});
