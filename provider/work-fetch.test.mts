import { expect, test } from "vitest";
import { createWorkItemFetcher } from "./work-fetch.mjs";

test("loads work items, caches type icons and reports missing records", async () => {
    const calls: string[] = [];
    const fetch = createWorkItemFetcher((_tool, args) => {
        calls.push(String(args.action));
        if (args.action === "get_batch") {
            expect(args.expand).toBe("Relations");
            expect(args.fields).toBeUndefined();
            return Promise.resolve([
                {
                    id: 1,
                    fields: {
                        "System.TeamProject": "Project",
                        "System.WorkItemType": "Task",
                        "Microsoft.VSTS.Scheduling.RemainingWork": 0,
                    },
                },
                {
                    id: 2,
                    relations: [
                        {
                            rel: "System.LinkTypes.Hierarchy-Reverse",
                            url: "https://dev.azure.com/example/Synthetic%20Project/_apis/wit/workItems/1",
                        },
                    ],
                    fields: {
                        "System.TeamProject": "Project",
                        "System.WorkItemType": "Task",
                    },
                },
            ]);
        }
        return Promise.resolve({
            icon: { url: "https://example.test/task.svg" },
            color: "123456",
        });
    }, new Map());
    const errors: string[] = [];
    const items = await fetch(
        { organization: "example" },
        [1, 2, 3],
        { workItems: [] },
        errors,
    );
    expect(items).toMatchObject([
        {
            id: 1,
            remainingWork: 0,
            iconUrl: "https://example.test/task.svg",
            typeColor: "123456",
            stale: false,
        },
        {
            id: 2,
            parentId: 1,
            iconUrl: "https://example.test/task.svg",
            stale: false,
        },
    ]);
    expect(calls).toEqual(["get_batch", "get_type"]);
    expect(errors).toEqual(["Work items not returned: 3."]);
});

test("ignores unrelated or foreign hierarchy URLs", async () => {
    const fetch = createWorkItemFetcher(
        (_tool, args) =>
            Promise.resolve(
                args.action === "get_batch"
                    ? [
                          {
                              id: 2,
                              fields: {
                                  "System.TeamProject": "Project",
                                  "System.WorkItemType": "Task",
                              },
                              relations: [
                                  {
                                      rel: "System.LinkTypes.Hierarchy-Reverse",
                                      url: "https://dev.azure.com/other/_apis/wit/workItems/1",
                                  },
                              ],
                          },
                      ]
                    : { icon: { url: "https://example.test/task.svg" } },
            ),
        new Map(),
    );
    const items = await fetch(
        { organization: "example" },
        [2],
        { workItems: [] },
        [],
    );
    expect(items[0]).not.toHaveProperty("parentId", 1);
});

test("retains scoped last-known work items after a connector failure", async () => {
    const fetch = createWorkItemFetcher(
        () => Promise.reject(new Error("Unavailable")),
        new Map(),
    );
    const errors: string[] = [];
    const items = await fetch(
        { organization: "example" },
        [1],
        {
            updatedAt: "2026-01-01",
            workItems: [
                {
                    id: 1,
                    remainingWork: 3,
                    scope: { organization: "EXAMPLE" },
                },
            ],
        },
        errors,
    );
    expect(items).toMatchObject([
        { id: 1, remainingWork: 3, stale: true, observedAt: "2026-01-01" },
    ]);
    expect(errors).toEqual(["Work items: Unavailable"]);
});

test("allows an unconfigured dashboard without fetching", async () => {
    const fetch = createWorkItemFetcher(
        () => Promise.reject(new Error("Unexpected call")),
        new Map(),
    );
    expect(await fetch({}, [], { workItems: [] }, [])).toEqual([]);
});
