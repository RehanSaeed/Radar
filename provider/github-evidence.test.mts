import { expect, test } from "vitest";
import { readGithubEvidence } from "./github-evidence.mjs";
import { parseGithubPullRequest } from "../ui/github-pr-schema";

const pr = parseGithubPullRequest({
    number: 12,
    html_url: "https://github.com/example/repo/pull/12",
    title: "Synthetic change",
    state: "open",
    draft: false,
    merged: false,
    auto_merge: null,
    requested_reviewers: [],
    head: { sha: "a".repeat(40) },
    base: { repo: { full_name: "example/repo" } },
});
const args = { owner: "example", repo: "repo", pullNumber: 12 };
const read = (overrides: Record<string, unknown> = {}, pullRequest = pr) =>
    readGithubEvidence(
        (_tool, input) =>
            Promise.resolve(
                (
                    {
                        get_status: {
                            sha: pullRequest.head.sha,
                            state: "success",
                            total_count: 1,
                            statuses: [{ context: "build", state: "success" }],
                        },
                        get_check_runs: { total_count: 0, check_runs: [] },
                        get_reviews: [],
                        get_review_comments: {
                            pageInfo: { hasNextPage: false },
                            review_threads: [],
                        },
                        ...overrides,
                    } as Record<string, unknown>
                )[String(input.method)],
            ),
        args,
        pullRequest,
    );

test("unknown outstanding GitHub reviewers are not reported as absent", async () => {
    const incomplete = { ...pr };
    delete incomplete.requested_reviewers;
    const result = await read({}, incomplete);
    expect(result.checks.requested).toMatchObject({
        color: "gray",
        text: "Unknown",
    });
    expect(result.details.reviewRequestsKnown).toBe(false);
});

test.each([
    ["failure", "red", "Checks failing"],
    ["pending", "amber", "Checks pending"],
    ["unexpected", "gray", "Unknown"],
])(
    "GitHub %s commit status is not reported as passing",
    async (state, color, text) => {
        const result = await read({
            get_status: {
                sha: pr.head.sha,
                state,
                total_count: 1,
                statuses: [{ context: "build", state }],
            },
        });
        expect(result.checks.build).toMatchObject({ color, text });
    },
);

test("GitHub truncated and wrong-head checks cannot establish passing evidence", async () => {
    const partial = await read({
        get_check_runs: {
            total_count: 2,
            check_runs: [
                {
                    id: 1,
                    name: "build",
                    status: "completed",
                    conclusion: "success",
                },
            ],
        },
    });
    expect(partial.checks.build).toMatchObject({
        color: "amber",
        text: "Partial checks",
    });
    const older = await read({
        get_status: {
            sha: "b".repeat(40),
            state: "success",
            total_count: 1,
            statuses: [{ context: "build", state: "success" }],
        },
    });
    expect(older.checks.build).toMatchObject({
        color: "gray",
        text: "Head changed",
    });
});

test("GitHub reviews use latest verdicts and do not count older-head approvals", async () => {
    const review = {
        user: { login: "reviewer" },
        state: "APPROVED",
        commit_id: pr.head.sha,
        submitted_at: "2026-01-01",
    };
    const result = await read({
        get_reviews: [
            review,
            {
                ...review,
                state: "CHANGES_REQUESTED",
                submitted_at: "2026-01-02",
            },
            { ...review, user: { login: "older" }, commit_id: "b".repeat(40) },
            { ...review, user: { login: "approved" } },
        ],
    });
    expect(result.checks.reviewers).toMatchObject({
        color: "red",
        text: "1 approved · 1 changes requested",
    });
    expect(
        result.reviewers.find((item) => item.name === "older")?.verdict,
    ).toBe("Approved an older revision");
    expect(result.checks.autocomplete.text).toBe("Off");
});

test("empty, partial and malformed thread evidence remain distinct", async () => {
    expect((await read()).checks.comments).toMatchObject({
        color: "green",
        text: "0 active comments",
    });
    const partial = await read({
        get_review_comments: {
            pageInfo: { hasNextPage: true },
            review_threads: [],
        },
    });
    expect(partial.checks.comments).toMatchObject({
        color: "gray",
        text: "0 active comments (partial)",
    });
    const invalid = await read({ get_review_comments: { unexpected: true } });
    expect(invalid.checks.comments).toMatchObject({
        color: "gray",
        text: "Unknown",
    });
    expect(invalid.errors.join()).toContain("get_review_comments");
});

test("build square links to a uniquely identified current check, otherwise PR checks", async () => {
    const check = {
        id: 26,
        name: "Actions job",
        status: "completed",
        conclusion: "failure",
        html_url: "https://github.com/example/repo/actions/runs/99/job/26",
    };
    const getCheck = (run: typeof check, total_count = 1) => ({
        total_count,
        check_runs: [run],
    });
    const one = await read({ get_check_runs: getCheck(check) });
    expect(one.checks.build.url).toBe(check.html_url);
    const fallback = "https://github.com/example/repo/pull/12/checks";
    for (const html_url of [
        "https://evil.example/example/repo/actions/runs/99/job/26",
        "https://github.com/example/repo/actions/runs/99/job/27",
        "https://github.com/example/repo/pull/12/checks",
        "",
    ]) {
        const result = await read({
            get_check_runs: getCheck({ ...check, html_url }),
        });
        expect(result.checks.build.url).toBe(fallback);
    }
    const partial = await read({ get_check_runs: getCheck(check, 2) });
    expect(partial.checks.build.url).toBe(fallback);
    const multiple = await read({
        get_check_runs: {
            total_count: 2,
            check_runs: [check, { ...check, id: 27 }],
        },
    });
    expect(multiple.checks.build.url).toBe(fallback);
    const wrongHead = await read({
        get_status: {
            sha: "b".repeat(40),
            state: "success",
            total_count: 0,
            statuses: [],
        },
        get_check_runs: getCheck(check),
    });
    expect(wrongHead.checks.build.url).toBe(fallback);
});
