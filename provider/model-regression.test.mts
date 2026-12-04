import { test } from "vitest";
import assert from "node:assert/strict";
import {
    activityCalendar,
    classify,
    columns,
    evidenceDetails,
    groupChatPrs,
    parseResult,
    retainChecks,
    validateConfig,
    visibleColumns,
} from "./model.mjs";
import {
    dashboardGroups,
    githubCalendar,
    prUrl,
    readinessArcs,
    refreshSelection,
    selectedGroupRows,
} from "./model.mjs";

test("automatic refresh rotates one PR at a time and does not starve failing PRs", () => {
    const config = {
        organization: "example",
        project: "project",
        repository: "repo",
        prs: [{ id: 1 }, { id: 2 }, { id: 3 }],
    };
    const now = Date.parse("2026-11-26T12:00:00Z");
    const previous: {
        updatedAt: string;
        rows: {
            url: string;
            observedAt: string;
            lastAttemptedAt?: string;
            stale?: boolean;
        }[];
    } = {
        updatedAt: new Date(now - 30000).toISOString(),
        rows: config.prs.map((pr) => ({
            url: prUrl(config, pr.id),
            observedAt: new Date(now - pr.id * 60000).toISOString(),
        })),
    };
    const first = refreshSelection(config, previous, false, now);
    assert.deepEqual([...first.urls], [prUrl(config, 3)]);
    assert.equal(first.refreshWorkItems, false);
    previous.rows[2].lastAttemptedAt = new Date(now).toISOString();
    previous.rows[2].stale = true;
    assert.deepEqual(
        [...refreshSelection(config, previous, false, now).urls],
        [prUrl(config, 2)],
    );
    assert.equal(refreshSelection(config, previous, true, now).urls.size, 3);
    assert.equal(
        refreshSelection(config, previous, true, now).refreshWorkItems,
        true,
    );
    assert.equal(
        refreshSelection(
            config,
            {
                ...previous,
                workItemsAttemptedAt: new Date(now - 600000).toISOString(),
            },
            false,
            now,
        ).refreshWorkItems,
        true,
    );
});

test("active cards omit terminal PRs but retain unknown and stale active associations and source history", () => {
    const groups = [{ id: "group", chats: [{ id: "chat" }] }];
    const rows = [
        "Active",
        "Completed",
        "Abandoned",
        "merged",
        "closed",
        "Unavailable",
        "Draft",
    ].map((status, index) => ({
        url: `https://example.test/pr/${String(index)}`,
        status,
        stale: true,
        sessions: [{ id: "chat" }],
    }));
    assert.deepEqual(
        groupChatPrs(groups, rows)[0].prs.map((row) => row.status),
        ["Active", "Unavailable", "Draft"],
    );
    assert.equal(rows.length, 7);
});

