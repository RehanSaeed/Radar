import { test } from "vitest";
import assert from "node:assert/strict";
import { z } from "zod";
import { prUrl, refreshSelection } from "../.github/extensions/radar/model.mjs";
import { createProjectFetcher } from "./project-fetch.mjs";

test("a rotating refresh requests only the selected PR and retains other PRs and cached work items", async () => {
    const calls: { name: string; args: Record<string, unknown> }[] = [];
    let workItemReads = 0;
    const config = {
        organization: "example",
        project: "project",
        repository: "repo",
        prs: [{ id: 1 }, { id: 2 }],
        workItemIds: [10],
    };
    const previous = {
        updatedAt: new Date().toISOString(),
        rows: config.prs.map((pr) => ({
            id: pr.id,
            url: prUrl(config, pr.id),
            observedAt: new Date(Date.now() - pr.id * 60000).toISOString(),
            title: "PR " + String(pr.id),
            workItemIds: [10],
            checks: {},
        })),
        workItems: [{ id: 10, scope: config }],
    };
    const fetchProject = createProjectFetcher(
        (name, args) => {
            calls.push({ name, args });
            if (name === "repo_pull_request")
                return Promise.resolve({
                    pullRequestId: args.pullRequestId,
                    title: "Updated PR",
                    status: "Active",
                    workItemRefs: [{ id: 10 }],
                });
            return Promise.resolve(
                name === "pipelines_build" ? { items: [] } : [],
            );
        },
        () => {
            workItemReads++;
            return Promise.resolve([]);
        },
    );
    const result = z
        .object({
            rows: z.array(
                z.object({
                    observedAt: z.string().optional(),
                    title: z.string(),
                }),
            ),
            workItems: z.array(z.object({ id: z.number() })),
        })
        .parse(
            await fetchProject(
                config,
                previous,
                refreshSelection(config, previous),
            ),
        );
    assert.equal(calls.length, 3);
    assert.equal(
        calls.find((call) => call.name === "repo_pull_request")?.args
            .pullRequestId,
        2,
    );
    assert.equal(workItemReads, 0);
    assert.equal(result.rows.length, 2);
    assert.equal(result.rows[0].observedAt, previous.rows[0].observedAt);
    assert.equal(result.rows[1].title, "Updated PR");
    assert.equal(result.workItems[0].id, 10);
});

test("an unconfigured dashboard performs no connector reads", async () => {
    const fetchProject = createProjectFetcher(
        () => Promise.reject(new Error("Unexpected connector call")),
        () => Promise.reject(new Error("Unexpected work item read")),
    );
    assert.deepEqual(
        await fetchProject(
            { prs: [], workItemIds: [] },
            { rows: [], workItems: [] },
            { refreshWorkItems: true, urls: new Set() },
        ),
        { rows: [], workItems: [], errors: [] },
    );
});

test("failed secondary reads retain prior evidence and mark it stale", async () => {
    const config = {
        organization: "example",
        project: "project",
        repository: "repo",
        prs: [{ id: 1 }],
        workItemIds: [],
    };
    const url = prUrl(config, 1);
    const fetchProject = createProjectFetcher(
        (name) =>
            name === "repo_pull_request"
                ? Promise.resolve({
                      pullRequestId: 1,
                      title: "PR",
                      status: "Active",
                  })
                : Promise.reject(new Error("Service unavailable")),
        () => Promise.resolve([]),
    );
    const result = await fetchProject(
        config,
        {
            rows: [
                {
                    url,
                    title: "PR",
                    status: "Active",
                    observedAt: "2026-01-01T00:00:00Z",
                    workItemIds: [],
                    checks: {
                        build: {
                            color: "green",
                            text: "Passed",
                            detail: "Passed",
                        },
                        comments: {
                            color: "green",
                            text: "None",
                            detail: "None",
                        },
                    },
                    evidence: {
                        events: [
                            {
                                id: "event",
                                date: "2026-01-01",
                                kind: "Build",
                                source: url,
                            },
                        ],
                        builds: [
                            {
                                id: 7,
                                name: "CI",
                                status: "Succeeded",
                                color: "green",
                                url,
                            },
                        ],
                        mergeRevision: "abc",
                    },
                },
            ],
            workItems: [],
        },
        { refreshWorkItems: false, urls: new Set([url]) },
    );
    const checked = z
        .object({
            rows: z.array(
                z.object({
                    checks: z.object({
                        build: z.object({
                            text: z.string(),
                            stale: z.boolean(),
                        }),
                    }),
                    evidence: z.object({
                        events: z.array(z.object({ id: z.string() })),
                        builds: z.array(z.object({ id: z.number() })),
                    }),
                }),
            ),
            errors: z.array(z.string()),
        })
        .parse(result);
    assert.equal(checked.rows[0].checks.build.text, "Passed");
    assert.equal(checked.rows[0].checks.build.stale, true);
    assert.equal(checked.rows[0].evidence.events[0].id, "event");
    assert.equal(checked.rows[0].evidence.builds[0].id, 7);
    assert.equal(checked.errors.length, 2);
});
