import { test } from "vitest";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { z } from "zod";
import { prUrl, refreshSelection } from "../.github/extensions/radar/model.mjs";

test("a rotating refresh requests only the selected PR and retains other PRs and cached work items", async () => {
    const source = await readFile(
        new URL("../.github/extensions/radar/extension.mjs", import.meta.url),
        "utf8",
    );
    const start = source.indexOf("async function fetchProject(");
    const end = source.indexOf("\nasync function ", start + 1);
    const calls: { name: string; args: { pullRequestId?: number } }[] = [];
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
    const fetchProject = z
        .custom<
            (
                project: typeof config,
                prior: typeof previous,
                selection: ReturnType<typeof refreshSelection>,
            ) => Promise<unknown>
        >((value) => typeof value === "function")
        .parse(
            runInNewContext("(" + source.slice(start, end) + ")", {
                prUrl,
                fetchWorkItems: () => {
                    workItemReads++;
                    return Promise.resolve([]);
                },
                call: (name: string, args: { pullRequestId?: number }) => {
                    calls.push({ name, args });
                    return Promise.resolve(
                        name === "repo_pull_request"
                            ? {
                                  pullRequestId: args.pullRequestId,
                                  title: "Updated PR",
                                  status: "Active",
                                  workItemRefs: [{ id: 10 }],
                              }
                            : [],
                    );
                },
                classify: () => ({}),
                retainChecks: (checks: unknown) => checks,
                evidenceDetails: () => ({ events: [] }),
                reviewParticipants: () => [],
                commentAuthors: () => [],
            }) as unknown,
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
