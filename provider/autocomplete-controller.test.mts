import { expect, test } from "vitest";
import { createAutocompleteController } from "./autocomplete-controller.mjs";

test("serializes updates and persists the verified state after a fresh load", async () => {
    let release: () => void = () => {
        throw new Error("Missing test release.");
    };
    let started: () => void = () => {
        throw new Error("Missing test notification.");
    };
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });

    const writeStarted = new Promise<void>((resolve) => {
        started = resolve;
    });
    let enabled = false;
    let reads = 0;
    let saved: unknown;
    const request = {
        url: "https://example.test/pr/1",
        enabled: true,
        expectedEnabled: false,
        expectedHead: "abc",
    };
    const snapshot = {
        rows: [
            {
                id: 1,
                url: request.url,
                scope: {
                    organization: "example",
                    project: "project",
                    repository: "repo",
                },
                checks: {},
                evidence: {},
            },
        ],
    };
    const setAutocomplete = createAutocompleteController(
        async (name) => {
            if (name === "repo_pull_request_write") {
                started();
                await gate;
                enabled = true;
                return {};
            }
            return {
                pullRequestId: 1,
                status: "Active",
                lastMergeSourceCommit: { commitId: "abc" },
                autoCompleteSetBy: enabled
                    ? { displayName: "Synthetic" }
                    : null,
            };
        },
        () => {
            reads++;
            return Promise.resolve(structuredClone(snapshot));
        },
        (_id, result) => {
            saved = result;
            return Promise.resolve();
        },
        new Map(),
        new Set(),
    );
    const first = setAutocomplete("dashboard", request);
    await writeStarted;
    await expect(setAutocomplete("dashboard", request)).rejects.toThrow(
        "already pending",
    );
    release();
    await expect(first).resolves.toEqual({ enabled: true, verified: true });
    expect(reads).toBe(2);
    expect(saved).toMatchObject({
        rows: [
            {
                evidence: { autoCompleteBy: "Synthetic" },
                checks: { autocomplete: { color: "green" } },
            },
        ],
    });
});

test("never sends GitHub auto-merge requests to Azure DevOps", async () => {
    let calls = 0;
    const url = "https://github.com/example/repo/pull/1";
    const controller = createAutocompleteController(
        () => {
            calls++;
            return Promise.resolve({});
        },
        () =>
            Promise.resolve({
                rows: [
                    {
                        id: 1,
                        url,
                        scope: {
                            provider: "github",
                            organization: "example",
                            project: "repo",
                            repository: "repo",
                        },
                        checks: {},
                    },
                ],
            }),
        () => Promise.resolve(),
        new Map(),
        new Set(),
    );
    await expect(
        controller("dashboard", {
            url,
            enabled: true,
            expectedEnabled: false,
            expectedHead: "abc",
        }),
    ).rejects.toThrow("Change GitHub auto-merge on GitHub");
    expect(calls).toBe(0);
});