test("readiness arcs have closed annular boundaries, handle a full ring and preserve proportions", () => {
    const segments = readinessArcs({ green: 3, amber: 1, red: 1, gray: 0 });
    assert.deepEqual(
        segments.map((segment) => segment.fraction),
        [0.6, 0.2, 0.2],
    );
    assert.ok(
        segments.every(
            (segment) =>
                /^M/.test(segment.d) &&
                /Z$/.test(segment.d) &&
                !/NaN|Infinity/.test(segment.d),
        ),
    );
    assert.match(readinessArcs({ green: 8 })[0].d, /a34 34.*a24 24/);
    assert.deepEqual(readinessArcs({ green: 0, red: 0 }), []);
});
test("quarter-ring separators align on the axes without tapered angular gaps", () => {
    const segments = readinessArcs({ green: 1, amber: 1, red: 1, gray: 1 });
    for (const [index, segment] of segments.entries()) {
        assert.ok(segment.separator);
        const coordinates = segment.separator.match(
            /-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g,
        );
        assert.ok(coordinates);
        const [x1, y1, x2, y2] = coordinates.map(Number);
        assert.ok(Math.abs(Math.hypot(x2 - x1, y2 - y1) - 12) < 1e-9);
        assert.ok(
            index % 2
                ? Math.abs(y1 - 36) < 1e-9 && Math.abs(y2 - 36) < 1e-9
                : Math.abs(x1 - 36) < 1e-9 && Math.abs(x2 - 36) < 1e-9,
        );
    }
    assert.equal(readinessArcs({ green: 1 })[0].separator, null);
});
test("GitHub activity deduplicates account sources and distinguishes unavailable dates", () => {
    const source = {
        login: "account",
        url: "https://github.com/example",
        days: [{ date: "2026-11-26", count: 4 }],
    };
    const calendar = githubCalendar(
        {
            scope: "account",
            sources: [
                source,
                source,
                {
                    ...source,
                    login: "other-account",
                    days: [{ date: "2026-11-26", count: 2 }],
                },
            ],
        },
        [{ date: "2026-11-25" }, { date: "2026-11-26" }],
    );
    assert.ok(calendar);
    assert.deepEqual(
        calendar.days.map((day) => day.count),
        [null, 6],
    );
    assert.equal(githubCalendar(null, []), null);
    assert.equal(githubCalendar({ sources: [source] }, []), null);
    assert.equal(
        githubCalendar({ scope: "account", sources: [source], stale: true }, [])
            ?.partial,
        true,
    );
    assert.throws(
        () =>
            githubCalendar(
                {
                    scope: "account",
                    sources: [
                        {
                            ...source,
                            days: [{ date: "2026-11-26", count: -1 }],
                        },
                    ],
                },
                [],
            ),
        /invalid daily/,
    );
});

const pr = {
    lastMergeCommit: { commitId: "current" },
    reviewers: [],
    description: "",
};
const url = "https://dev.azure.com/example/project/_git/repo/pullrequest/1";
test("draft PRs hide auto-complete and review requests, including previously cached draft checks", () => {
    const draft = classify({ ...pr, isDraft: true }, [], null, {}, url);
    assert.ok(
        !visibleColumns(draft).some(([key]) =>
            ["autocomplete", "requested"].includes(key),
        ),
    );
    const cached = {
        ...draft,
        autocomplete: { color: "red", text: "Off" },
        requested: { color: "amber", text: "Draft" },
    };
    assert.ok(
        !visibleColumns(cached).some(([key]) =>
            ["autocomplete", "requested"].includes(key),
        ),
    );
    const active = classify({ ...pr, isDraft: false }, [], null, {}, url);
    assert.ok(visibleColumns(active).some(([key]) => key === "autocomplete"));
    assert.ok(visibleColumns(active).some(([key]) => key === "requested"));
});

test("connector errors and invalid configurations surface explicitly", () => {
    assert.throws(
        () =>
            parseResult({
                isError: true,
                content: [{ type: "text", text: "Permission denied" }],
            }),
        /Permission denied/,
    );
    assert.throws(() =>
        parseResult({ content: [{ type: "text", text: "not JSON" }] }),
    );
    assert.throws(
        () =>
            validateConfig({
                title: "Test",
                organization: "o",
                project: "p",
                repository: "r",
                prs: [{ id: 1 }, { id: 1 }],
                workItemIds: [],
            }),
        /unique/,
    );
    assert.deepEqual(
        parseResult({
            content: [
                { type: "text", text: '{"items":[]}' },
                {
                    type: "text",
                    text: "Diagnostic metadata, not part of the JSON result.",
                },
            ],
        }),
        { items: [] },
    );
});

