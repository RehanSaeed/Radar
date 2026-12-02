import { expect, test, vi } from "vitest";
import { createPublishController } from "./publish-controller.mjs";

type Call = (
    server: string,
    name: string,
    args: Record<string, unknown>,
) => Promise<unknown>;
const head = "a".repeat(40);
const url = "https://dev.azure.com/synthetic/project/_git/repo/pullrequest/1";
const row = {
    id: 1,
    url,
    status: "Draft",
    head,
    checks: { build: { text: "Unknown" } },
    scope: {
        organization: "synthetic",
        project: "project",
        repository: "repo",
    },
};
const capability = {
    tools: [
        {
            name: "repo_pull_request_write",
            inputSchema: { properties: { isDraft: { type: "boolean" } } },
        },
    ],
};
const request = { url, expectedHead: head };
const response = (data: unknown) => ({ structuredContent: data });
const ado = (draft: boolean, commit = head) =>
    response({
        pullRequestId: 1,
        status: "active",
        isDraft: draft,
        lastMergeSourceCommit: { commitId: commit },
    });
const load = () => Promise.resolve({ rows: [structuredClone(row)] });
const save = () => Promise.resolve();
const list = () => Promise.resolve(capability);

test("rechecks the draft and revision, sends only the draft update, and verifies readback", async () => {
    let draft = true;
    let saved: unknown;
    const call = vi.fn<Call>((_server, name) => {
        if (name === "repo_pull_request_write") {
            draft = false;
            return Promise.resolve(response({ updated: true }));
        }
        return Promise.resolve(ado(draft));
    });
    const controller = createPublishController(
        call,
        list,
        load,
        (_id, data) => {
            saved = data;
            return Promise.resolve();
        },
        new Map(),
        new Set(),
    );
    await expect(controller("test", request)).resolves.toEqual({
        verified: true,
    });
    expect(call.mock.calls[1][2]).toEqual({
        action: "update",
        orgName: "synthetic",
        project: "project",
        repositoryId: "repo",
        pullRequestId: 1,
        isDraft: false,
    });
    expect(call).toHaveBeenCalledTimes(3);
    expect(saved).toMatchObject({
        rows: [
            {
                status: "Active",
                stale: true,
                checks: { build: { stale: true } },
            },
        ],
    });
});

test("refuses an unavailable capability or changed head before any write", async () => {
    const call = vi.fn<Call>(() => Promise.resolve(ado(true, "b".repeat(40))));
    const unsupported = createPublishController(
        call,
        () => Promise.resolve({ tools: [] }),
        load,
        save,
        new Map(),
        new Set(),
    );
    await expect(unsupported("test", request)).rejects.toThrow(
        "does not advertise",
    );
    expect(call).not.toHaveBeenCalled();
    const controller = createPublishController(
        call,
        list,
        load,
        save,
        new Map(),
        new Set(),
    );
    await expect(controller("test", request)).rejects.toThrow(
        "changed or unexpected PR",
    );
    expect(call).toHaveBeenCalledTimes(1);
});

test("does not retry or report success when the write is uncertain", async () => {
    const call = vi.fn<Call>((_server, name) =>
        name === "repo_pull_request_write"
            ? Promise.reject(new Error("Connection lost"))
            : Promise.resolve(ado(true)),
    );
    const controller = createPublishController(
        call,
        list,
        load,
        save,
        new Map(),
        new Set(),
    );
    await expect(controller("test", request)).rejects.toThrow("not confirmed");
    expect(call).toHaveBeenCalledTimes(2);
});

test("does not claim success when the provider still reports a draft", async () => {
    const call = vi.fn<Call>(() => Promise.resolve(ado(true)));
    const controller = createPublishController(
        call,
        list,
        load,
        save,
        new Map(),
        new Set(),
    );
    await expect(controller("test", request)).rejects.toThrow("not confirmed");
    expect(call).toHaveBeenCalledTimes(3);
});

const githubUrl = "https://github.com/synthetic/repo/pull/1";
const githubRow = {
    ...row,
    url: githubUrl,
    scope: {
        provider: "github",
        organization: "synthetic",
        project: "repo",
        repository: "repo",
        account: "selected",
    },
};
const githubLoad = () =>
    Promise.resolve({ rows: [structuredClone(githubRow)] });
const githubRequest = { url: githubUrl, expectedHead: head };

test("refuses GitHub PRs before any provider read or write", async () => {
    const call = vi.fn<Call>(() => Promise.resolve(ado(true)));
    const listTools = vi.fn(list);
    const controller = createPublishController(
        call,
        listTools,
        githubLoad,
        save,
        new Map(),
        new Set(),
    );
    await expect(controller("test", githubRequest)).rejects.toThrow(
        "provider is not supported",
    );
    expect(listTools).not.toHaveBeenCalled();
    expect(call).not.toHaveBeenCalled();
});

test("serializes the same PR across dashboards while a write is pending", async () => {
    let start: () => void = () => {};
    let release: () => void = () => {};
    const started = new Promise<void>((resolve) => {
        start = resolve;
    });
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    let draft = true;
    const call: Call = async (_server, name) => {
        if (name === "repo_pull_request_write") {
            start();
            await gate;
            draft = false;
        }
        return ado(draft);
    };
    const controller = createPublishController(
        call,
        list,
        load,
        save,
        new Map(),
        new Set(),
    );
    const first = controller("one", request);
    await started;
    await expect(controller("two", request)).rejects.toThrow("already pending");
    release();
    await expect(first).resolves.toEqual({ verified: true });
});
