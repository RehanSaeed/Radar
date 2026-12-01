import { expect, test, vi } from "vitest";
import {
    activitySelection,
    readPrActivity,
    readRepositories,
    repositorySearchSelection,
} from "./pr-activity.mjs";

const now = new Date("2026-11-30T12:00:00Z");
const repository = "https://dev.azure.com/example/project/_git/repo";
const resolved = {
    id: "11111111-1111-4111-8111-111111111111",
    name: "repo",
    projectReference: {
        id: "22222222-2222-4222-8222-222222222222",
        name: "project",
    },
};

test("validates selections and clamps month ends", () => {
    expect(
        activitySelection(
            { repository: "a/b", audience: "mine", months: 6 },
            new Date("2024-08-31"),
        ).start,
    ).toBe("2024-02-29");
    expect(() =>
        activitySelection(
            {
                repository: "https://token@github.com/a/b",
                audience: "mine",
                months: 3,
            },
            now,
        ),
    ).toThrow();
    expect(() =>
        repositorySearchSelection({
            provider: "github",
            query: "",
            cursor: { page: 1, skip: 100 },
        }),
    ).toThrow();
});

test("discovers GitHub repositories with bounded continuation", async () => {
    const run = vi.fn(() =>
        Promise.resolve(
            Array.from({ length: 100 }, (_, index) => ({
                full_name: "example/repo" + String(index),
            })),
        ),
    );
    const result = await readRepositories(
        repositorySearchSelection({ provider: "github", query: "missing" }),
        vi.fn(),
        run,
    );
    expect(result).toEqual({ repositories: [], cursor: { page: 6, skip: 0 } });
    expect(run).toHaveBeenCalledTimes(5);
});

test("discovers Azure DevOps repositories across projects and rejects unsafe results", async () => {
    const selection = repositorySearchSelection({
        provider: "ado",
        query: "repo",
    });
    const call = vi.fn((tool: string, args: Record<string, unknown>) => {
        if (tool === "core_list_projects")
            return Promise.resolve(
                args.skip === 0
                    ? [{ name: "Empty" }]
                    : args.skip === 1
                      ? [{ name: "project" }]
                      : [],
            );
        return Promise.resolve(
            args.project === "Empty"
                ? []
                : [{ name: "repo", webUrl: repository }],
        );
    });
    const result = await readRepositories(selection, call);
    expect(result).toEqual({
        repositories: [
            { provider: "ado", name: "example/project/repo", url: repository },
        ],
        cursor: { page: 3, skip: 0 },
    });
    await expect(
        readRepositories(selection, (tool) =>
            Promise.resolve(
                tool === "core_list_projects"
                    ? [{ name: "project" }]
                    : [{ name: "repo", webUrl: "https://example.test/repo" }],
            ),
        ),
    ).rejects.toThrow();
});

test("GitHub Mine uses the signed-in author and merge timestamps", async () => {
    const selection = activitySelection(
        { repository: "example/repo", audience: "mine", months: 3 },
        now,
    );
    const result = await readPrActivity(selection, vi.fn(), (args) => {
        if (args[1] === "user") return Promise.resolve({ login: "Example" });
        return Promise.resolve([
            {
                number: 1,
                title: "Mine",
                updated_at: "2026-11-30T12:00:00Z",
                merged_at: "2026-11-29T23:00:00Z",
                user: { login: "example" },
            },
            {
                number: 2,
                title: "Other",
                updated_at: "2026-11-30T12:00:00Z",
                merged_at: "2026-11-29T23:00:00Z",
                user: { login: "someone-else" },
            },
            {
                number: 3,
                title: "Closed",
                updated_at: "2026-11-30T12:00:00Z",
                merged_at: null,
                user: { login: "example" },
            },
        ]);
    });
    expect(result.prs.map((pr) => pr.id)).toEqual([1]);
});

test("resolves Azure DevOps names before reading merge dates and filters", async () => {
    const call = vi.fn((tool: string, args: Record<string, unknown>) => {
        if (tool === "repo_repository") return Promise.resolve(resolved);
        if (args.skip === 0)
            return Promise.resolve(
                Array.from({ length: 100 }, (_, index) => ({
                    pullRequestId: index + 1,
                    title: "Old",
                    status: "completed",
                    closedDate: "2025-01-01T00:00:00Z",
                })),
            );
        return Promise.resolve([
            {
                pullRequestId: 101,
                title: "Merged",
                status: "completed",
                closedDate: "2026-11-29T23:30:00-03:00",
            },
        ]);
    });
    const result = await readPrActivity(
        activitySelection({ repository, audience: "mine", months: 3 }, now),
        call,
    );
    expect(result.prs).toEqual([
        {
            id: 101,
            title: "Merged",
            mergedAt: "2026-11-30T02:30:00.000Z",
            url: repository + "/pullrequest/101",
        },
    ]);
    expect(call.mock.calls[1]?.[1]).toMatchObject({
        project: resolved.projectReference.id,
        repositoryId: resolved.id,
        createdByMe: true,
    });
    expect(call.mock.calls[2]?.[1].skip).toBe(100);
});

test("rejects mismatched Azure DevOps lookup rather than reading another repository", async () => {
    const call = vi.fn(() => Promise.resolve({ ...resolved, name: "other" }));
    await expect(
        readPrActivity(
            activitySelection({ repository, audience: "all", months: 3 }, now),
            call,
        ),
    ).rejects.toThrow("unexpected scope");
    expect(call).toHaveBeenCalledTimes(1);
});

test("marks capped GitHub results partial and surfaces provider failures", async () => {
    const selection = activitySelection(
        { repository: "example/repo", audience: "all", months: 3 },
        now,
    );
    const result = await readPrActivity(selection, vi.fn(), () =>
        Promise.resolve(
            Array.from({ length: 100 }, (_, index) => ({
                number: index + 1,
                title: "Synthetic",
                updated_at: "2026-11-30T12:00:00Z",
                merged_at: "2026-11-29T12:00:00Z",
                user: { login: "example" },
            })),
        ),
    );
    expect(result.partial).toBe(true);
    await expect(
        readPrActivity(selection, vi.fn(), () =>
            Promise.reject(new Error("Sign in required")),
        ),
    ).rejects.toThrow("Sign in required");
});
