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
