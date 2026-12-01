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

test("validates GitHub sources while leaving PRs to native session discovery", () => {
    const config = {
        title: "Test",
        provider: "github",
        account: "copilot-user",
        organization: "example",
        repository: "repo",
        prs: [],
        workItemIds: [],
    };
    expect(validateConfig(config)).toEqual(config);
    expect(() => validateConfig({ ...config, prs: [{ id: 1 }] })).toThrow(
        "Copilot session metadata",
    );
    expect(() =>
        validateConfig({ ...config, account: "invalid account" }),
    ).toThrow("Copilot session metadata");
});

test("rejects duplicate GitHub repositories and unsafe Azure DevOps IDs", () => {
    const source = {
        title: "Source",
        provider: "github",
        account: "first",
        organization: "Example",
        repository: "Repo",
        prs: [],
        workItemIds: [],
    };
    expect(() =>
        validateConfig({
            title: "Test",
            projects: [
                source,
                { ...source, account: "second", organization: "example" },
            ],
        }),
    ).toThrow("one GitHub account per repository");

    expect(() =>
        validateConfig({
            title: "Test",
            organization: "o",
            project: "p",
            repository: "r",
            prs: [],
            workItemIds: [Number.MAX_SAFE_INTEGER + 1],
        }),
    ).toThrow("positive work item IDs");
});
