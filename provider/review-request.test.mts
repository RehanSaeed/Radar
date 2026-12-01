import { expect, test, vi } from "vitest";
import { createReviewRequestController } from "./review-request.mjs";

const head = "a".repeat(40);
const url = "https://github.com/example/repo/pull/12";
const row = {
    id: 12,
    url,
    head,
    status: "Active",
    scope: {
        provider: "github",
        organization: "example",
        repository: "repo",
        account: "actor",
    },
};
const input = { url, expectedHead: head, login: "person" };
const pr = {
    number: 12,
    html_url: url,
    title: "Synthetic PR",
    state: "open",
    draft: false,
    merged: false,
    head: { sha: head },
    base: { repo: { full_name: "example/repo" } },
    requested_reviewers: [],
};
const setup = () => {
    let updated = false;
    const call = vi.fn((tool: string) =>
        Promise.resolve({
            structuredContent:
                tool === "get_me"
                    ? { login: "actor" }
                    : tool === "pull_request_read"
                      ? {
                            ...pr,
                            requested_reviewers: updated
                                ? [{ login: "person" }]
                                : [],
                        }
                      : tool === "search_users"
                        ? {
                              incomplete_results: false,
                              items: [{ login: "person", id: 2 }],
                          }
                        : tool === "list_repository_collaborators"
                          ? {
                                items: [
                                    {
                                        login: "actor",
                                        id: 1,
                                        role_name: "write",
                                    },
                                    {
                                        login: "person",
                                        id: 2,
                                        role_name: "read",
                                    },
                                ],
                                nextPage: 0,
                            }
                          : tool === "update_pull_request"
                            ? ((updated = true), { ok: true })
                            : {},
        }),
    );
    return {
        call,
        controller: createReviewRequestController(call, () =>
            Promise.resolve({
                rows: [row],
            }),
        ),
    };
};
test("checks identity and permissions before requesting and verifies the result once", async () => {
    const { call, controller } = setup();
    expect(await controller.lookup("dashboard", input)).toEqual({
        login: "person",
        id: 2,
    });
    expect(
        call.mock.calls.some(([tool]) => tool === "update_pull_request"),
    ).toBe(false);
    const request = {
        ...input,
        reviewerId: 2,
        requestId: "12345678-1234-4234-8234-123456789012",
    };
    expect(await controller.submit("dashboard", request)).toEqual({
        verified: true,
        login: "person",
    });
    await expect(controller.submit("dashboard", request)).rejects.toThrow(
        "already attempted",
    );
    expect(
        call.mock.calls.filter(([tool]) => tool === "update_pull_request"),
    ).toHaveLength(1);
});
test("refuses stale scope and mismatched account without writing", async () => {
    const { call, controller } = setup();
    await expect(
        controller.lookup("dashboard", {
            ...input,
            expectedHead: "b".repeat(40),
        }),
    ).rejects.toThrow("changed");
    const wrong = createReviewRequestController(
        () => Promise.resolve({ structuredContent: { login: "other" } }),
        () => Promise.resolve({ rows: [row] }),
    );
    await expect(wrong.lookup("dashboard", input)).rejects.toThrow(
        "different account",
    );
    expect(
        call.mock.calls.some(([tool]) => tool === "update_pull_request"),
    ).toBe(false);
});
test("refuses an unverified reviewer and missing actor permission", async () => {
    const call = vi.fn((tool: string) =>
        Promise.resolve({
            structuredContent:
                tool === "get_me"
                    ? { login: "actor" }
                    : tool === "pull_request_read"
                      ? pr
                      : tool === "search_users"
                        ? {
                              incomplete_results: false,
                              items: [{ login: "person", id: 2 }],
                          }
                        : {
                              items: [
                                  { login: "actor", id: 1, role_name: "read" },
                                  { login: "person", id: 2, role_name: "read" },
                              ],
                              nextPage: 0,
                          },
        }),
    );
    const controller = createReviewRequestController(call, () =>
        Promise.resolve({
            rows: [row],
        }),
    );
    await expect(controller.lookup("dashboard", input)).rejects.toThrow(
        "write permission",
    );
    await expect(
        controller.submit("dashboard", {
            ...input,
            reviewerId: 3,
            requestId: "12345678-1234-4234-8234-123456789012",
        }),
    ).rejects.toThrow("verify");
    expect(
        call.mock.calls.some(([tool]) => tool === "update_pull_request"),
    ).toBe(false);
});

test("does not retry a write with an uncertain result", async () => {
    const { call } = setup();
    const invoke = vi.fn((tool: string) => {
        if (tool === "update_pull_request")
            return Promise.reject(new Error("Connection lost"));
        return call(tool);
    });
    const controller = createReviewRequestController(invoke, () =>
        Promise.resolve({
            rows: [row],
        }),
    );
    const request = {
        ...input,
        reviewerId: 2,
        requestId: "12345678-1234-4234-8234-123456789012",
    };
    await expect(controller.submit("dashboard", request)).rejects.toThrow(
        "Check GitHub before retrying",
    );
    await expect(controller.submit("dashboard", request)).rejects.toThrow(
        "already attempted",
    );
    expect(
        invoke.mock.calls.filter(([tool]) => tool === "update_pull_request"),
    ).toHaveLength(1);
});

test("rejects a head change during reviewer verification before writing", async () => {
    const { call } = setup();
    let reads = 0;
    const invoke = (tool: string) => {
        if (tool === "pull_request_read" && ++reads === 2)
            return Promise.resolve({
                structuredContent: { ...pr, head: { sha: "b".repeat(40) } },
            });
        return call(tool);
    };
    const controller = createReviewRequestController(invoke, () =>
        Promise.resolve({ rows: [row] }),
    );
    await expect(
        controller.submit("dashboard", {
            ...input,
            reviewerId: 2,
            requestId: "12345678-1234-4234-8234-123456789012",
        }),
    ).rejects.toThrow("changed");
    expect(
        call.mock.calls.some(([tool]) => tool === "update_pull_request"),
    ).toBe(false);
});

test("does not claim success when GitHub does not confirm the requested reviewer", async () => {
    const { call } = setup();
    const invoke = (tool: string) =>
        tool === "update_pull_request"
            ? Promise.resolve({ structuredContent: { ok: true } })
            : call(tool);
    const controller = createReviewRequestController(invoke, () =>
        Promise.resolve({ rows: [row] }),
    );
    const request = {
        ...input,
        reviewerId: 2,
        requestId: "12345678-1234-4234-8234-123456789012",
    };
    await expect(controller.submit("dashboard", request)).rejects.toThrow(
        "did not confirm",
    );
    await expect(controller.submit("dashboard", request)).rejects.toThrow(
        "already attempted",
    );
});
