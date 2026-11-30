import { test } from "vitest";
import assert from "node:assert/strict";
import { createGithubReader, githubPendingRow, githubPrRow, githubSessionPrs } from "./github-pr.mjs";
import { validateConfig } from "./model.mjs";

const source = { provider: "github", title: "Synthetic", account: "selected", organization: "example", repository: "repo", prs: [], workItemIds: [] };
const pr = { number: 12, html_url: "https://github.com/example/repo/pull/12", title: "Synthetic change", state: "open", draft: false, merged: false, mergeable_state: "unknown", head: { sha: "a".repeat(40) }, base: { repo: { full_name: "example/repo" } } };
const result = data => ({ structuredContent: data });

test("discovery uses only selected repositories and native PR associations", () => {
    const items = [
        { type: "session", id: "one", app_url: "ghapp://sessions/one", created_pr_repo: "EXAMPLE/repo", created_pr_number: 12 },
        { type: "session", id: "two", app_url: "ghapp://sessions/two", created_pr_repo: "other/repo", created_pr_number: 12 },
        { type: "chat", id: "three", app_url: "ghapp://sessions/three", created_pr_repo: "example/repo", created_pr_number: 12 },
        { type: "session", id: "four", app_url: "ghapp://sessions/four", created_pr_repo: "example/repo", created_pr_number: 0 },
    ];
    assert.deepEqual(githubSessionPrs(source, items, "self").map(item => [item.id, item.sessions.map(chat => chat.id)]), [[12, ["one"]]]);
    assert.deepEqual(githubSessionPrs(source, items, "one"), []);
    assert.equal(validateConfig(source), source);
    assert.throws(() => validateConfig({ ...source, account: "" }), /Select a GitHub account/);
    assert.throws(() => validateConfig({ title: "x", projects: [source, { ...source, account: "other" }] }), /one GitHub account/);
});

test("selected MCP account is verified and PR metadata is validated", async () => {
    const calls = [];
    const call = async (tool, args) => {
        calls.push([tool, args]);
        return result(tool === "get_me" ? { login: "selected" } : pr);
    };
    const read = await createGithubReader(source, { call });
    const output = await read(12);
    assert.equal(output.title, pr.title);
    assert.deepEqual(calls, [["get_me", {}], ["pull_request_read", { method: "get", owner: "example", repo: "repo", pullNumber: 12 }]]);
    const row = githubPrRow(source, { id: 12, sessions: [] }, output);
    assert.equal(row.checks.build.color, "gray");
    assert.equal(row.mergeStatus, "Unknown");
    const pending = githubPendingRow(source, { id: 12, sessions: [] }, "Waiting");
    assert.equal(pending.observedAt, undefined);
    assert.match(pending.checks.build.detail, /have not been read/);
    await assert.rejects(createGithubReader(source, { call: async () => result({ login: "other" }) }), /different account/);
    const wrong = await createGithubReader(source, { call: async tool => result(tool === "get_me" ? { login: "selected" } : { ...pr, number: 13 }) });
    await assert.rejects(wrong(12), /unexpected pull request/);
    const malformed = await createGithubReader(source, { call: async tool => result(tool === "get_me" ? { login: "selected" } : { ...pr, draft: "false" }) });
    await assert.rejects(malformed(12), /invalid pull request data/);
    await assert.rejects(createGithubReader(source, { call: async () => ({ isError: true, content: [{ type: "text", text: "Permission denied" }] }) }), /Permission denied/);
});

test("one verified MCP account is reused across selected repositories during a refresh", async () => {
    let viewers = 0;
    const clients = new Map();
    const call = async (tool, args) => {
        if (tool === "get_me") { viewers++; return result({ login: "selected" }); }
        return result(args.repo === "other" ? { ...pr, html_url: "https://github.com/example/other/pull/12", base: { repo: { full_name: "example/other" } } } : pr);
    };
    const first = await createGithubReader(source, { call, clients });
    const second = await createGithubReader({ ...source, repository: "other" }, { call, clients });
    await first(12);
    await second(12);
    assert.equal(viewers, 1);
});

test("GitHub MCP throttling establishes account cooldowns and preserves server guidance", async () => {
    const now = () => 1_000_000, cooldowns = [];
    const throttle = { isError: true, content: [{ type: "text", text: "GitHub API rate limit exceeded. Retry after 2m30s." }] };
    await assert.rejects(createGithubReader(source, { call: async () => throttle, now, onCooldown: value => cooldowns.push(value) }), error => error.retryAt === 1_150_000);
    assert.equal(cooldowns[0], 1_150_000);
    await assert.rejects(createGithubReader(source, { call: async () => { throw Error("429 throttled"); }, now }), error => error.retryAt === 1_060_000);
    const read = await createGithubReader(source, { call: async tool => tool === "get_me" ? result({ login: "selected" }) : { ...result(pr), _meta: { headers: { "x-ratelimit-remaining": "0", "x-ratelimit-reset": "1300" } } }, now, onCooldown: value => cooldowns.push(value) });
    await read(12);
    assert.equal(cooldowns.at(-1), 1_300_000);
});
