import { expect, test } from "vitest";
import { validateConfig } from "./config.mjs";

test("rejects malformed or unsafe work-item IDs", () => {
    const config = {
        title: "Test",
        organization: "o",
        project: "p",
        repository: "r",
        prs: [],
        workItemIds: [Number.MAX_SAFE_INTEGER + 1],
    };
    expect(() => validateConfig(config)).toThrow("positive work item IDs");
});

test("validates nested sources without replacing their unrelated configuration", () => {
    const config = {
        title: "Test",
        projects: [
            { title: "Source", prs: [], workItemIds: [], extra: "kept" },
        ],
    };
    expect(validateConfig(config)).toEqual(config);
});
