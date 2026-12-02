import { test } from "vitest";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";
import { z } from "zod";
import { row as makeRow, snapshot as makeSnapshot } from "../ui/test/fixtures";
import { prepareFixRequest, prepareFreshReviewRequest } from "./fixes.mjs";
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
        scope: {
            provider: "azure-devops",
            organization: "example",
            project: "project",
            repository: "repo",
        },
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
        { scope: undefined },
        { sessions: [{ ...chat, id: "replaced" }] },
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
test("review dispatch reads uncached ADO evidence and rejects changed or unavailable scope", async () => {
    const scope = {
        provider: "azure-devops",
        organization: "example",
        project: "project",
        repository: "repo",
    };
    const reviewRow = makeRow({
        ...row,
        url: "https://dev.azure.com/example/project/_git/repo/pullrequest/1",
        scope,
        checks: {
            ...row.checks,
            comments: { color: "red", text: "2 active comments" },
        },
        evidence: { threads: { active: 1, other: 0 } },
        commentAuthors: [{ name: "Synthetic reviewer", count: 2 }],
    });
    const data = {
        ...snapshot,
        config: {
            ...scope,
            prs: [{ id: row.id, sessions: [chat] }],
            workItemIds: [],
        },
        rows: [reviewRow],
    };
    const review = { ...input, kind: "review", prUrl: reviewRow.url };
    let reads = 0;
    const fetchProject = (
        config: unknown,
        previous: unknown,
        selection: { urls: Set<string> },
    ) => {
        reads++;
        assert.deepEqual(previous, {});
        assert.ok(selection.urls.has(reviewRow.url));
        assert.deepEqual(
            z
                .object({ prs: z.array(z.object({ id: z.number() })) })
                .parse(config).prs,
            [{ id: 1 }],
        );
        return Promise.resolve({ rows: [reviewRow] });
    };
    assert.match(
        (await prepareFreshReviewRequest(data, review, fetchProject)).message,
        /including replies/,
    );
    assert.equal(reads, 1);
    for (const change of [
        { head: "new-head" },
        { status: "Completed" },
        { stale: true },
        { evidence: { threads: { active: 0, other: 1 } } },
        {
            checks: {
                ...reviewRow.checks,
                comments: { color: "red", text: "Cached", stale: true },
            },
        },
    ]) {
        await assert.rejects(
            prepareFreshReviewRequest(data, review, () =>
                Promise.resolve({ rows: [{ ...reviewRow, ...change }] }),
            ),
        );
    }
    await assert.rejects(
        prepareFreshReviewRequest(data, review, () =>
            Promise.reject(new Error("ADO unavailable")),
        ),
        /ADO unavailable/,
    );
    await assert.rejects(
        prepareFreshReviewRequest(data, review, () =>
            Promise.resolve({ rows: [{}] }),
        ),
    );
    await assert.rejects(
        prepareFreshReviewRequest(data, review, () =>
            Promise.resolve({
                rows: [{ ...reviewRow, stale: true }],
                errors: ["ADO requested a cooldown."],
            }),
        ),
        /Unable to verify current Azure DevOps review feedback.*cooldown/,
    );
    await assert.rejects(
        prepareFreshReviewRequest(
            { ...data, config: { ...data.config, prs: [] } },
            review,
            fetchProject,
        ),
        /no longer configured/,
    );
    await assert.rejects(
        prepareFreshReviewRequest(
            { ...data, rows: [{ ...reviewRow, url: row.url }] },
            { ...review, prUrl: row.url },
            fetchProject,
        ),
        /scope cannot be verified/,
    );
    assert.equal(reads, 1);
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
test.each(["conflicts", "review"])(
    "native %s requests gate messaging, verify before sending and cannot replay uncertain sends",
    async (kind) => {
        const provider = await readFile(
            new URL(
                "../.github/extensions/radar/extension.mjs",
                import.meta.url,
            ),
            "utf8",
        );
        const start = provider.indexOf("async function requestFix(");
        const end = provider.indexOf(
            "\nasync function requestHumanReview(",
            start,
        );
        let attempts = 0;
        let verifications = 0;
        let verificationAvailable = false;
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
                    prepareFreshReviewRequest: () => {
                        verifications++;
                        if (!verificationAvailable)
                            return Promise.reject(
                                new Error("Fresh verification unavailable"),
                            );
                        return Promise.resolve(
                            prepareFixRequest(snapshot, input),
                        );
                    },
                    fetchReviewProject: () => undefined,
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
            kind,
            requestId: "11111111-1111-1111-1111-111111111111",
        };
        await assert.rejects(
            requestFix("test", submitted),
            /does not expose chat messaging/,
        );
        assert.equal(attempts, 0);
        messagingAvailable = true;
        if (kind === "review") {
            await assert.rejects(
                requestFix("test", submitted),
                /Fresh verification unavailable/,
            );
            assert.equal(attempts, 0);
            verificationAvailable = true;
        }
        await assert.rejects(
            requestFix("test", submitted),
            /delivery uncertain/,
        );
        await assert.rejects(
            requestFix("test", submitted),
            /already attempted/,
        );
        assert.equal(attempts, 1);
        assert.equal(verifications, kind === "review" ? 2 : 0);
    },
);