test("build and auto-complete lead; optional screenshots come last and unknown stats are omitted", () => {
    assert.deepEqual(
        columns.slice(0, 2).map(([key]) => key),
        ["build", "autocomplete"],
    );
    const nonUi = classify(pr, [], null, { ui: false }, url);
    assert.equal(
        visibleColumns(nonUi).some(([key]) => key === "diff"),
        false,
    );
    assert.equal(
        visibleColumns(nonUi).some(([key]) => key === "screenshots"),
        false,
    );
    const checks = classify(pr, [], null, {}, url);
    assert.equal(
        visibleColumns(checks).some(([key]) => key === "diff"),
        false,
    );
    checks.diff = { color: "green", text: "Approved", detail: "Approved" };
    assert.equal(visibleColumns(checks).at(-1)?.[0], "diff");
    assert.deepEqual(
        columns.slice(-2).map(([key]) => key),
        ["screenshots", "diff"],
    );
});

test("calendar deduplicates shared records, includes resolved comments and groups dates in UTC", () => {
    const scope = { organization: "o", project: "p", repository: "r" };
    const evidence = evidenceDetails(
        { ...pr, pullRequestId: 7, creationDate: "2026-11-25T23:30:00-02:00" },
        [
            {
                id: 8,
                status: "Fixed",
                comments: [
                    {
                        id: 1,
                        content: "Resolved",
                        publishedDate: "2026-11-26T01:00:00Z",
                    },
                    {
                        id: 2,
                        content: "Deleted",
                        isDeleted: true,
                        publishedDate: "2026-11-26T01:00:00Z",
                    },
                ],
            },
        ],
        { items: [{ id: 9, queueTime: "2026-11-25T23:00:00Z" }] },
        scope,
        url,
    );
    const calendarEvidence = {
        events: evidence.events,
        activityPartial: evidence.activityPartial,
    };
    const calendar = activityCalendar(
        [{ evidence: calendarEvidence }, { evidence: calendarEvidence }],
        new Date("2026-11-26T12:00:00Z"),
    );
    assert.equal(calendar.total, 3);
    assert.equal(calendar.days.find((x) => x.date === "2026-11-26")?.count, 2);
    assert.equal(calendar.days.find((x) => x.date === "2026-11-25")?.count, 1);
    assert.equal(calendar.days[0].date, "2025-11-23");
    const historical = activityCalendar(
        [
            {
                evidence: {
                    events: [
                        {
                            id: "older",
                            date: "2026-01-03",
                            kind: "PR",
                            source: url,
                        },
                    ],
                    activityPartial: true,
                },
            },
        ],
        new Date("2026-11-26T12:00:00Z"),
    );
    assert.equal(
        historical.days.find((day) => day.date === "2026-01-03")?.count,
        1,
    );
    assert.equal(historical.partial, true);
    assert.equal(calendar.partial, false);
    assert.equal(activityCalendar([{}]).partial, true);
});

test("failed refreshes preserve only affected checks and their original observation", () => {
    const previous = {
        build: {
            color: "green",
            text: "Passed",
            observedAt: "old",
            revision: "old-head",
        },
    };
    const fresh = {
        build: { color: "gray", detail: "Read failed" },
        comments: { color: "green", text: "0 active comments" },
    };
    const retained = retainChecks(
        fresh,
        previous,
        ["build"],
        "new",
        "new-head",
    );
    assert.ok(retained.build);
    assert.equal(retained.build.color, "green");
    assert.equal(retained.build.stale, true);
    assert.equal(retained.build.observedAt, "old");
    assert.equal(retained.build.revision, "old-head");
    assert.equal(retained.build.refreshError, "Read failed");
    assert.equal(retained.comments, fresh.comments);
    assert.equal("stale" in previous.build, false);
});

test("shared PRs merge related chats without losing multi-PR tabs or unrelated chats", () => {
    const chats = ["original", "retry", "bridge", "unrelated"].map((id) => ({
        id,
        url: "copilot://chat/" + id,
    }));
    const first = {
        url: "https://github.com/microsoft/example/pull/1",
        sessions: [chats[0], chats[1], chats[2]],
    };
    const second = {
        url: "https://github.com/microsoft/example/pull/2",
        sessions: [chats[2]],
    };
    const cards = groupChatPrs([{ id: "group", chats }], [first, second]);
    assert.equal(cards.length, 2);
    assert.deepEqual(cards[0].prs, [first, second]);
    assert.deepEqual(cards[0].chats, chats.slice(0, 3));
    assert.deepEqual(cards[1].prs, []);
});

