import assert from "node:assert/strict";
import { test } from "vitest";
import { parseNativeResult } from "./discovery.mjs";
import { describe, expect, it } from "vitest";
import {
    chatActivity,
    groupSessions,
    parseNativeValue,
    parseResult,
} from "./discovery.mjs";

describe("native discovery validation", () => {
    it("keeps explicitly typed childless Projects out of ungrouped chats", () => {
        const groups = groupSessions(
            [
                {
                    id: "project",
                    title: "Synthetic Project",
                    session_type: "agent",
                },
                {
                    id: "chat",
                    title: "Synthetic Project",
                    session_type: "general_chat",
                },
                { id: "unknown", title: "Unknown chat" },
                { id: "mine", session_type: "agent", is_my_copilot: true },
            ],
            "self",
        );
        expect(groups).toMatchObject([
            { id: "project", name: "Synthetic Project", chats: [] },
            { id: "ungrouped", chats: [{ id: "chat" }, { id: "unknown" }] },
        ]);
    });

    it("rejects malformed session identities instead of grouping them", () => {
        expect(() => groupSessions([{ id: 7 }], "self")).toThrow();
    });

    it("rejects malformed activity values rather than reporting them as valid", () => {
        expect(() =>
            chatActivity({ activity: { busy_for_seconds: "24" } }),
        ).toThrow();
    });

    it("rejects malformed connector and native envelopes", () => {
        expect(() => parseResult({ content: [{ type: "text" }] })).toThrow(
            "text block without text",
        );
        expect(() => parseNativeValue({ resultType: "success" })).toThrow(
            "returned no text",
        );
    });
});

test("groups follow coordinator relationships, not shared repository container IDs", () => {
    const groups = groupSessions(
        [
            {
                id: "parent",
                type: "chat",
                title: "Project A",
                app_url: "ghapp://sessions/parent",
            },
            {
                id: "child",
                type: "session",
                project_id: "repo",
                coordinating_creator_session_id: "parent",
            },
            { id: "other", type: "session", project_id: "repo" },
            { id: "self", type: "chat" },
        ],
        "self",
    );
    assert.deepEqual(
        groups[0].chats.map((x) => x.id),
        ["child"],
    );
    assert.equal(groups[0].url, "ghapp://sessions/parent");
    assert.equal(groups[1].id, "ungrouped");
    assert.deepEqual(
        groups[1].chats.map((x) => x.id),
        ["other"],
    );
});

test("keeps the hosting coordinator's native identity without adding its chat card", () => {
    const groups = groupSessions(
        [
            {
                id: "host",
                type: "chat",
                title: "Synthetic project",
                app_url: "ghapp://sessions/host",
                is_my_copilot: false,
            },
            {
                id: "child",
                coordinating_creator_session_id: "host",
            },
            {
                id: "nested",
                coordinating_creator_session_id: "child",
            },
        ],
        "host",
    );
    expect(groups).toEqual([
        {
            id: "host",
            name: "Synthetic project",
            url: "ghapp://sessions/host",
            kind: "Copilot coordination group",
            chats: [
                expect.objectContaining({ id: "child" }),
                expect.objectContaining({ id: "nested" }),
            ],
        },
    ]);
    expect(
        groupSessions([{ id: "host", title: "Synthetic project" }], "host"),
    ).toEqual([]);
});

test("native discovery parses the app's documented text envelope and propagates denials", () => {
    assert.deepEqual(parseNativeResult('Found 1 item(s):\n[{"id":"a"}]'), [
        { id: "a" },
    ]);
    assert.throws(
        () =>
            parseNativeResult({
                resultType: "denied",
                textResultForLlm: "Denied",
            }),
        /Denied/,
    );
});

test("chat activity follows observed host status, not process liveness or guessed percentages", () => {
    assert.equal(
        chatActivity({
            is_running: false,
            activity: { status: "busy", busy_for_seconds: 24 },
        }).activity,
        "busy",
    );
    assert.equal(
        chatActivity({ activity: { status: "busy", busy_for_seconds: 24 } })
            .busySeconds,
        24,
    );
    assert.equal(
        chatActivity({
            activity: { status: "idle" },
            awaiting_user_input: true,
        }).needsInput,
        true,
    );
    assert.equal(chatActivity(undefined).activity, "unknown");
});
