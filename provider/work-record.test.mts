import assert from "node:assert/strict";
import { expect, test } from "vitest";
import { workItemRecord } from "./work-record.mjs";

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
