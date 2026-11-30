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
