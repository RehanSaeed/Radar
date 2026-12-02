import { test } from "vitest";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { z } from "zod";
import { row as makeRow, snapshot as makeSnapshot } from "../ui/test/fixtures";
import { prepareFixRequest } from "./fixes.mjs";
import { deliverChatRequest } from "./estimates.mjs";
import { createChatRequestGuard } from "./chat-requests.mjs";

const chat = { id: "owner", url: "ghapp://session/owner", name: "Owner" };
const row = makeRow({
    id: 1,
    url: "https://example.test/pr/1",
    status: "Active",
    mergeStatus: "conflicts",
    head: "revision",
    sessions: [chat],
});
const snapshot = makeSnapshot({
    groups: [
        {
            id: "group",
            name: "Group",
            kind: "Coordinator",
            chats: [
                chat,
                { id: "other", url: "ghapp://session/other", name: "Other" },
            ],
        },
    ],
    rows: [row],
});
const input = {
    kind: "conflicts",
    chatUrl: chat.url,
    prUrl: row.url,
    expectedHead: "revision",
};

test("conflict requests target the verified PR owner and cannot merge the PR", async () => {
    const request = prepareFixRequest(snapshot, input);
    assert.equal(request.chat.id, chat.id);
    assert.match(request.message, /Do not merge the PR/);
    assert.match(request.message, /Run the relevant validation/);
    const calls: {
        session_id: string | undefined;
        message: string;
        delivery_mode: "immediate";
    }[] = [];
    const receipt = await deliverChatRequest(request, (args) => {
        calls.push(args);
        return Promise.resolve({
            resultType: "success",
            textResultForLlm: '{"status":"accepted"}',
        });
    });
    assert.equal(receipt.status, "submitted");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].session_id, chat.id);
    assert.equal(calls[0].delivery_mode, "immediate");
});
test("stale, resolved, closed and unrelated conflict requests are rejected", () => {
    assert.throws(
        () => prepareFixRequest(snapshot, { ...input, expectedHead: "old" }),
        /revision changed/,
    );
    assert.throws(
        () =>
            prepareFixRequest(snapshot, {
                ...input,
                chatUrl: "ghapp://session/other",
            }),
        /directly linked/,
    );
    for (const change of [
        { mergeStatus: "succeeded" },
        { status: "Completed" },
    ]) {
        assert.throws(
            () =>
                prepareFixRequest(
                    { ...snapshot, rows: [{ ...row, ...change }] },
                    input,
                ),
            /no longer/,
        );
    }
});
const buildRow = makeRow({
    ...row,
    evidence: {
        builds: [
            {
                id: 8,
                name: "Build",
                status: "Failed",
                color: "red",
                url: "https://example.test/build/8",
            },
            {
                id: 9,
                name: "Build",
                status: "Succeeded",
                color: "green",
                url: "https://example.test/build/9",
            },
        ],
    },
});
test("review requests require fresh active ADO threads and a directly linked current head", () => {
    const reviewRow = makeRow({
        ...row,
        checks: {
            ...row.checks,
            comments: { color: "red", text: "2 active comments" },
        },
        evidence: { threads: { active: 1, other: 0 } },
        commentAuthors: [{ name: "Synthetic reviewer", count: 2 }],
    });
    const data = { ...snapshot, rows: [reviewRow] };
    const review = { ...input, kind: "review" };
    const request = prepareFixRequest(data, review);
    assert.match(request.message, /including replies/);
    assert.match(request.message, /only when appropriate/);
    assert.match(request.message, /Do not merge the PR/);
    for (const provider of ["ado", "azure-devops"]) {
        const scoped = {
            ...reviewRow,
            scope: {
                provider,
                organization: "example",
                project: "example",
                repository: "example",
            },
        };
        assert.match(
            prepareFixRequest({ ...data, rows: [scoped] }, review).message,
            /Azure DevOps PR/,
        );
    }
    assert.throws(
        () => prepareFixRequest(data, { ...review, expectedHead: "old" }),
        /revision changed/,
    );
    assert.throws(
        () =>
            prepareFixRequest(data, {
                ...review,
                chatUrl: "ghapp://session/other",
            }),
        /directly linked/,
    );
    for (const change of [
        { status: "Completed" },
        { evidence: { threads: { active: 0, other: 1 } } },
        { commentAuthors: [] },
        {
            scope: {
                provider: "github",
                organization: "example",
                project: "example",
                repository: "example",
            },
        },
    ]) {
        assert.throws(
            () =>
                prepareFixRequest(
                    { ...data, rows: [{ ...reviewRow, ...change }] },
                    review,
                ),
            /no longer/,
        );
    }
    for (const stale of [
        { stale: true },
        {
            checks: {
                ...reviewRow.checks,
                comments: { ...reviewRow.checks.comments, stale: true },
            },
        },
    ]) {
        assert.throws(
            () =>
                prepareFixRequest(
                    { ...data, rows: [{ ...reviewRow, ...stale }] },
                    review,
                ),
            /feedback is stale/,
        );
    }
});
test("build fixes include failing evidence and reject healthy, running or unsupported requests", () => {
    const request = prepareFixRequest(
        { ...snapshot, rows: [buildRow] },
        { ...input, kind: "build" },
    );
    assert.match(request.message, /current-head builds/);
    assert.match(request.message, /Inspect the job and test logs/);
    assert.match(request.message, /infrastructure-only/);
    assert.match(request.message, /https:\/\/example.test\/build\/8/);
    assert.ok(!request.message.includes('"id": 9'));
    for (const color of ["green", "amber", "gray"] as const) {
        assert.throws(
            () =>
                prepareFixRequest(
                    {
                        ...snapshot,
                        rows: [
                            {
                                ...buildRow,
                                checks: {
                                    ...buildRow.checks,
                                    build: { ...buildRow.checks.build, color },
                                },
                            },
                        ],
                    },
                    { ...input, kind: "build" },
                ),
            /no longer/,
        );
    }
    assert.throws(
        () => prepareFixRequest(snapshot, { ...input, kind: "other" }),
        /Invalid/,
    );
});
test("uncertain native sends cannot be replayed with the same request ID", async () => {
    const provider = await readFile(
        new URL("../.github/extensions/radar/extension.mjs", import.meta.url),
        "utf8",
    );
    const start = provider.indexOf("async function requestFix(");
    const end = provider.indexOf("\nasync function requestHumanReview(", start);
    let attempts = 0;
    let messagingAvailable = false;
    const requestFix = z
        .custom<
            (
                id: string,
                request: typeof input & { requestId: string },
            ) => Promise<unknown>
        >((value) => typeof value === "function")
        .parse(
            runInNewContext("(" + provider.slice(start, end).trim() + ")", {
                guardFixRequest: createChatRequestGuard("fix"),
                load: () => Promise.resolve({ ...snapshot }),
                discoverProjects: () => Promise.resolve(snapshot.groups),
                prepareFixRequest,
                deliverChatRequest,
                session: {
                    rpc: {
                        tools: {
                            getCurrentMetadata: () =>
                                Promise.resolve({
                                    tools: messagingAvailable
                                        ? [{ name: "send_session_message" }]
                                        : [],
                                }),
                            execute: () => {
                                attempts++;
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
        requestId: "11111111-1111-1111-1111-111111111111",
    };
    await assert.rejects(
        requestFix("test", submitted),
        /does not expose chat messaging/,
    );
    assert.equal(attempts, 0);
    messagingAvailable = true;
    await assert.rejects(requestFix("test", submitted), /delivery uncertain/);
    await assert.rejects(requestFix("test", submitted), /already attempted/);
    assert.equal(attempts, 1);
});
