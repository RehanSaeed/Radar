import assert from "node:assert/strict";
import { test } from "vitest";
import {
    isRemovedWorkItem,
    prPresentation,
    reviewApprovalText,
} from "./pr-status.mjs";

test("Removed work-item states are excluded without hiding completed items", () => {
    assert.equal(isRemovedWorkItem({ state: " Removed " }), true);
    for (const state of ["Closed", "Done", "Active", undefined])
        assert.equal(isRemovedWorkItem({ state }), false);
});

test("required approval counts exclude optional votes and retain blockers", () => {
    assert.equal(
        reviewApprovalText([
            { required: true, vote: 0 },
            { required: true, vote: null },
            { required: true, vote: 5 },
            { required: false, vote: 10 },
        ]),
        "2 required approvals remaining",
    );
    assert.equal(
        reviewApprovalText([{ required: true, vote: 0 }]),
        "1 required approval remaining",
    );
    assert.equal(
        reviewApprovalText([
            { required: true, vote: 10 },
            { required: false, vote: -5 },
        ]),
        "0 required approvals remaining · 1 changes requested",
    );
    assert.equal(
        reviewApprovalText([{ required: false, vote: 10 }]),
        "Required approval count unavailable",
    );
});

test("only a confirmed conflicts merge state gets the conflict treatment", () => {
    assert.equal(prPresentation("Active", "Conflicts").conflict, true);
    assert.equal(prPresentation("Active", "Succeeded").conflict, false);
    assert.equal(prPresentation("Active", "Succeeded").label, "Active");
    assert.equal(prPresentation("Draft", "Queued").conflict, false);
    assert.equal(prPresentation("Completed", "Succeeded").tone, "completed");
});
