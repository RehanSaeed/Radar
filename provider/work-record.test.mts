import assert from "node:assert/strict";
import { expect, test } from "vitest";
import { workItemRecord } from "./work-record.mjs";

test.each([
    "https://dev.azure.com/example/_apis/wit/workItems/1",
    "https://dev.azure.com/EXAMPLE/Synthetic%20Project/_apis/wit/workItems/1",
    "https://dev.azure.com/example/11111111-2222-3333-4444-555555555555/_apis/wit/workItems/1",
    "https://example.visualstudio.com/_apis/wit/workItems/1",
    "https://example.visualstudio.com/Synthetic%20Project/_apis/wit/workItems/1",
    "https://example.visualstudio.com/DefaultCollection/_apis/wit/workItems/1",
])("preserves the confirmed parent from %s", (url) => {
    expect(
        workItemRecord(
            {
                id: 2,
                fields: {},
                relations: [{ rel: "System.LinkTypes.Hierarchy-Reverse", url }],
            },
            "example",
        ).parentId,
    ).toBe(1);
});

test.each([
    "https://dev.azure.com/other/project/_apis/wit/workItems/1",
    "https://other.visualstudio.com/project/_apis/wit/workItems/1",
    "https://example.test/project/_apis/wit/workItems/1",
    "http://dev.azure.com/example/project/_apis/wit/workItems/1",
    "https://dev.azure.com/example/project/extra/_apis/wit/workItems/1",
    "https://dev.azure.com/example/project/_apis/wit/workItems/0",
    "https://dev.azure.com/example/project/_apis/wit/workItems/9007199254740992",
    "https://dev.azure.com/example/project/_apis/wit/workItems/not-an-id",
    "not a URL",
])("does not infer a parent from an unsupported hierarchy URL %s", (url) => {
    expect(
        workItemRecord(
            {
                id: 2,
                fields: {},
                relations: [{ rel: "System.LinkTypes.Hierarchy-Reverse", url }],
            },
            "example",
        ).parentId,
    ).toBeUndefined();
});

test("does not infer an ambiguous parent or treat a related item as a parent", () => {
    const url = "https://dev.azure.com/example/project/_apis/wit/workItems/1";
    const parent = { rel: "System.LinkTypes.Hierarchy-Reverse", url };
    for (const relations of [
        [parent, { ...parent, url: url.replace(/1$/, "3") }],
        [{ rel: "System.LinkTypes.Related", url }],
    ])
        expect(
            workItemRecord({ id: 2, fields: {}, relations }, "example")
                .parentId,
        ).toBeUndefined();
});

test("rejects malformed work item metadata rather than treating it as a valid identity", () => {
    expect(() =>
        workItemRecord(
            { id: 1, fields: { "System.AssignedTo": { displayName: 42 } } },
            "example",
        ),
    ).toThrow();
});

test("work-item tooltip metadata preserves assignee and valid zero estimates without inventing hours", () => {
    const fields = {
        "System.Title": "Full title",
        "System.State": "Active",
        "System.WorkItemType": "Task",
        "System.TeamProject": "Actual project",
        "System.AssignedTo": {
            displayName: "Assignee",
            imageUrl: "https://dev.azure.com/avatar",
        },
        "Microsoft.VSTS.Scheduling.RemainingWork": 0,
    };
    const item = workItemRecord({ id: 17, fields }, "org");
    assert.equal(item.assignedTo, "Assignee");
    assert.equal(item.assignedAvatar, "https://dev.azure.com/avatar");
    assert.equal(item.remainingWork, 0);
    assert.equal(item.remainingWorkState, "estimated");
    assert.match(item.url, /Actual%20project/);
    assert.equal(
        workItemRecord({ id: 17, fields: {} }, "org").assignedTo,
        "Unassigned",
    );
    assert.equal(
        workItemRecord(
            {
                id: 17,
                fields: {
                    ...fields,
                    "Microsoft.VSTS.Scheduling.RemainingWork": -1,
                },
            },
            "org",
        ).remainingWorkState,
        "invalid estimate",
    );
});
