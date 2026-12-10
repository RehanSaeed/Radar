import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import assert from "node:assert/strict";
import {
    classify,
    commentAuthors,
    evidenceDetails,
    reviewParticipants,
} from "./evidence.mjs";

test("rejects malformed reviewer votes instead of inferring readiness", () => {
    expect(() =>
        classify(
            { reviewers: [{ vote: "10" }] },
            [],
            null,
            {},
            "https://example.test/pr",
        ),
    ).toThrow();
});

test("rejects malformed build evidence instead of presenting it as complete", () => {
    expect(() =>
        evidenceDetails(
            {},
            [],
            { items: "invalid" },
            { organization: "o", project: "p", repository: "r" },
            "https://example.test/pr",
        ),
    ).toThrow();
});

const pr = {
    lastMergeCommit: { commitId: "current" },
    reviewers: [],
    description: "",
};
const url = "https://dev.azure.com/example/project/_git/repo/pullrequest/1";
const classifyBuilds = (items: unknown[], extra = {}) =>
    classify(pr, [], { items, ...extra }, { ui: true }, url);

test("old successful builds do not turn current-merge status green", () => {
    assert.equal(
        classifyBuilds([
            {
                definitionId: 1,
                sourceVersion: "old",
                status: "Completed",
                result: "Succeeded",
            },
        ]).build.color,
        "gray",
    );
});

test("uses newest run per definition while retaining failures in other pipelines", () => {
    const build = { sourceVersion: "current", status: "Completed" };
    const items = [
        {
            ...build,
            definitionId: 1,
            queueTime: "2026-11-26T14:00:00Z",
            result: "Succeeded",
        },
        {
            ...build,
            definitionId: 1,
            queueTime: "2026-11-26T13:00:00Z",
            result: "Failed",
        },
        {
            ...build,
            definitionId: 2,
            queueTime: "2026-11-26T14:00:00Z",
            result: "Failed",
        },
    ];
    assert.equal(classifyBuilds(items).build.color, "red");
    assert.equal(classifyBuilds(items.slice(0, 2)).build.color, "green");
    assert.equal(
        classifyBuilds(items.slice(0, 2), { continuationToken: "more" }).build
            .color,
        "amber",
    );
});

test("completed builds without a successful result remain unknown", () => {
    for (const result of [null, "Unknown", "None"]) {
        assert.equal(
            classifyBuilds([
                { sourceVersion: "current", status: "Completed", result },
            ]).build.color,
            "gray",
        );
    }
});

test("review rejection wins over approval and missing required votes remain pending", () => {
    const make = (reviewers: unknown[]) =>
        classify({ ...pr, reviewers }, [], { items: [] }, {}, url);
    assert.equal(
        make([
            { id: "a", vote: 10 },
            { id: "b", vote: -5 },
        ]).reviewers.color,
        "red",
    );
    assert.equal(
        make([
            { id: "a", vote: 10 },
            { id: "b", vote: 0, isRequired: true },
        ]).reviewers.color,
        "amber",
    );
    assert.equal(make([{ id: "a", vote: 10 }]).reviewers.color, "gray");
    assert.equal(
        make([{ id: "a", vote: 10, isRequired: true }]).reviewers.color,
        "green",
    );
    assert.equal(
        make([
            { id: "a", vote: 0, isRequired: true },
            { id: "b", vote: 0, isRequired: true },
        ]).reviewers.color,
        "red",
    );
    assert.equal(
        make([
            { id: "a", vote: 10, isRequired: true },
            { id: "b", vote: -5 },
        ]).reviewers.color,
        "red",
    );
});

test("comments count active threads and exclude deleted and system messages", () => {
    const result = classify(
        pr,
        [
            {
                status: "Active",
                comments: [
                    { content: "Finding" },
                    { content: "Reply" },
                    { content: "System", commentType: "System" },
                    { content: "Deleted", isDeleted: true },
                ],
            },
            { status: "Fixed", comments: [{ content: "Old finding" }] },
        ],
        null,
        {},
        url,
    );
    assert.equal(result.comments.text, "2 active comments");
    assert.equal(result.comments.color, "red");
    assert.equal(classify(pr, null, null, {}, url).comments.color, "gray");
});

