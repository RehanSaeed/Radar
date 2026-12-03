import { test } from "vitest";
import assert from "node:assert/strict";
import {
    deliverEstimateRequest,
    linkedChatWorkItems,
    prepareEstimateRequest,
    workItemIdentity,
} from "./estimates.mjs";
import type { Snapshot } from "../ui/contracts";
import { row, snapshot as makeSnapshot } from "../ui/test/fixtures";

const chat = {
    id: "native-session-id",
    url: "ghapp://session/chat",
    name: "Chat",
};
const scope = {
    organization: "example",
    project: "project",
    repository: "repo",
};
const items = [1, 2].map((id) => ({
    id,
    scope,
    url: "https://dev.azure.com/example/project/_workitems/edit/" + String(id),
}));
const snapshot = makeSnapshot({
    groups: [
        { id: "group", name: "Group", kind: "Coordinator", chats: [chat] },
    ],
    workItems: items,
    rows: [
        row({
            id: 1,
            url: "https://example.test/pr/1",
            sessions: [chat],
            scope,
            workItemIds: [1],
        }),
        row({
            id: 2,
            url: "https://example.test/pr/2",
            sessions: [chat],
            scope,
            workItemIds: [1, 2],
        }),
        row({
            id: 3,
            url: "https://example.test/pr/3",
            sessions: [{ url: "ghapp://other-chat", name: "Other" }],
            scope,
            workItemIds: [3],
        }),
    ],
});
const prepare = (
    data: Snapshot = snapshot,
    keys = items.map(workItemIdentity),
) => prepareEstimateRequest(data, chat.url, keys);

