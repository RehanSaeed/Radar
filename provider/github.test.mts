import { test } from "vitest";
import assert from "node:assert/strict";
import { readGithubActivity } from "./github.mjs";

test("GitHub contribution requests are organization-scoped and duplicate accounts are not counted twice", async () => {
    const seen = [];
    const result = await readGithubActivity(
        { COPILOT_GH_ACCOUNT_github_2E_com_test: "test-placeholder" },
        (query) => {
            seen.push(query);
            if (query.includes("organization(login:"))
                return Promise.resolve({
                    org0: {
                        id: "verified-org",
                        login: "microsoft",
                        url: "https://github.com/microsoft",
                    },
                });
            assert.match(
                query,
                /contributionsCollection\(organizationID:"verified-org"\)/,
            );
            return Promise.resolve({
                viewer: {
                    login: "same-account",
                    url: "https://github.com/same-account",
                    org0: {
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
    assert.equal(result.sources.length, 1);
    assert.equal(result.sources[0].days[0].count, 2);
    assert.equal(seen.length, 3);
});
test("unavailable GitHub credentials produce a failure rather than a zero-contribution fallback", async () => {
    await assert.rejects(
        readGithubActivity({}, (query) => {
            if (query.includes("organization(login:"))
                return Promise.resolve({
                    org0: {
                        id: "org",
                        login: "microsoft",
                        url: "https://github.com/microsoft",
                    },
                });
            return Promise.reject(Error("Sign in required"));
        }),
        /Sign in required/,
    );
});
test("malformed GitHub responses are rejected", async () => {
    await assert.rejects(
        readGithubActivity({}, () => Promise.resolve({ org0: { id: 5 } })),
    );
});
