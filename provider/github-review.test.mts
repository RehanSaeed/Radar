import { test } from "vitest";
import assert from "node:assert/strict";
import { row, snapshot } from "../ui/test/fixtures";
import {
    createGithubReviewRequester,
    githubReviewTargetKey,
    githubReviewUnavailableReason,
    prepareGithubReviewRequest,
} from "./github-review.mjs";

const source = {
    account: "selected",
    organization: "example",
    repository: "repo",
};
const pullUrl = "https://github.com/example/repo/pull/42";
const head = "a".repeat(40);
const tools = [
    { name: "get_me" },
    { name: "pull_request_read" },
    { name: "request_copilot_review" },
];
const pullRequest = {
    number: 42,
    html_url: pullUrl,
    title: "Synthetic change",
    state: "open",
    draft: false,
    merged: false,
    mergeable_state: "clean",
    requested_reviewers: [],
    head: { sha: head },
    base: { repo: { full_name: "example/repo" } },
};
const reviewRow = row({
    id: 42,
    url: pullUrl,
    head,
    scope: {
        provider: "github",
        account: source.account,
        organization: source.organization,
        project: source.repository,
        repository: source.repository,
    },
    checks: {
        ...row().checks,
        requested: { color: "amber", text: "No user requests" },
    },
    evidence: { reviewers: [], reviewRequestsKnown: true },
});
const requestInput = {
    prUrl: pullUrl,
    expectedHead: head,
    requestId: "11111111-1111-1111-1111-111111111111",
};
const result = (data: unknown) => ({ structuredContent: data });

test("prepares a request only for a fresh, selected GitHub PR", () => {
    const prepared = prepareGithubReviewRequest(
        snapshot({ rows: [reviewRow] }),
        requestInput,
    );
    assert.deepEqual(prepared.source, source);
    assert.deepEqual(prepared.request, requestInput);
    assert.match(
        githubReviewUnavailableReason(reviewRow, false),
        /does not expose/,
    );
    assert.match(
        githubReviewUnavailableReason(
            {
                ...reviewRow,
                evidence: {
                    reviewers: [{ name: "Copilot" }],
                    reviewRequestsKnown: true,
                },
            },
            true,
        ),
        /already requested/,
    );
    const incomplete = {
        ...reviewRow,
        evidence: { reviewers: [], reviewRequestsKnown: false },
    };
    assert.match(
        githubReviewUnavailableReason(incomplete, true),
        /verify outstanding/,
    );
    assert.throws(
        () =>
            prepareGithubReviewRequest(
                snapshot({ rows: [incomplete] }),
                requestInput,
            ),
        /verify outstanding/,
    );
});

test("checks capabilities, selected account and accessible current PR before a one-shot request", async () => {
    const calls: { tool: string; args: Record<string, unknown> }[] = [];
    const requester = createGithubReviewRequester(
        (tool, args) => {
            calls.push({ tool, args });
            if (tool === "get_me")
                return Promise.resolve(
                    result({
                        login: "selected",
                        url: "https://github.com/selected",
                    }),
                );
            if (tool === "pull_request_read")
                return Promise.resolve(result(pullRequest));
            return Promise.resolve(result({ submitted: true }));
        },
        () => Promise.resolve({ tools }),
    );

    assert.equal(await requester.available(), true);
    assert.deepEqual(await requester(source, requestInput), {
        status: "submitted",
    });
    assert.deepEqual(calls, [
        { tool: "get_me", args: {} },
        {
            tool: "pull_request_read",
            args: {
                method: "get",
                owner: "example",
                repo: "repo",
                pullNumber: 42,
            },
        },
        {
            tool: "request_copilot_review",
            args: { owner: "example", repo: "repo", pullNumber: 42 },
        },
    ]);
    await assert.rejects(
        requester(source, {
            ...requestInput,
            requestId: "22222222-2222-2222-2222-222222222222",
        }),
        /already attempted/,
    );
    assert.equal(calls.length, 3);
    requester.reset(["selected/example/repo/" + pullUrl]);
});

test("does not mutate when capability, account, repository access or PR head is unverified", async () => {
    const missingCapability = createGithubReviewRequester(
        () => Promise.reject(new Error("Must not call an unavailable tool.")),
        () => Promise.resolve({ tools: tools.slice(0, 2) }),
    );
    assert.equal(await missingCapability.available(), false);
    await assert.rejects(
        missingCapability(source, requestInput),
        /missing required review tools/,
    );

    for (const scenario of [
        {
            name: "different account",
            call: (tool: string) =>
                Promise.resolve(
                    result(
                        tool === "get_me"
                            ? { login: "another-account" }
                            : pullRequest,
                    ),
                ),
            message: /different account/,
        },
        {
            name: "inaccessible PR",
            call: (tool: string) =>
                tool === "pull_request_read"
                    ? Promise.reject(new Error("Repository access denied."))
                    : Promise.resolve(result({ login: "selected" })),
            message: /access denied/,
        },
        {
            name: "changed PR head",
            call: (tool: string) =>
                Promise.resolve(
                    result(
                        tool === "get_me"
                            ? { login: "selected" }
                            : {
                                  ...pullRequest,
                                  head: { sha: "b".repeat(40) },
                              },
                    ),
                ),
            message: /revision changed/,
        },
    ]) {
        const calls: string[] = [];
        const requester = createGithubReviewRequester(
            (tool, args) => {
                calls.push(tool);
                return scenario.call(tool, args);
            },
            () => Promise.resolve({ tools }),
        );
        await assert.rejects(
            requester(source, requestInput),
            scenario.message,
            scenario.name,
        );
        assert.equal(calls.includes("request_copilot_review"), false);
    }
});

test("does not duplicate a Copilot request already recorded by GitHub", async () => {
    const calls: string[] = [];
    const requester = createGithubReviewRequester(
        (tool) => {
            calls.push(tool);
            return Promise.resolve(
                result(
                    tool === "get_me"
                        ? { login: "selected" }
                        : {
                              ...pullRequest,
                              requested_reviewers: [
                                  "copilot-pull-request-reviewer[bot]",
                              ],
                          },
                ),
            );
        },
        () => Promise.resolve({ tools }),
    );
    await assert.rejects(requester(source, requestInput), /already requested/);
    assert.equal(calls.includes("request_copilot_review"), false);
});

test("consumes uncertain sends until that PR has been manually refreshed", async () => {
    let writes = 0;
    const requester = createGithubReviewRequester(
        (tool) => {
            if (tool === "get_me")
                return Promise.resolve(
                    result({
                        login: "selected",
                        url: "https://github.com/selected",
                    }),
                );
            if (tool === "pull_request_read")
                return Promise.resolve(result(pullRequest));
            writes++;
            return Promise.resolve(
                writes === 1
                    ? {
                          isError: true,
                          content: [
                              { type: "text", text: "Connection interrupted." },
                          ],
                      }
                    : result({ status: "submitted" }),
            );
        },
        () => Promise.resolve({ tools }),
    );
    await assert.rejects(requester(source, requestInput), /interrupted/);
    await assert.rejects(
        requester(source, {
            ...requestInput,
            requestId: "22222222-2222-2222-2222-222222222222",
        }),
        /already attempted/,
    );
    assert.equal(writes, 1);
    requester.reset([githubReviewTargetKey(source, pullUrl)]);
    assert.deepEqual(
        await requester(source, {
            ...requestInput,
            requestId: "33333333-3333-3333-3333-333333333333",
        }),
        { status: "submitted" },
    );
    assert.equal(writes, 2);
});