test("native IDs deduplicate chat aliases without treating missing URLs as a shared identity", () => {
    const first = { id: "one", url: "ghapp://sessions/one" },
        alias = { ...first, url: "ghapp://session/one" },
        other = { id: "two" };
    const row = {
        url: "https://github.com/microsoft/example/pull/1",
        sessions: [{ url: first.url }],
    };
    const cards = groupChatPrs(
        [{ id: "group", chats: [first, alias, other] }],
        [row],
    );
    assert.equal(cards.length, 2);
    assert.deepEqual(cards[0].prs, [row]);
    assert.deepEqual(cards[1].prs, []);
});

test("multiple PRs produce one chat card and keep distinct repositories with the same PR number", () => {
    const chat = { name: "Working", url: "copilot://chat/one" };
    const first = {
        id: 1,
        url: "https://github.com/example/first/pull/1",
        sessions: [chat],
    };
    const second = {
        id: 1,
        url: "https://github.com/example/second/pull/1",
        sessions: [chat],
    };
    const cards = groupChatPrs(
        [{ id: "group", chats: [chat, chat] }],
        [first, second, first],
    );
    assert.equal(cards.length, 1);
    assert.deepEqual(cards[0].prs, [first, second]);
});

test("chat grouping retains single-PR and unassociated chats without borrowing other chats' PRs", () => {
    const chats = [
        { url: "copilot://chat/one" },
        { url: "copilot://chat/two" },
    ];
    const row = { url, sessions: [chats[0]] };
    const cards = groupChatPrs([{ id: "group", chats }], [row]);
    assert.deepEqual(
        cards.map((card) => card.prs),
        [[row], []],
    );
    assert.deepEqual(
        cards.map((card) => card.groupId),
        ["group", "group"],
    );
});

test("cached project coordinators are not chat cards, but their PRs remain in the selected project", () => {
    const project = {
        id: "parent",
        name: "Project A",
        url: "ghapp://sessions/parent",
    };
    const child = {
        id: "child",
        name: "Actual chat",
        url: "ghapp://sessions/child",
    };
    const rows = [
        { id: 1, url: "https://example.test/pr/1", sessions: [project] },
        { id: 2, url: "https://example.test/pr/2", sessions: [child] },
        {
            id: 3,
            url: "https://example.test/pr/3",
            sessions: [{ id: "other", url: "ghapp://sessions/other" }],
        },
    ];
    const snapshot = {
        groups: [{ ...project, chats: [project, child] }],
        rows,
    };
    const groups = dashboardGroups(snapshot);
    assert.deepEqual(groups[0].chats, [child]);
    assert.deepEqual(
        groupChatPrs(groups, rows).map((card) => card.chat.id),
        ["child"],
    );
    assert.deepEqual(
        selectedGroupRows(groups, rows).map((row) => row.id),
        [1, 2],
    );
    assert.deepEqual(selectedGroupRows([], rows), []);
    assert.equal(snapshot.groups[0].chats.length, 2);
});

test("explicit PR associations cannot turn the configured project into a fallback chat", () => {
    const project = { name: "Project A", url: "ghapp://sessions/parent" };
    const child = { name: "Actual chat", url: "ghapp://sessions/child" };
    const snapshot = {
        config: { projectSession: project },
        rows: [
            { id: 1, sessions: [project] },
            { id: 2, sessions: [child] },
        ],
    };
    const groups = dashboardGroups(snapshot);
    assert.deepEqual(groups[0].chats, [child]);
    assert.deepEqual(
        selectedGroupRows(groups, snapshot.rows).map((row) => row.id),
        [1, 2],
    );
});
