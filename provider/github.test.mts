import { test } from "vitest";
import assert from "node:assert/strict";
import { readGithubActivity } from "./github.mjs";

test("requests all contributions and deduplicates signed-in accounts", async () => {
    const queries: string[] = [];
    const result = await readGithubActivity(
        { COPILOT_GH_ACCOUNT_github_2E_com_test: "test-placeholder" },
        (query) => {
            queries.push(query);
            return Promise.resolve({
                viewer: {
                    login: "same-account",
                    url: "https://github.com/same-account",
                    contributionsCollection: {
                        restrictedContributionsCount: 0,
                        contributionCalendar: {
                            weeks: [
                                {
                                    contributionDays: [
                                        {
                                            date: "2026-11-26",
                                            contributionCount: 2,
                                        },
                                    ],
                                },
                            ],
                        },
                    },
                },
            });
        },
    );
    assert.equal(result.scope, "account");
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].days[0].count, 2);
    assert.equal(queries.length, 2);
    for (const query of queries) {
        assert.match(query, /contributionsCollection\{/);
        assert.doesNotMatch(query, /organizationID|organization\(login:/);
    }
});

test("unavailable GitHub credentials produce a failure rather than a zero-contribution fallback", async () => {
    await assert.rejects(
        readGithubActivity({}, () => Promise.reject(Error("Sign in required"))),
        /Sign in required/,
    );
});

test("reports a failed account while retaining another account's activity", async () => {
    const result = await readGithubActivity(
        { COPILOT_GH_ACCOUNT_github_2E_com_test: "test-placeholder" },
        (_query, env) =>
            env.GH_TOKEN
                ? Promise.reject(Error("Sign in required"))
                : Promise.resolve({
                      viewer: {
                          login: "synthetic",
                          url: "https://example.test/synthetic",
                          contributionsCollection: {
                              restrictedContributionsCount: 0,
                              contributionCalendar: { weeks: [] },
                          },
                      },
                  }),
    );
    assert.equal(result.sources.length, 1);
    assert.match(result.errors[0], /Sign in required/);
});

test("malformed GitHub responses are rejected", async () => {
    await assert.rejects(
        readGithubActivity({}, () =>
            Promise.resolve({
                viewer: {
                    login: "synthetic",
                    url: "https://example.test",
                    contributionsCollection: {},
                },
            }),
        ),
    );
});