test("empty active comments report zero only once", () => {
    const result = classify(
        pr,
        [{ status: "Fixed", comments: [{ content: "Resolved" }] }],
        null,
        {},
        url,
    );
    assert.equal(result.comments.text, "0 active comments");
});

test("pending and unknown thread statuses do not establish zero unresolved threads", () => {
    assert.equal(
        classify(pr, [{ status: "Pending" }], null, {}, url).comments.color,
        "red",
    );
    for (const status of [null, "Unknown", "Unexpected"]) {
        assert.equal(
            classify(pr, [{ status }], null, {}, url).comments.color,
            "gray",
        );
    }
});

test("non-UI work and missing policies are not inferred green", () => {
    const result = classify(
        {
            ...pr,
            description: "![Screenshot](https://example.test/image.png)",
            autoCompleteSetBy: { id: "owner" },
        },
        [],
        null,
        { ui: false },
        url,
    );
    assert.equal(result.diff.text, "Not applicable");
    assert.equal(result.screenshots.text, "Not applicable");
    assert.equal(result.presence.color, "gray");
    assert.equal(result.autocomplete.text, "On");
});

test("comment authors count active content and pass through MCP avatar links", () => {
    const avatar = "https://dev.azure.com/example/avatar";
    const comments = [
        {
            author: {
                displayName: "Reviewer",
                uniqueName: "r@example.test",
                imageUrl: avatar,
            },
            content: "One",
        },
        {
            author: {
                displayName: "Reviewer",
                uniqueName: "R@example.test",
                _links: { avatar: { href: avatar } },
            },
            content: "Two",
        },
        {
            author: { displayName: "Other" },
            content: "Deleted",
            isDeleted: true,
        },
    ];
    assert.deepEqual(
        commentAuthors({}, [
            { status: "Active", comments },
            { status: "Fixed", comments },
        ]),
        [
            {
                name: "Reviewer",
                count: 2,
                avatarUrl: avatar,
                avatarFallbackUrl: `https://www.gravatar.com/avatar/${createHash("sha256").update("r@example.test").digest("hex")}?d=404&s=80`,
            },
        ],
    );
    assert.equal(commentAuthors({}, null), null);
});

test("reviewer portraits only represent recorded non-owner votes and keep only Azure DevOps avatar links", () => {
    const participants = reviewParticipants({
        createdBy: { id: "owner" },
        reviewers: [
            { id: "owner", vote: 10, displayName: "Author" },
            { id: "pending", vote: 0, displayName: "Pending" },
            {
                id: "reviewer",
                vote: 10,
                displayName: "Reviewer",
                imageUrl: "https://dev.azure.com/avatar",
            },
            {
                id: "group",
                vote: -5,
                displayName: "Team",
                isContainer: true,
                imageUrl: "https://www.gravatar.com/avatar/1",
            },
        ],
    });
    assert.equal(participants.length, 2);
    assert.equal(participants[0].verdict, "Approved");
    assert.equal(participants[0].avatarUrl, "https://dev.azure.com/avatar");
    assert.equal(participants[1].avatarUrl, null);
    assert.equal(participants[1].avatarFallbackUrl, null);
    assert.equal(participants[1].isGroup, true);
});

test("reviewer details are summarized without raw votes or long group names", () => {
    const checks = classify(
        {
            ...pr,
            reviewers: [
                {
                    id: "team",
                    displayName: "[TEAM FOUNDATION]\\Team",
                    vote: 10,
                },
            ],
        },
        [],
        null,
        {},
        url,
    );
    assert.doesNotMatch(
        checks.reviewers.detail,
        /TEAM FOUNDATION|vote 10|policy compliance/,
    );
    assert.match(checks.reviewers.detail, /1 approved/);
});

test("build status distinguishes failed runs from stopped runs", () => {
    assert.equal(
        classifyBuilds([
            {
                id: 1,
                definitionId: 1,
                sourceVersion: "current",
                status: "Completed",
                result: "Failed",
            },
        ]).build.text,
        "1 failed",
    );
    assert.equal(
        classifyBuilds([
            {
                id: 1,
                definitionId: 1,
                sourceVersion: "current",
                status: "Completed",
                result: "Canceled",
            },
        ]).build.text,
        "1 stopped",
    );
});
