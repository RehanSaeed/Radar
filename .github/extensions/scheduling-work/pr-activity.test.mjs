import test from "node:test";
import assert from "node:assert/strict";
import { activityRepository, activitySelection, readPrActivity, readRepositories, repositorySearchSelection } from "./pr-activity.mjs";

const now = new Date("2026-11-30T12:00:00Z");
const selection = (overrides = {}) => activitySelection({ repository: "example/project", audience: "mine", months: 3, ...overrides }, now);
const githubPr = (number, overrides = {}) => ({ number, title: "Synthetic " + number, updated_at: "2026-11-30T12:00:00Z", merged_at: "2026-11-29T23:30:00Z", user: { login: "synthetic" }, ...overrides });
const adoPr = (pullRequestId, overrides = {}) => ({ pullRequestId, title: "Synthetic " + pullRequestId, status: "completed", closedDate: "2026-11-29T12:00:00Z", ...overrides });
const adoSelection = (overrides = {}) => selection({ repository: "https://dev.azure.com/example/project/_git/repo", ...overrides });

test("repository discovery validates providers, search lengths and continuation values", () => {
    for (const input of [
        null, { provider: "other", query: "" }, { provider: "github", query: "x".repeat(201) },
        { provider: "ado", query: "", cursor: { page: 0, skip: 0 } },
        { provider: "github", query: "", cursor: { page: 1, skip: 100 } },
        { provider: "ado", query: "", cursor: { page: 1, skip: -1 } },
    ]) assert.throws(() => repositorySearchSelection(input));
});

test("GitHub repository discovery searches the account list, not global public search, with bounded continuation", async () => {
    const calls = [];
    const input = repositorySearchSelection({ provider: "github", query: "target" });
    const run = async args => {
        calls.push(args);
        assert.match(args[1], /^user\/repos\?affiliation=owner,collaborator,organization_member/);
        return Array.from({ length: 100 }, (_, index) => ({ full_name: "example/" + (args[1].endsWith("page=6") && index === 0 ? "target" : "repo" + index) }));
    };
    const first = await readRepositories(input, null, run);
    assert.deepEqual(first, { repositories: [], cursor: { page: 6, skip: 0 } });
    assert.equal(calls.length, 5);
    const next = await readRepositories({ ...input, cursor: first.cursor }, null, run);
    assert.deepEqual(next.repositories, [{ provider: "github", name: "example/target", url: "https://github.com/example/target" }]);
    assert.deepEqual(next.cursor, { page: 7, skip: 0 });
    assert.deepEqual(await readRepositories(input, null, async () => []), { repositories: [], cursor: null });
});

test("ADO repository discovery traverses accessible projects, filters by name and continues within a project", async () => {
    const calls = [];
    const call = async (tool, args) => {
        calls.push([tool, args]);
        if (tool === "core_list_projects") return args.skip === 0 ? [{ name: "Empty" }] : args.skip === 1 ? { value: [{ name: "Project" }] } : [];
        assert.equal(tool, "repo_repository");
        assert.equal(args.repoNameFilter, "repo");
        if (args.project === "Empty") return [];
        return args.skip === 0 ? Array.from({ length: 100 }, (_, index) => ({ name: "repo" + index, webUrl: `https://dev.azure.com/example/Project/_git/repo${index}` })) : [];
    };
    const input = repositorySearchSelection({ provider: "ado", query: "repo" });
    const first = await readRepositories(input, call);
    assert.equal(first.repositories.length, 100);
    assert.equal(first.repositories[0].name, "example/Project/repo0");
    assert.deepEqual(first.cursor, { page: 2, skip: 100 });
    const next = await readRepositories({ ...input, cursor: first.cursor }, call);
    assert.deepEqual(next, { repositories: [], cursor: null });
    assert.ok(calls.some(([tool, args]) => tool === "repo_repository" && args.skip === 100));
});

test("discovery surfaces authentication failures and rejects malformed or unsafe provider responses", async () => {
    const input = repositorySearchSelection({ provider: "github", query: "" });
    await assert.rejects(readRepositories(input, null, async () => { throw new Error("Sign in required"); }), /Sign in required/);
    for (const value of [{ error: "bad response" }, [{}], [{ full_name: "https://example.test/a/b" }]]) {
        await assert.rejects(readRepositories(input, null, async () => value));
    }
    await assert.rejects(readRepositories(repositorySearchSelection({ provider: "ado", query: "" }), async tool => tool === "core_list_projects" ? [{ name: "Project" }] : [{ name: "repo", webUrl: "https://example.test/repo" }]));
});

