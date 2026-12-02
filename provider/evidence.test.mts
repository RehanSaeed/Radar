import { expect, test } from "vitest";
import assert from "node:assert/strict";
import {
    classify,
    commentAuthors,
    missingCommentAvatarReferences,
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

test("comment avatars use returned identity metadata and counts exclude inactive content", () => {
    const metadata = {
        reviewers: [
            {
                displayName: "Reviewer",
                uniqueName: "r@example.test",
                imageUrl: "https://dev.azure.com/example/avatar",
            },
        ],
    };
    const comments = [
        {
            author: { displayName: "Reviewer", uniqueName: "r@example.test" },
            content: "One",
        },
        {
            author: { displayName: "Reviewer", uniqueName: "R@example.test" },
            content: "Two",
        },
        {
            author: { displayName: "Other" },
            content: "Deleted",
            isDeleted: true,
        },
    ];
    assert.deepEqual(
        commentAuthors(metadata, [
            { status: "Active", comments },
            { status: "Fixed", comments },
        ]),
        [
            {
                name: "Reviewer",
                count: 2,
                avatarUrl: "https://dev.azure.com/example/avatar",
            },
        ],
    );
    assert.equal(commentAuthors(metadata, null), null);
});

test("reviewer portraits only represent recorded non-owner votes", () => {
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
            { id: "group", vote: -5, displayName: "Team", isContainer: true },
        ],
    });
    assert.equal(participants.length, 2);
    assert.equal(participants[0].verdict, "Approved");
    assert.equal(participants[0].avatarUrl, "https://dev.azure.com/avatar");
    assert.equal(participants[1].isGroup, true);
});

test("comment and reviewer portraits retain linked Azure DevOps avatar metadata", () => {
    const avatar =
        "https://dev.azure.com/example/_apis/GraphProfile/MemberAvatars/synthetic";
    const reviewer = {
        id: "reviewer",
        displayName: "Synthetic reviewer",
        vote: 10,
        _links: { avatar: { href: avatar } },
    };
    const metadata = { reviewers: [reviewer] };
    const comments = [
        {
            author: { id: "reviewer", displayName: reviewer.displayName },
            content: "One",
        },
        {
            author: {
                id: "other",
                displayName: "Synthetic author",
                _links: reviewer._links,
            },
            content: "Two",
        },
    ];
    assert.deepEqual(
        commentAuthors(metadata, [{ status: "Active", comments }])?.map(
            (author) => author.avatarUrl,
        ),
        [avatar, avatar],
    );
    assert.equal(reviewParticipants(metadata)[0].avatarUrl, avatar);
    assert.equal(
        evidenceDetails(
            metadata,
            [],
            null,
            { organization: "o", project: "p", repository: "r" },
            url,
        ).reviewers[0].avatarUrl,
        avatar,
    );
    assert.equal(
        reviewParticipants({
            reviewers: [{ ...reviewer, imageUrl: avatar + "?direct" }],
        })[0].avatarUrl,
        avatar + "?direct",
    );
    expect(() =>
        commentAuthors({}, [
            {
                status: "Active",
                comments: [
                    {
                        content: "One",
                        author: { _links: { avatar: { href: 42 } } },
                    },
                ],
            },
        ]),
    ).toThrow();
});

test("later comment metadata fills a missing author portrait without losing counts", () => {
    const author = { id: "reviewer", displayName: "Synthetic reviewer" };
    const avatar = "https://dev.azure.com/example/avatar";
    assert.deepEqual(
        commentAuthors({}, [
            {
                status: "Active",
                comments: [
                    { author, content: "One" },
                    {
                        author: {
                            ...author,
                            _links: { avatar: { href: avatar } },
                        },
                        content: "Two",
                    },
                ],
            },
        ]),
        [{ name: author.displayName, count: 2, avatarUrl: avatar }],
    );
});

test("trimmed connector authors receive photo metadata only from matching thread and comment IDs", () => {
    const avatar = "https://dev.azure.com/example/avatar/one";
    const existing = "https://dev.azure.com/example/avatar/existing";
    const authors = commentAuthors(
        {
            createdBy: {
                displayName: "Existing author",
                imageUrl: existing,
            },
        },
        [
            {
                id: 1,
                status: "Active",
                comments: [
                    {
                        id: 1,
                        author: {
                            displayName: "Synthetic author",
                            uniqueName: "synthetic-author",
                        },
                        content: "One",
                    },
                    {
                        id: 2,
                        author: {
                            displayName: "Synthetic author",
                            uniqueName: "synthetic-author",
                        },
                        content: "Two",
                    },
                    {
                        id: 3,
                        author: {
                            displayName: "Existing author",
                        },
                        content: "Three",
                    },
                ],
            },
            {
                id: 2,
                status: "Active",
                comments: [
                    {
                        id: 1,
                        author: { displayName: "Unmatched author" },
                        content: "Four",
                    },
                ],
            },
        ],
        [
            {
                id: 1,
                comments: [
                    {
                        id: 2,
                        author: { _links: { avatar: { href: avatar } } },
                    },
                    { id: 3, author: { imageUrl: avatar } },
                ],
            },
            {
                id: 3,
                comments: [{ id: 1, author: { imageUrl: avatar } }],
            },
        ],
    );
    assert.deepEqual(authors, [
        { name: "Synthetic author", count: 2, avatarUrl: avatar },
        { name: "Existing author", count: 1, avatarUrl: existing },
        { name: "Unmatched author", count: 1, avatarUrl: null },
    ]);
    expect(() => commentAuthors({}, [], [{ comments: "invalid" }])).toThrow();
});

test("targeted avatar references include one identifiable comment per missing author", () => {
    const author = { displayName: "Shared name", uniqueName: "first" };
    const other = { displayName: author.displayName, uniqueName: "second" };
    const known = {
        id: "known",
        displayName: "Known",
        imageUrl: "https://dev.azure.com/example/avatar",
    };
    assert.deepEqual(
        missingCommentAvatarReferences({ reviewers: [known] }, [
            {
                id: 7,
                status: "Active",
                comments: [
                    { author, content: "Comment without an ID" },
                    { id: 2, author, content: "Representative" },
                    { id: 3, author, content: "Same author" },
                    { id: 4, author: other, content: "Distinct author" },
                    {
                        id: 5,
                        author: {
                            id: known.id,
                            displayName: known.displayName,
                        },
                        content: "Existing portrait",
                    },
                    {
                        id: 6,
                        author: { displayName: "Deleted" },
                        content: "Deleted",
                        isDeleted: true,
                    },
                    {
                        id: 7,
                        author: { displayName: "System" },
                        content: "System",
                        commentType: "System",
                    },
                ],
            },
            {
                id: 8,
                status: "Closed",
                comments: [{ id: 1, author: other, content: "Inactive" }],
            },
        ]),
        [
            { threadId: "7", commentId: "2" },
            { threadId: "7", commentId: "4" },
        ],
    );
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
