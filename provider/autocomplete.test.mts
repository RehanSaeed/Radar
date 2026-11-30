import assert from "node:assert/strict";
import { autocompleteArguments } from "./autocomplete.mjs";
const pr = {
    lastMergeCommit: { commitId: "current" },
    reviewers: [],
    description: "",
};
import { expect, test, vi } from "vitest";
import { changeAutocomplete } from "./autocomplete.mjs";

test("refuses a mutation when the PR response has malformed completion options", async () => {
    const write = vi.fn();
    await expect(
        changeAutocomplete(
            {
                id: 7,
                scope: { organization: "o", project: "p", repository: "r" },
            },
            { enabled: true, expectedEnabled: false, expectedHead: "head" },
            () =>
                Promise.resolve({
                    pullRequestId: 7,
                    status: "Active",
                    lastMergeSourceCommit: { commitId: "head" },
                    completionOptions: { bypassPolicy: "false" },
                }),
            write,
        ),
    ).rejects.toThrow();
    expect(write).not.toHaveBeenCalled();
});

test("auto-complete preserves supported completion options and refuses policy bypass", () => {
    const current = {
        ...pr,
        pullRequestId: 7,
        status: "Active",
        completionOptions: {
            mergeStrategy: "squash",
            deleteSourceBranch: true,
            transitionWorkItems: false,
            mergeCommitMessage: "Keep me",
        },
    };
    const args = autocompleteArguments(
        current,
        { organization: "o", project: "p", repository: "r" },
        true,
    );
    assert.equal(args.mergeStrategy, "Squash");
    assert.equal(args.deleteSourceBranch, true);
    assert.equal(args.transitionWorkItems, false);
    assert.equal(args.mergeCommitMessage, "Keep me");
    assert.throws(
        () => autocompleteArguments({ ...current, isDraft: true }, {}, true),
        /non-draft/,
    );
    assert.throws(
        () =>
            autocompleteArguments(
                { ...current, completionOptions: { bypassPolicy: true } },
                {},
                true,
            ),
        /bypass/,
    );
});

test("auto-complete rejects stale settings and verifies a single write without retrying", async () => {
    const row = {
        id: 7,
        scope: { organization: "o", project: "p", repository: "r" },
    };
    const input = {
        enabled: true,
        expectedEnabled: false,
        expectedHead: "head",
    };
    const current = {
        pullRequestId: 7,
        status: "Active",
        lastMergeSourceCommit: { commitId: "head" },
    };
    let writes = 0,
        reads = 0;
    const verified = await changeAutocomplete(
        row,
        input,
        () =>
            Promise.resolve(
                reads++
                    ? { ...current, autoCompleteSetBy: { id: "me" } }
                    : current,
            ),
        () => {
            writes++;
            return Promise.resolve();
        },
    );
    assert.ok(verified.autoCompleteSetBy);
    assert.equal(writes, 1);
    await assert.rejects(
        () =>
            changeAutocomplete(
                row,
                { ...input, expectedHead: "old" },
                () => Promise.resolve(current),
                () => {
                    writes++;
                    return Promise.resolve();
                },
            ),
        /changed/,
    );
    assert.equal(writes, 1);
    await assert.rejects(
        () =>
            changeAutocomplete(
                row,
                input,
                () => Promise.resolve(current),
                () => {
                    writes++;
                    return Promise.reject(new Error("timeout"));
                },
            ),
        /not confirmed/,
    );
    assert.equal(writes, 2);
    await assert.rejects(
        () =>
            changeAutocomplete(
                row,
                input,
                () => Promise.resolve(current),
                () => {
                    writes++;
                    return Promise.resolve();
                },
            ),
        /did not confirm/,
    );
    assert.equal(writes, 3);
});