test("repository selection accepts only supported repository paths and clamps month ends", () => {
    assert.equal(activityRepository("example/repo").url, "https://github.com/example/repo");
    assert.equal(activityRepository("https://example.visualstudio.com/My%20Project/_git/repo").project, "My Project");
    for (const repository of ["https://example.test/repo", "https://github.com/a/b/pull/1", "https://token@github.com/a/b", "https://github.com/a/b?token=secret", "https://github.com/a%2Fb/c", "https://github.com/a/b#fragment"]) assert.throws(() => selection({ repository }));
    assert.equal(selection().start, "2026-08-30");
    assert.equal(activitySelection({ repository: "a/b", audience: "mine", months: 6 }, new Date("2024-08-31")).start, "2024-02-29");
    assert.throws(() => selection({ audience: "team" }), /Mine or All/);
    assert.throws(() => selection({ months: "3" }), /interval/);
});

test("GitHub Mine uses the signed-in identity, merge timestamps, pagination and deduplication", async () => {
    const calls = [];
    const result = await readPrActivity(selection(), null, async args => {
        calls.push(args);
        if (args[1] === "user") return { login: "Synthetic" };
        if (args[1].endsWith("page=1")) return Array.from({ length: 100 }, (_, index) => githubPr(index + 1));
        return [githubPr(1), githubPr(101, { user: { login: "other" } }), githubPr(102, { merged_at: null }), githubPr(103, { merged_at: "2026-08-29T23:59:59Z" }), githubPr(104, { merged_at: "2026-12-01T00:00:00Z" })];
    });
    assert.equal(result.prs.length, 100);
    assert.equal(result.partial, false);
    assert.equal(calls.length, 3);
    assert.equal(result.prs[0].mergedAt, "2026-11-29T23:30:00.000Z");
    assert.equal(result.prs[0].url, "https://github.com/example/project/pull/1");
});

test("GitHub All does not resolve or filter by a personal account and stops only past the update boundary", async () => {
    const result = await readPrActivity(selection({ audience: "all" }), null, async args => {
        assert.notEqual(args[1], "user");
        return [githubPr(1), githubPr(2, { user: { login: "other" } })];
    });
    assert.equal(result.prs.length, 2);
    let reads = 0;
    await readPrActivity(selection({ audience: "all" }), null, async () => {
        reads++;
        return Array.from({ length: 100 }, (_, index) => githubPr(index + 1, { updated_at: "2026-08-01T00:00:00Z", merged_at: "2026-08-01T00:00:00Z" }));
    });
    assert.equal(reads, 1);
});

test("ADO pages through old-created PRs and filters completed dates rather than creation dates", async () => {
    const calls = [];
    const result = await readPrActivity(adoSelection(), async (name, args) => {
        calls.push({ name, args });
        if (!args.skip) return Array.from({ length: 100 }, (_, index) => adoPr(index + 1, { closedDate: "2025-01-01T00:00:00Z" }));
        return [adoPr(101), adoPr(101)];
    });
    assert.equal(result.prs.length, 1);
    assert.equal(result.prs[0].id, 101);
    assert.equal(calls[0].args.createdByMe, true);
    assert.equal(calls[1].args.skip, 100);
    assert.equal(calls[0].args.status, "Completed");
    await readPrActivity(adoSelection({ audience: "all" }), async (_, args) => {
        assert.equal(args.createdByMe, false);
        return [];
    });
});

test("merge timestamps are normalised to UTC before the UI groups dates", async () => {
    const result = await readPrActivity(adoSelection(), async () => [adoPr(1, { closedDate: "2026-11-29T23:30:00-03:00" })]);
    assert.equal(result.prs[0].mergedAt, "2026-11-30T02:30:00.000Z");
});

test("both providers mark capped histories partial and never turn read errors into empty success", async () => {
    const github = await readPrActivity(selection({ audience: "all" }), null, async () => Array.from({ length: 100 }, (_, index) => githubPr(index + 1)));
    const ado = await readPrActivity(adoSelection(), async () => Array.from({ length: 100 }, (_, index) => adoPr(index + 1)));
    assert.equal(github.partial, true);
    assert.equal(ado.partial, true);
    await assert.rejects(readPrActivity(adoSelection(), async () => { throw Error("Sign in required"); }), /Sign in required/);
    await assert.rejects(readPrActivity(selection(), null, async () => ({})), /signed-in account/);
    await assert.rejects(readPrActivity(selection({ audience: "all" }), null, async () => ({ value: [] })), /pull request list/);
    await assert.rejects(readPrActivity(adoSelection(), async () => [adoPr(1, { closedDate: null })]), /invalid merged/);
});
