import { expect, test } from "vitest";
import assert from "node:assert/strict";
import { z } from "zod";
import { prUrl, refreshSelection } from "./model.mjs";
import { createProjectFetcher } from "./project-fetch.mjs";

const repository = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "repo",
    projectReference: {
        id: "22222222-2222-4222-8222-222222222222",
        name: "project",
    },
};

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
            if (name === "repo_repository") return Promise.resolve(repository);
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
                    scope: z.object({ provider: z.literal("azure-devops") }),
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
    assert.equal(calls.length, 4);
    expect(calls[0]).toEqual({
        name: "repo_repository",
        args: {
            orgName: "example",
            project: "project",
            action: "get",
            repositoryNameOrId: "repo",
        },
    });
    for (const call of calls.slice(1)) {
        expect(call.args.project).toBe(repository.projectReference.id);
        if (call.name !== "pipelines_build")
            expect(call.args.repositoryId).toBe(repository.id);
    }
    assert.equal(
        calls.find((call) => call.name === "repo_pull_request")?.args
            .pullRequestId,
        2,
    );
    assert.equal(workItemReads, 0);
    assert.equal(result.rows.length, 2);
    expect(result.rows.map((row) => row.scope.provider)).toEqual([
        "azure-devops",
        "azure-devops",
    ]);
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

test("refresh records policy verification only for ready current evidence and fails closed on errors", async () => {
    const head = "a".repeat(40);
    const merge = "b".repeat(40);
    const config = {
        organization: "example",
        project: "project",
        repository: "repo",
        prs: [{ id: 1 }],
        workItemIds: [],
    };
    let fail = false;
    const fetchProject = createProjectFetcher(
        (name) => {
            if (name === "repo_repository") return Promise.resolve(repository);
            if (name === "repo_pull_request")
                return Promise.resolve({
                    pullRequestId: 1,
                    title: "Synthetic PR",
                    status: "Active",
                    mergeStatus: "succeeded",
                    lastMergeSourceCommit: { commitId: head },
                    lastMergeCommit: { commitId: merge },
                    reviewers: [{ id: "reviewer", vote: 10, isRequired: true }],
                });
            if (name === "pipelines_build")
                return Promise.resolve({
                    items: [
                        {
                            definitionId: 1,
                            sourceVersion: merge,
                            status: "Completed",
                            result: "Succeeded",
                        },
                    ],
                });
            return Promise.resolve([]);
        },
        () => Promise.resolve([]),
        undefined,
        (input) => {
            expect(input.head).toBe(head);
            expect(input.merge).toBe(merge);
            return fail
                ? Promise.reject(new Error("Policy read failed"))
                : Promise.resolve(true);
        },
    );
    const previous = { rows: [], workItems: [] };
    const selection = {
        refreshWorkItems: false,
        urls: new Set([prUrl(config, 1)]),
    };
    const first = await fetchProject(config, previous, selection);
    expect(first.rows[0].evidence?.requiredPoliciesPassed).toBe(true);
    fail = true;
    const second = await fetchProject(config, first, selection);
    expect(second.rows[0].evidence?.requiredPoliciesPassed).toBe(false);
    expect(second.errors).toContain("PR #1 policies: Policy read failed");
});

test.each(["missing", "present", "failed"])(
    "comment photo metadata lookup handles %s portraits without changing connector evidence",
    async (state) => {
        const config = {
            organization: "example",
            project: "project",
            repository: "repo",
            prs: [{ id: 1 }],
            workItemIds: [],
        };
        const avatar = "https://dev.azure.com/example/avatar";
        let metadataReads = 0;
        const fetchProject = createProjectFetcher(
            (name) => {
                if (name === "repo_repository")
                    return Promise.resolve(repository);
                if (name === "repo_pull_request")
                    return Promise.resolve({
                        pullRequestId: 1,
                        title: "Synthetic PR",
                        status: "Active",
                    });
                if (name === "pipelines_build")
                    return Promise.resolve({ items: [] });
                return Promise.resolve([
                    {
                        id: 7,
                        status: "Active",
                        comments: [
                            {
                                id: 9,
                                content: "Synthetic comment",
                                author: {
                                    displayName: "Synthetic author",
                                    uniqueName: "synthetic-author",
                                    ...(state === "present"
                                        ? { imageUrl: avatar }
                                        : {}),
                                },
                            },
                        ],
                    },
                ]);
            },
            () => Promise.resolve([]),
            (source, references) => {
                metadataReads++;
                assert.deepEqual(references, [
                    { threadId: "7", commentId: "9" },
                ]);
                assert.equal(
                    source,
                    `https://dev.azure.com/example/${repository.projectReference.id}/_apis/git/repositories/${repository.id}/pullRequests/1/threads?api-version=7.1`,
                );
                if (state === "failed")
                    return Promise.reject(
                        new Error("Synthetic sign-in required"),
                    );
                return Promise.resolve([
                    {
                        id: 7,
                        comments: [{ id: 9, author: { imageUrl: avatar } }],
                    },
                ]);
            },
        );
        const result = z
            .object({
                rows: z.array(
                    z.object({
                        title: z.string(),
                        commentAuthors: z.array(
                            z.object({
                                name: z.string(),
                                count: z.number(),
                                avatarUrl: z.string().nullable(),
                            }),
                        ),
                    }),
                ),
                errors: z.array(z.string()),
            })
            .parse(
                await fetchProject(
                    config,
                    { rows: [], workItems: [] },
                    {
                        refreshWorkItems: false,
                        urls: new Set([prUrl(config, 1)]),
                    },
                ),
            );
        assert.equal(metadataReads, state === "present" ? 0 : 1);
        assert.equal(result.rows[0].title, "Synthetic PR");
        assert.deepEqual(result.rows[0].commentAuthors, [
            {
                name: "Synthetic author",
                count: 1,
                avatarUrl: state === "failed" ? null : avatar,
            },
        ]);
        if (state === "failed")
            expect(result.errors).toEqual([
                "PR #1 avatar metadata: Synthetic sign-in required",
            ]);
        else assert.deepEqual(result.errors, []);
    },
);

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
        (name) => {
            if (name === "repo_repository") return Promise.resolve(repository);
            return name === "repo_pull_request"
                ? Promise.resolve({
                      pullRequestId: 1,
                      title: "PR",
                      status: "Active",
                  })
                : Promise.reject(new Error("Service unavailable"));
        },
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

