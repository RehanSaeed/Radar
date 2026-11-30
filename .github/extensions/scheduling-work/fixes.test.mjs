import test from "node:test";
import assert from "node:assert/strict";
import { prepareFixRequest } from "./fixes.mjs";
import { deliverChatRequest } from "./estimates.mjs";
import { readFile } from "node:fs/promises";
import { runInNewContext } from "node:vm";

const chat = { id: "owner", url: "ghapp://session/owner" };
const row = { id: 1, url: "https://example.test/pr/1", status: "Active", mergeStatus: "conflicts", head: "revision", sessions: [chat] };
const snapshot = { groups: [{ chats: [chat, { id: "other", url: "ghapp://session/other" }] }], rows: [row] };
const input = { kind: "conflicts", chatUrl: chat.url, prUrl: row.url, expectedHead: row.head };

test("conflict requests target the verified PR owner and cannot merge the PR", async () => {
    const request = prepareFixRequest(snapshot, input);
    assert.equal(request.chat.id, chat.id);
    assert.match(request.message, /Do not merge the PR/);
    assert.match(request.message, /Run the relevant validation/);
    const calls = [];
    const receipt = await deliverChatRequest(request, async args => { calls.push(args); return { resultType: "success", textResultForLlm: '{"status":"accepted"}' }; });
    assert.equal(receipt.status, "submitted");
    assert.equal(calls.length, 1);
    assert.equal(calls[0].session_id, chat.id);
    assert.equal(calls[0].delivery_mode, "immediate");
});
test("stale, resolved, closed and unrelated conflict requests are rejected", () => {
    assert.throws(() => prepareFixRequest(snapshot, { ...input, expectedHead: "old" }), /revision changed/);
    assert.throws(() => prepareFixRequest(snapshot, { ...input, chatUrl: "ghapp://session/other" }), /directly linked/);
    for (const change of [{ mergeStatus: "succeeded" }, { status: "Completed" }]) {
        assert.throws(() => prepareFixRequest({ ...snapshot, rows: [{ ...row, ...change }] }, input), /no longer/);
    }
});
test("build fixes include failing evidence and reject healthy, running or unsupported requests", () => {
    const buildRow = { ...row, checks: { build: { color: "red" } }, evidence: { builds: [{ id: 8, color: "red", url: "https://example.test/build/8" }, { id: 9, color: "green" }] } };
    const request = prepareFixRequest({ ...snapshot, rows: [buildRow] }, { ...input, kind: "build" });
    assert.match(request.message, /current-head builds/);
    assert.match(request.message, /Inspect the job and test logs/);
    assert.match(request.message, /infrastructure-only/);
    assert.match(request.message, /https:\/\/example.test\/build\/8/);
    assert.ok(!request.message.includes('"id": 9'));
    for (const color of ["green", "amber", "gray"]) {
        assert.throws(() => prepareFixRequest({ ...snapshot, rows: [{ ...buildRow, checks: { build: { color } } }] }, { ...input, kind: "build" }), /no longer/);
    }
    assert.throws(() => prepareFixRequest(snapshot, { ...input, kind: "other" }), /Invalid/);
});
test("uncertain native sends cannot be replayed with the same request ID", async () => {
    const provider = await readFile(new URL("./extension.mjs", import.meta.url), "utf8");
    const start = provider.indexOf("async function requestFix(");
    const end = provider.indexOf("\nfunction avatarRequest(", start);
    let attempts = 0;
    const requestFix = runInNewContext("(" + provider.slice(start, end).trim() + ")", {
        fixAttempts: new Set(), fixChatsPending: new Set(), load: async () => ({ ...snapshot }),
        discoverProjects: async () => snapshot.groups, prepareFixRequest, deliverChatRequest,
        session: { rpc: { tools: {
            getCurrentMetadata: async () => ({ tools: [{ name: "send_session_message" }] }),
            execute: async () => { attempts++; throw new Error("Connection interrupted; delivery uncertain"); },
        } } },
    });
    const submitted = { ...input, requestId: "11111111-1111-1111-1111-111111111111" };
    await assert.rejects(requestFix("test", submitted), /delivery uncertain/);
    await assert.rejects(requestFix("test", submitted), /already attempted/);
    assert.equal(attempts, 1);
});
