import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { expect, test } from "vitest";
import { z } from "zod";
import { row as makeRow, snapshot as makeSnapshot } from "../ui/test/fixtures";
import { deliverChatRequest } from "./estimates.mjs";
import { createChatRequestGuard } from "./chat-requests.mjs";
import {
    humanReviewAvailable,
    prepareHumanReviewRequest,
} from "./review-request.mjs";

const chat = {
    id: "owner",
    url: "ghapp://session/owner",
    name: "Synthetic owner",
};
const row = makeRow({
    id: 12,
    url: "https://github.com/example/repo/pull/12",
    head: "revision",
    sessions: [chat],
    reviewers: [
        { name: "Synthetic reviewer", color: "green", verdict: "APPROVED" },
    ],
    evidence: {
        reviewers: [
            {
                name: "Synthetic requested",
                color: "amber",
                verdict: "Review requested",
            },
        ],
    },
    scope: {
        provider: "github",
        organization: "example",
        project: "repo",
        repository: "repo",
    },
});
const snapshot = makeSnapshot({
    groups: [
        {
            id: "group",
            name: "Group",
            kind: "Coordinator",
            chats: [chat],
        },
    ],
    rows: [row],
});
const input = {
    chatUrl: chat.url,
    prUrl: row.url,
    expectedHead: row.head || "",
};

test("prepares a provider-backed reviewer request for the directly linked agent", () => {
    expect(humanReviewAvailable(row)).toBe(true);
    const request = prepareHumanReviewRequest(snapshot, input);
    expect(request.chat.id).toBe(chat.id);
    expect(request.message).toContain("available, authorized sources");
    expect(request.message).toContain("Do not bypass permissions or approvals");
    expect(request.message).not.toContain("WorkIQ");
    expect(request.message).toContain("Do not guess");
    expect(request.message).toContain(
        "After verifying the reviewer is a person",
    );
    expect(request.message).toContain("This dashboard confirmation authorizes");
    expect(request.message).toContain("may notify the person");
    expect(request.message).toContain("do not retry automatically");
    expect(request.message).toContain("GitHub");
    expect(request.message).toContain('"name": "Synthetic requested"');
    expect(request.message).not.toContain("email");
});

test("supports Azure DevOps and rejects stale, changed, inactive or unlinked PRs", () => {
    const ado = {
        ...row,
        scope: {
            provider: "ado" as const,
            organization: "org",
            project: "proj",
            repository: "repo",
        },
    };
    const request = prepareHumanReviewRequest(
        { ...snapshot, rows: [ado] },
        { ...input, prUrl: ado.url },
    );
    expect(request.message).toContain("Azure DevOps");
    expect(humanReviewAvailable({ ...ado, status: "Completed" })).toBe(false);
    for (const change of [
        { status: "Completed" },
        { stale: true },
        {
            checks: {
                ...row.checks,
                reviewers: { ...row.checks.reviewers, stale: true },
            },
        },
        { head: "new-revision" },
        { sessions: [] },
    ]) {
        expect(() =>
            prepareHumanReviewRequest(
                { ...snapshot, rows: [{ ...row, ...change }] },
                input,
            ),
        ).toThrow();
    }
});

test("sends one confirmed message to the owning chat and does not retry uncertain delivery", async () => {
    const provider = await readFile(
        new URL("../.github/extensions/radar/extension.mjs", import.meta.url),
        "utf8",
    );
    const start = provider.indexOf("async function requestHumanReview(");
    const end = provider.indexOf("\nasync function startServer(", start);
    let available = false;
    let attempts = 0;
    const request = z
        .custom<
            (
                id: string,
                value: typeof input & { requestId: string },
            ) => Promise<unknown>
        >((value) => typeof value === "function")
        .parse(
            runInNewContext("(" + provider.slice(start, end).trim() + ")", {
                guardReviewRequest: createChatRequestGuard("review"),
                load: () => Promise.resolve({ ...snapshot }),
                discoverProjects: () => Promise.resolve(snapshot.groups),
                prepareHumanReviewRequest,
                deliverChatRequest,
                session: {
                    rpc: {
                        tools: {
                            getCurrentMetadata: () =>
                                Promise.resolve({
                                    tools: available
                                        ? [{ name: "send_session_message" }]
                                        : [],
                                }),
                            execute: ({
                                name,
                                arguments: args,
                            }: {
                                name: string;
                                arguments: {
                                    session_id: string;
                                    message: string;
                                };
                            }) => {
                                attempts++;
                                expect(name).toBe("send_session_message");
                                expect(args.session_id).toBe(chat.id);
                                expect(args.message).toContain(
                                    "available, authorized sources",
                                );
                                return Promise.reject(
                                    new Error(
                                        "Connection interrupted; delivery uncertain",
                                    ),
                                );
                            },
                        },
                    },
                },
            }) as unknown,
        );
    const submitted = {
        ...input,
        requestId: "12345678-1234-4234-8234-123456789012",
    };
    await expect(request("dashboard", submitted)).rejects.toThrow(
        "does not expose chat messaging",
    );
    expect(attempts).toBe(0);
    available = true;
    await expect(request("dashboard", submitted)).rejects.toThrow(
        "delivery uncertain",
    );
    await expect(request("dashboard", submitted)).rejects.toThrow(
        "already attempted",
    );
    expect(attempts).toBe(1);
});