test("resolves repository names once per project and preserves configured URLs and associations", async () => {
    const config = {
        organization: "example",
        project: "project",
        repository: "repo",
        prs: [
            { id: 1, sessions: [{ id: "chat" }] },
            { id: 2, sessions: [{ id: "other-chat" }] },
        ],
        workItemIds: [],
    };
    const reads: string[] = [];
    const fetchProject = createProjectFetcher(
        (name, args) => {
            reads.push(name);
            if (name === "repo_repository") return Promise.resolve(repository);
            expect(args.project).toBe(repository.projectReference.id);
            if (name === "pipelines_build")
                return Promise.resolve({ items: [] });
            expect(args.repositoryId).toBe(repository.id);
            return Promise.resolve(
                name === "repo_pull_request"
                    ? {
                          pullRequestId: args.pullRequestId,
                          title: "Synthetic PR",
                          status: "Active",
                      }
                    : [],
            );
        },
        () => Promise.resolve([]),
    );
    const result = await fetchProject(
        config,
        { rows: [] },
        {
            refreshWorkItems: false,
            urls: new Set(config.prs.map((pr) => prUrl(config, pr.id))),
        },
    );
    expect(reads.filter((name) => name === "repo_repository")).toHaveLength(1);
    expect(result.errors).toEqual([]);
    expect(result.rows).toHaveLength(config.prs.length);
    for (const [index, pr] of config.prs.entries())
        expect(result.rows[index]).toMatchObject({
            id: pr.id,
            title: "Synthetic PR",
            url: prUrl(config, pr.id),
            scope: {
                organization: config.organization,
                project: config.project,
                repository: config.repository,
            },
            sessions: pr.sessions,
        });
});

test("uses configured GUIDs directly and surfaces failed or mismatched repository resolution", async () => {
    const config = {
        organization: "example",
        project: "project",
        repository: "repo",
        prs: [{ id: 1 }],
        workItemIds: [],
    };
    for (const mode of ["guid", "failure", "mismatch"] as const) {
        const source =
            mode === "guid"
                ? {
                      ...config,
                      project: repository.projectReference.id,
                      repository: repository.id,
                  }
                : config;
        const url = prUrl(source, 1);
        const reads: string[] = [];
        const fetchProject = createProjectFetcher(
            (name) => {
                reads.push(name);
                if (name === "repo_repository")
                    return mode === "failure"
                        ? Promise.reject(new Error("Repository read denied"))
                        : Promise.resolve({ ...repository, name: "wrong" });
                return Promise.resolve(
                    name === "repo_pull_request"
                        ? { pullRequestId: 1, title: "PR", status: "Active" }
                        : name === "pipelines_build"
                          ? { items: [] }
                          : [],
                );
            },
            () => Promise.resolve([]),
        );
        const result = await fetchProject(
            source,
            { rows: [{ url, title: "Cached PR", status: "Active" }] },
            { refreshWorkItems: false, urls: new Set([url]) },
        );
        if (mode === "guid") {
            expect(reads).not.toContain("repo_repository");
            expect(result.errors).toEqual([]);
            expect(result.rows[0]).toMatchObject({ title: "PR" });
        } else {
            expect(reads).toEqual(["repo_repository"]);
            expect(result.errors).toEqual([
                expect.stringContaining(
                    mode === "failure" ? "denied" : "unexpected scope",
                ),
            ]);
            expect(result.rows[0]).toMatchObject({
                title: "Cached PR",
                stale: true,
            });
            expect(result.rows[0]).toHaveProperty("refreshError");
        }
    }
});
