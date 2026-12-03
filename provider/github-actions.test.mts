import { afterEach, expect, test, vi } from "vitest";
import { createGithubMergeController } from "./github-actions.mjs";

const head = "a".repeat(40);
const url = "https://github.com/synthetic/repo/pull/42";
const row = {
    id: 42,
    url,
    head,
    status: "Active",
    stale: false,
    mergeStatus: "Succeeded",
    checks: {},
    scope: {
        provider: "github",
        account: "selected",
        organization: "synthetic",
        repository: "repo",
    },
};
const pr = {
    number: 42,
    html_url: url,
    title: "Synthetic merge",
    state: "open",
    draft: false,
    merged: false,
    mergeable: true,
    mergeable_state: "clean",
    head: { sha: head, ref: "feature" },
    base: {
        sha: "b".repeat(40),
        ref: "main",
        repo: { full_name: "synthetic/repo", allow_merge_commit: true },
    },
};
const capabilities = {
    tools: [
        { name: "get_me" },
        { name: "pull_request_read" },
        {
            name: "merge_pull_request",
            inputSchema: {
                properties: {
                    expectedHeadSha: { type: "string" },
                    merge_method: { enum: ["merge", "squash", "rebase"] },
                },
            },
        },
    ],
};
const response = (data: unknown) => ({ structuredContent: data });
const setup = () => {
    let current = structuredClone(pr);
    let selected = structuredClone(row);
    let login = "selected";
    const save = vi.fn(() => Promise.resolve());
    const list = vi.fn(() => Promise.resolve(capabilities));
    const call = vi.fn<
        (name: string, args: Record<string, unknown>) => Promise<unknown>
    >((name) => {
        if (name === "get_me") return Promise.resolve(response({ login }));
        if (name === "merge_pull_request") {
            current = { ...current, merged: true, state: "closed" };
            return Promise.resolve(response({ merged: true }));
        }
        return Promise.resolve(response(current));
    });
    const controller = createGithubMergeController(
        call,
        list,
        () => Promise.resolve({ rows: [selected] }),
        save,
        new Map(),
        new Set(),
    );
    return {
        controller,
        call,
        save,
        list,
        changePr: (value: Partial<typeof pr>) => {
            current = { ...current, ...value };
        },
        changeRow: (value: Partial<typeof row>) => {
            selected = { ...selected, ...value };
        },
        changeAccount: () => {
            login = "other";
        },
    };
};
const prepare = (controller: ReturnType<typeof createGithubMergeController>) =>
    controller.prepare("dashboard", { url, expectedHead: head });
afterEach(() => vi.useRealTimers());

test("reviews the account and exact target, merges once with expected head, and verifies readback", async () => {
    const { controller, call, save } = setup();
    const plan = await prepare(controller);
    expect(plan).toMatchObject({
        identity: "selected",
        source: "feature",
        target: "main",
        head,
        strategy: "merge",
    });
    expect(
        call.mock.calls.some(([name]) => name === "merge_pull_request"),
    ).toBe(false);
    await expect(
        controller.complete("dashboard", { requestId: plan.requestId }),
    ).resolves.toEqual({ status: "completed" });
    expect(call).toHaveBeenCalledWith("merge_pull_request", {
        owner: "synthetic",
        repo: "repo",
        pullNumber: 42,
        expectedHeadSha: head,
        merge_method: "merge",
    });
    expect(save).toHaveBeenCalledWith(
        "dashboard",
        expect.objectContaining({
            rows: [
                expect.objectContaining({ status: "Completed", stale: true }),
            ],
        }),
    );
    await expect(
        controller.complete("dashboard", { requestId: plan.requestId }),
    ).rejects.toThrow("expired");
    expect(
        call.mock.calls.filter(([name]) => name === "merge_pull_request"),
    ).toHaveLength(1);
});

test.each([
    "account",
    "head",
    "base",
    "scope",
    "blocked",
    "capability",
] as const)(
    "refuses a changed %s at confirmation without merging",
    async (change) => {
        const fixture = setup();
        const plan = await prepare(fixture.controller);
        if (change === "account") fixture.changeAccount();
        if (change === "head")
            fixture.changePr({ head: { ...pr.head, sha: "c".repeat(40) } });
        if (change === "base")
            fixture.changePr({ base: { ...pr.base, ref: "other" } });
        if (change === "scope")
            fixture.changeRow({ scope: { ...row.scope, account: "other" } });
        if (change === "blocked")
            fixture.changePr({ mergeable_state: "blocked" });
        if (change === "capability")
            fixture.list.mockResolvedValue({ tools: [] });
        await expect(
            fixture.controller.complete("dashboard", {
                requestId: plan.requestId,
            }),
        ).rejects.toThrow();
        expect(
            fixture.call.mock.calls.some(
                ([name]) => name === "merge_pull_request",
            ),
        ).toBe(false);
    },
);

test("fails closed for missing refs, blocked rules, stale rows and unknown accounts", async () => {
    for (const change of ["refs", "blocked", "stale", "account"] as const) {
        const fixture = setup();
        if (change === "refs")
            fixture.changePr({ head: { ...pr.head, ref: "" } });
        if (change === "blocked") fixture.changePr({ mergeable: false });
        if (change === "stale") fixture.changeRow({ stale: true });
        if (change === "account") fixture.changeAccount();
        await expect(prepare(fixture.controller)).rejects.toThrow();
        expect(
            fixture.call.mock.calls.some(
                ([name]) => name === "merge_pull_request",
            ),
        ).toBe(false);
    }
});

test("expires confirmations and refuses use from another dashboard", async () => {
    vi.useFakeTimers();
    const { controller, call } = setup();
    const first = await prepare(controller);
    await expect(
        controller.complete("other", { requestId: first.requestId }),
    ).rejects.toThrow("expired");
    const second = await prepare(controller);
    vi.advanceTimersByTime(120001);
    await expect(
        controller.complete("dashboard", { requestId: second.requestId }),
    ).rejects.toThrow("expired");
    expect(
        call.mock.calls.some(([name]) => name === "merge_pull_request"),
    ).toBe(false);
});

test("uses the reviewed squash method rather than silently forcing a merge commit", async () => {
    const { controller, call } = setup();
    const plan = await prepare(controller);
    await controller.complete("dashboard", {
        requestId: plan.requestId,
        mergeMethod: "squash",
    });
    expect(call).toHaveBeenCalledWith(
        "merge_pull_request",
        expect.objectContaining({
            expectedHeadSha: head,
            merge_method: "squash",
        }),
    );
});

test("never retries an uncertain merge and does not claim success without readback", async () => {
    for (const outcome of ["lost", "unmerged"] as const) {
        const fixture = setup();
        const plan = await prepare(fixture.controller);
        const original = fixture.call.getMockImplementation();
        fixture.call.mockImplementation(async (name, args) => {
            if (name === "merge_pull_request") {
                if (outcome === "lost") throw new Error("Connection lost");
                return response({ merged: true });
            }
            if (!original) throw new Error("Missing test implementation");
            return original(name, args);
        });
        await expect(
            fixture.controller.complete("dashboard", {
                requestId: plan.requestId,
            }),
        ).rejects.toThrow("not confirmed");
        await expect(
            fixture.controller.complete("dashboard", {
                requestId: plan.requestId,
            }),
        ).rejects.toThrow("expired");
        expect(
            fixture.call.mock.calls.filter(
                ([name]) => name === "merge_pull_request",
            ),
        ).toHaveLength(1);
        expect(fixture.save).not.toHaveBeenCalled();
    }
});