test("estimate requests include all of one chat's PRs, deduplicate items, and exclude other chats", () => {
    const request = prepare();
    assert.deepEqual(request.items, items);
    assert.equal(request.chat.id, chat.id);
    assert.match(request.message, /Preserve recorded Completed Work/);
    assert.match(request.message, /Use hours only where .* confirmed/);
    assert.match(request.message, /leave it unknown/);
});
test("estimate confirmation refuses changed scope and unresolvable chats", () => {
    assert.throws(
        () => prepare(snapshot, [workItemIdentity(items[0])]),
        /linked work items changed/,
    );
    assert.throws(
        () => prepare({ ...snapshot, groups: [] }),
        /no longer available/,
    );
    assert.throws(
        () => prepare({ ...snapshot, rows: [] }),
        /No directly linked work items/,
    );
});
test("same-numbered items in separate organizations are not mixed", () => {
    const other = {
        id: 1,
        scope: { ...scope, organization: "other" },
        url: "https://dev.azure.com/other/project/_workitems/edit/1",
    };
    const data = {
        ...snapshot,
        rows: [row({ sessions: [chat], scope: other.scope, workItemIds: [1] })],
        workItems: [...items, other],
    };
    assert.deepEqual(prepare(data, [workItemIdentity(other)]).items, [other]);
});
test("estimate requests exclude GitHub issues even when linked to the same chat", () => {
    const github = {
        id: 17,
        scope: {
            provider: "github",
            account: "selected",
            organization: "example",
            project: "repo",
            repository: "repo",
        },
        url: "https://github.com/example/repo/issues/17",
    };
    const githubRow = row({
        id: 17,
        url: "https://github.com/example/repo/pull/17",
        sessions: [chat],
        scope: github.scope,
        workItemIds: [17],
    });
    const data = {
        ...snapshot,
        workItems: [...items, github],
        rows: [...snapshot.rows, githubRow],
    };
    assert.deepEqual(prepare(data).items, items);
    assert.throws(
        () => prepare(data, [...items, github].map(workItemIdentity)),
        /linked work items changed/,
    );
    assert.throws(
        () =>
            prepareEstimateRequest(
                { ...data, rows: [githubRow] },
                chat.url,
                [],
            ),
        /No directly linked work items/,
    );
});
test("linked items distinguish GitHub repositories and preserve legacy Azure scopes", () => {
    const githubScope = {
        provider: "github",
        account: "selected",
        organization: "example",
        project: "repo",
        repository: "repo",
    };
    const github = {
        id: 1,
        scope: githubScope,
        url: "https://github.com/example/repo/issues/1",
    };
    const other = {
        ...github,
        scope: { ...githubScope, repository: "other" },
        url: "https://github.com/example/other/issues/1",
    };
    assert.deepEqual(
        linkedChatWorkItems(
            [row({ scope: githubScope, workItemIds: [1] })],
            [items[0], other, github],
        ),
        [github],
    );
    assert.deepEqual(
        linkedChatWorkItems(
            [
                row({
                    scope: { ...scope, provider: "azure-devops" },
                    workItemIds: [1],
                }),
            ],
            [items[0]],
        ),
        [items[0]],
    );
});
test("Removed items are absent from confirmed estimate scopes and surviving items remain addressable", () => {
    const data = {
        ...snapshot,
        workItems: [
            { ...items[0], state: "Removed" },
            { ...items[1], state: "Active" },
        ],
    };
    const request = prepare(data, [workItemIdentity(items[1])]);
    assert.deepEqual(
        request.items.map((item) => item.id),
        [2],
    );
    assert.throws(() => prepare(data), /linked work items changed/);
});
test("shared-PR cards do not include another chat's unrelated work", () => {
    const other = { id: "other", name: "Other", url: "ghapp://session/other" };
    const data = {
        ...snapshot,
        groups: [
            {
                id: "group",
                name: "Group",
                kind: "Coordinator",
                chats: [chat, other],
            },
        ],
        rows: [
            row({
                url: "https://github.com/microsoft/example/pull/1",
                sessions: [chat, other],
                scope,
                workItemIds: [1],
            }),
            row({
                url: "https://github.com/microsoft/example/pull/2",
                sessions: [other],
                scope,
                workItemIds: [2],
            }),
        ],
    };
    assert.deepEqual(prepare(data, [workItemIdentity(items[0])]).items, [
        items[0],
    ]);
    assert.deepEqual(
        prepareEstimateRequest(data, other.url, items.map(workItemIdentity))
            .items,
        items,
    );
});
test("one native submission reports request submission, not completed estimate updates", async () => {
    let calls = 0;
    const result = await deliverEstimateRequest(prepare(), (args) => {
        calls++;
        assert.equal(args.session_id, chat.id);
        assert.equal(args.delivery_mode, "immediate");
        return Promise.resolve({
            resultType: "success",
            textResultForLlm: '{"status":"accepted"}',
        });
    });
    assert.equal(calls, 1);
    assert.equal(result.status, "submitted");
    assert.equal(result.count, 2);
});
test("denied and uncertain sends are never retried or reported as submitted", async () => {
    for (const result of [
        { resultType: "failure", error: "Permission denied" },
        {
            resultType: "success",
            textResultForLlm: '{"success":false,"message":"Denied"}',
        },
    ]) {
        let calls = 0;
        await assert.rejects(
            deliverEstimateRequest(prepare(), () => {
                calls++;
                return Promise.resolve(result);
            }),
            /denied/i,
        );
        assert.equal(calls, 1);
    }
    let calls = 0;
    await assert.rejects(
        deliverEstimateRequest(prepare(), () => {
            calls++;
            return Promise.reject(new Error("Connection lost after dispatch"));
        }),
        /Connection lost/,
    );
    assert.equal(calls, 1);
    await assert.rejects(
        deliverEstimateRequest(prepare(), () =>
            Promise.resolve({
                resultType: "success",
                textResultForLlm: '{"status":"blocked"}',
            }),
        ),
        /unconfirmed delivery status/,
    );
});
test("malformed native delivery responses are rejected", async () => {
    await assert.rejects(
        deliverEstimateRequest(prepare(), () =>
            Promise.resolve({
                resultType: "success",
                textResultForLlm: '{"status":123}',
            }),
        ),
    );
    await assert.rejects(
        deliverEstimateRequest(prepare(), () => Promise.resolve(null)),
    );
});
test("native delivery accepts nullable optional fields and reports structured errors", async () => {
    const receipt = await deliverEstimateRequest(prepare(), () =>
        Promise.resolve({
            resultType: "success",
            error: null,
            textResultForLlm: '{"status":"accepted","error":null}',
        }),
    );
    assert.equal(receipt.status, "submitted");
    await assert.rejects(
        deliverEstimateRequest(prepare(), () =>
            Promise.resolve({
                resultType: "failure",
                error: { message: "Denied" },
            }),
        ),
        /Denied/,
    );
});
