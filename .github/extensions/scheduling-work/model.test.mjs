import test from "node:test";
import assert from "node:assert/strict";
import { activityCalendar, autocompleteArguments, changeAutocomplete, chatActivity, classify, columns, commentAuthors, evidenceDetails, groupChatPrs, groupSessions, groupWorkItems, parseNativeResult, parseResult, prPresentation, remainingWorkTotal, retainChecks, retainWorkItems, retryInterruptedRead, reviewApprovalText, reviewParticipants, validateConfig, visibleColumns, workGrid, workItemRecord, workMosaic, workProgress } from "./model.mjs";
import { dashboardGroups, githubCalendar, isRemovedWorkItem, prUrl, readinessArcs, refreshSelection, selectedGroupRows } from "./model.mjs";

test("automatic refresh rotates one PR at a time and does not starve failing PRs", () => {
    const config = { organization: "example", project: "project", repository: "repo", prs: [{ id: 1 }, { id: 2 }, { id: 3 }] };
    const now = Date.parse("2026-11-26T12:00:00Z");
    const previous = { updatedAt: new Date(now - 30000).toISOString(), rows: config.prs.map(pr => ({ url: prUrl(config, pr.id), observedAt: new Date(now - pr.id * 60000).toISOString() })) };
    const first = refreshSelection(config, previous, false, now);
    assert.deepEqual([...first.urls], [prUrl(config, 3)]);
    assert.equal(first.refreshWorkItems, false);
    previous.rows[2].lastAttemptedAt = new Date(now).toISOString();
    previous.rows[2].stale = true;
    assert.deepEqual([...refreshSelection(config, previous, false, now).urls], [prUrl(config, 2)]);
    assert.equal(refreshSelection(config, previous, true, now).urls.size, 3);
    assert.equal(refreshSelection(config, previous, true, now).refreshWorkItems, true);
    assert.equal(refreshSelection(config, { ...previous, workItemsAttemptedAt: new Date(now - 600000).toISOString() }, false, now).refreshWorkItems, true);
});

test("shared PRs merge related chats without losing multi-PR tabs or unrelated chats", () => {
    const chats = ["original", "retry", "bridge", "unrelated"].map(id => ({ id, url: "copilot://chat/" + id }));
    const first = { url: "https://github.com/microsoft/example/pull/1", sessions: [chats[0], chats[1], chats[2]] };
    const second = { url: "https://github.com/microsoft/example/pull/2", sessions: [chats[2]] };
    const cards = groupChatPrs([{ id: "group", chats }], [first, second]);
    assert.equal(cards.length, 2);
    assert.deepEqual(cards[0].prs, [first, second]);
    assert.deepEqual(cards[0].chats, chats.slice(0, 3));
    assert.deepEqual(cards[1].prs, []);
});
test("native IDs deduplicate chat aliases without treating missing URLs as a shared identity", () => {
    const first = { id: "one", url: "ghapp://sessions/one" }, alias = { ...first, url: "ghapp://session/one" }, other = { id: "two" };
    const row = { url: "https://github.com/microsoft/example/pull/1", sessions: [{ url: first.url }] };
    const cards = groupChatPrs([{ id: "group", chats: [first, alias, other] }], [row]);
    assert.equal(cards.length, 2);
    assert.deepEqual(cards[0].prs, [row]);
    assert.deepEqual(cards[1].prs, []);
});
test("readiness arcs have closed annular boundaries, handle a full ring and preserve proportions", () => {
    const segments = readinessArcs({ green: 3, amber: 1, red: 1, gray: 0 });
    assert.deepEqual(segments.map(segment => segment.fraction), [.6, .2, .2]);
    assert.ok(segments.every(segment => /^M/.test(segment.d) && /Z$/.test(segment.d) && !/NaN|Infinity/.test(segment.d)));
    assert.match(readinessArcs({ green: 8 })[0].d, /a34 34.*a24 24/);
    assert.deepEqual(readinessArcs({ green: 0, red: 0 }), []);
});
test("quarter-ring separators align on the axes without tapered angular gaps", () => {
    const segments = readinessArcs({ green: 1, amber: 1, red: 1, gray: 1 });
    for (const [index, segment] of segments.entries()) {
        const [x1, y1, x2, y2] = segment.separator.match(/-?\d+(?:\.\d+)?(?:e[+-]?\d+)?/g).map(Number);
        assert.ok(Math.abs(Math.hypot(x2 - x1, y2 - y1) - 12) < 1e-9);
        assert.ok(index % 2 ? Math.abs(y1 - 36) < 1e-9 && Math.abs(y2 - 36) < 1e-9 : Math.abs(x1 - 36) < 1e-9 && Math.abs(x2 - 36) < 1e-9);
    }
    assert.equal(readinessArcs({ green: 1 })[0].separator, null);
});
test("GitHub activity deduplicates account/organization sources and distinguishes unavailable dates", () => {
    const source = { login: "account", organization: "microsoft", days: [{ date: "2026-11-26", count: 4 }] };
    const calendar = githubCalendar({ sources: [source, source, { ...source, organization: "Azure", days: [{ date: "2026-11-26", count: 2 }] }] }, [{ date: "2026-11-25" }, { date: "2026-11-26" }]);
    assert.deepEqual(calendar.days.map(day => day.count), [null, 6]);
    assert.equal(githubCalendar(null, []), null);
    assert.equal(githubCalendar({ sources: [source], stale: true }, []).partial, true);
    assert.throws(() => githubCalendar({ sources: [{ ...source, days: [{ date: "2026-11-26", count: -1 }] }] }, []), /invalid daily/);
});
test("Removed work-item states are excluded without hiding completed items", () => {
    assert.equal(isRemovedWorkItem({ state: " Removed " }), true);
    for (const state of ["Closed", "Done", "Active", undefined]) assert.equal(isRemovedWorkItem({ state }), false);
});

const pr = { lastMergeCommit: { commitId: "current" }, reviewers: [], description: "" };
const url = "https://dev.azure.com/example/project/_git/repo/pullrequest/1";
const classifyBuilds = (items, extra = {}) => classify(pr, [], { items, ...extra }, { ui: true }, url);
test("draft PRs hide auto-complete and review requests, including previously cached draft checks", () => {
    const draft = classify({ ...pr, isDraft: true }, [], null, {}, url);
    assert.ok(!visibleColumns(draft).some(([key]) => ["autocomplete", "requested"].includes(key)));
    const cached = { ...draft, autocomplete: { color: "red", text: "Off" }, requested: { color: "amber", text: "Draft" } };
    assert.ok(!visibleColumns(cached).some(([key]) => ["autocomplete", "requested"].includes(key)));
    const active = classify({ ...pr, isDraft: false }, [], null, {}, url);
    assert.ok(visibleColumns(active).some(([key]) => key === "autocomplete"));
    assert.ok(visibleColumns(active).some(([key]) => key === "requested"));
});

test("multiple PRs produce one chat card and keep distinct repositories with the same PR number", () => {
    const chat = { name: "Working", url: "copilot://chat/one" };
    const first = { id: 1, url: "https://github.com/example/first/pull/1", sessions: [chat] };
    const second = { id: 1, url: "https://github.com/example/second/pull/1", sessions: [chat] };
    const cards = groupChatPrs([{ id: "group", chats: [chat, chat] }], [first, second, first]);
    assert.equal(cards.length, 1);
    assert.deepEqual(cards[0].prs, [first, second]);
});
test("chat grouping retains single-PR and unassociated chats without borrowing other chats' PRs", () => {
    const chats = [{ url: "copilot://chat/one" }, { url: "copilot://chat/two" }];
    const row = { url, sessions: [chats[0]] };
    const cards = groupChatPrs([{ id: "group", chats }], [row]);
    assert.deepEqual(cards.map(card => card.prs), [[row], []]);
    assert.deepEqual(cards.map(card => card.groupId), ["group", "group"]);
});

test("old successful builds do not turn current-merge status green", () => {
    assert.equal(classifyBuilds([{ definitionId: 1, sourceVersion: "old", status: "Completed", result: "Succeeded" }]).build.color, "gray");
});
test("uses newest run per definition while retaining failures in other pipelines", () => {
    const build = { sourceVersion: "current", status: "Completed" };
    const items = [
        { ...build, definitionId: 1, queueTime: "2026-11-26T14:00:00Z", result: "Succeeded" },
        { ...build, definitionId: 1, queueTime: "2026-11-26T13:00:00Z", result: "Failed" },
        { ...build, definitionId: 2, queueTime: "2026-11-26T14:00:00Z", result: "Failed" },
    ];
    assert.equal(classifyBuilds(items).build.color, "red");
    assert.equal(classifyBuilds(items.slice(0, 2)).build.color, "green");
    assert.equal(classifyBuilds(items.slice(0, 2), { continuationToken: "more" }).build.color, "amber");
});
test("review rejection wins over approval and missing required votes remain pending", () => {
    const make = reviewers => classify({ ...pr, reviewers }, [], { items: [] }, {}, url);
    assert.equal(make([{ id: "a", vote: 10 }, { id: "b", vote: -5 }]).reviewers.color, "red");
    assert.equal(make([{ id: "a", vote: 10 }, { id: "b", vote: 0, isRequired: true }]).reviewers.color, "amber");
    assert.equal(make([{ id: "a", vote: 10 }]).reviewers.color, "gray");
    assert.equal(make([{ id: "a", vote: 10, isRequired: true }]).reviewers.color, "green");
    assert.equal(make([{ id: "a", vote: 0, isRequired: true }, { id: "b", vote: 0, isRequired: true }]).reviewers.color, "red");
    assert.equal(make([{ id: "a", vote: 10, isRequired: true }, { id: "b", vote: -5 }]).reviewers.color, "red");
});
test("comments count active threads and exclude deleted and system messages", () => {
    const result = classify(pr, [
        { status: "Active", comments: [{ content: "Finding" }, { content: "Reply" }, { content: "System", commentType: "System" }, { content: "Deleted", isDeleted: true }] },
        { status: "Fixed", comments: [{ content: "Old finding" }] },
    ], null, {}, url);
    assert.equal(result.comments.text, "2 active comments");
    assert.equal(result.comments.color, "red");
    assert.equal(classify(pr, null, null, {}, url).comments.color, "gray");
});
test("required approval counts exclude optional votes and retain blockers", () => {
    assert.equal(reviewApprovalText([{ required: true, vote: 0 }, { required: true, vote: null }, { required: true, vote: 5 }, { required: false, vote: 10 }]), "2 required approvals remaining");
    assert.equal(reviewApprovalText([{ required: true, vote: 0 }]), "1 required approval remaining");
    assert.equal(reviewApprovalText([{ required: true, vote: 10 }, { required: false, vote: -5 }]), "0 required approvals remaining · 1 changes requested");
    assert.equal(reviewApprovalText([{ required: false, vote: 10 }]), "Required approval count unavailable");
});
test("empty active comments report zero only once", () => {
    const result = classify(pr, [{ status: "Fixed", comments: [{ content: "Resolved" }] }], null, {}, url);
    assert.equal(result.comments.text, "0 active comments");
});
test("non-UI work and missing policies are not inferred green", () => {
    const result = classify({ ...pr, description: "![Screenshot](https://example.test/image.png)", autoCompleteSetBy: { id: "owner" } }, [], null, { ui: false }, url);
    assert.equal(result.diff.text, "Not applicable");
    assert.equal(result.screenshots.text, "Not applicable");
    assert.equal(result.presence.color, "gray");
    assert.equal(result.autocomplete.text, "On");
});
test("connector errors and invalid configurations surface explicitly", () => {
    assert.throws(() => parseResult({ isError: true, content: [{ type: "text", text: "Permission denied" }] }), /Permission denied/);
    assert.throws(() => parseResult({ content: [{ type: "text", text: "not JSON" }] }));
    assert.throws(() => validateConfig({ title: "Test", organization: "o", project: "p", repository: "r", prs: [{ id: 1 }, { id: 1 }], workItemIds: [] }), /unique/);
    assert.deepEqual(parseResult({ content: [{ type: "text", text: "{\"items\":[]}" }, { type: "text", text: "Diagnostic metadata, not part of the JSON result." }] }), { items: [] });
});
test("comment avatars use returned identity metadata and counts exclude inactive content", () => {
    const metadata = { reviewers: [{ displayName: "Reviewer", uniqueName: "r@example.test", imageUrl: "https://dev.azure.com/example/avatar" }] };
    const comments = [
        { author: { displayName: "Reviewer", uniqueName: "r@example.test" }, content: "One" },
        { author: { displayName: "Reviewer", uniqueName: "R@example.test" }, content: "Two" },
        { author: { displayName: "Other" }, content: "Deleted", isDeleted: true },
    ];
    assert.deepEqual(commentAuthors(metadata, [{ status: "Active", comments }, { status: "Fixed", comments }]), [
        { name: "Reviewer", count: 2, avatarUrl: "https://dev.azure.com/example/avatar" },
    ]);
    assert.equal(commentAuthors(metadata, null), null);
});
test("groups follow coordinator relationships, not shared repository container IDs", () => {
    const groups = groupSessions([
        { id: "parent", type: "chat", title: "Project A", app_url: "ghapp://sessions/parent" },
        { id: "child", type: "session", project_id: "repo", coordinating_creator_session_id: "parent" },
        { id: "other", type: "session", project_id: "repo" },
        { id: "self", type: "chat" },
    ], "self");
    assert.deepEqual(groups[0].chats.map(x => x.id), ["child"]);
    assert.equal(groups[0].url, "ghapp://sessions/parent");
    assert.equal(groups[1].id, "ungrouped");
    assert.deepEqual(groups[1].chats.map(x => x.id), ["other"]);
});
test("cached project coordinators are not chat cards, but their PRs remain in the selected project", () => {
    const project = { id: "parent", name: "Project A", url: "ghapp://sessions/parent" };
    const child = { id: "child", name: "Actual chat", url: "ghapp://sessions/child" };
    const rows = [
        { id: 1, url: "https://example.test/pr/1", sessions: [project] },
        { id: 2, url: "https://example.test/pr/2", sessions: [child] },
        { id: 3, url: "https://example.test/pr/3", sessions: [{ id: "other", url: "ghapp://sessions/other" }] },
    ];
    const snapshot = { groups: [{ ...project, chats: [project, child] }], rows };
    const groups = dashboardGroups(snapshot);
    assert.deepEqual(groups[0].chats, [child]);
    assert.deepEqual(groupChatPrs(groups, rows).map(card => card.chat.id), ["child"]);
    assert.deepEqual(selectedGroupRows(groups, rows).map(row => row.id), [1, 2]);
    assert.deepEqual(selectedGroupRows([], rows), []);
    assert.equal(snapshot.groups[0].chats.length, 2);
});
test("explicit PR associations cannot turn the configured project into a fallback chat", () => {
    const project = { name: "Project A", url: "ghapp://sessions/parent" };
    const child = { name: "Actual chat", url: "ghapp://sessions/child" };
    const snapshot = { config: { projectSession: project }, rows: [
        { id: 1, sessions: [project] }, { id: 2, sessions: [child] },
    ] };
    const groups = dashboardGroups(snapshot);
    assert.deepEqual(groups[0].chats, [child]);
    assert.deepEqual(selectedGroupRows(groups, snapshot.rows).map(row => row.id), [1, 2]);
});
test("native discovery parses the app's documented text envelope and propagates denials", () => {
    assert.deepEqual(parseNativeResult("Found 1 item(s):\n[{\"id\":\"a\"}]"), [{ id: "a" }]);
    assert.throws(() => parseNativeResult({ resultType: "denied", textResultForLlm: "Denied" }), /Denied/);
});
test("reviewer portraits only represent recorded non-owner votes", () => {
    const participants = reviewParticipants({ createdBy: { id: "owner" }, reviewers: [
        { id: "owner", vote: 10, displayName: "Author" },
        { id: "pending", vote: 0, displayName: "Pending" },
        { id: "reviewer", vote: 10, displayName: "Reviewer", imageUrl: "https://dev.azure.com/avatar" },
        { id: "group", vote: -5, displayName: "Team", isContainer: true },
    ] });
    assert.equal(participants.length, 2);
    assert.equal(participants[0].verdict, "Approved");
    assert.equal(participants[0].avatarUrl, "https://dev.azure.com/avatar");
    assert.equal(participants[1].isGroup, true);
});
test("build and auto-complete lead; optional screenshots come last and unknown stats are omitted", () => {
    assert.deepEqual(columns.slice(0, 2).map(([key]) => key), ["build", "autocomplete"]);
    const nonUi = classify(pr, [], null, { ui: false }, url);
    assert.equal(visibleColumns(nonUi).some(([key]) => key === "diff"), false);
    assert.equal(visibleColumns(nonUi).some(([key]) => key === "screenshots"), false);
    const checks=classify(pr, [], null, {}, url);
    assert.equal(visibleColumns(checks).some(([key]) => key === "diff"), false);
    checks.diff={color:"green",text:"Approved"};
    assert.equal(visibleColumns(checks).at(-1)[0], "diff");
    assert.deepEqual(columns.slice(-2).map(([key])=>key), ["screenshots","diff"]);
});
test("only a confirmed conflicts merge state gets the conflict treatment", () => {
    assert.equal(prPresentation("Active", "Conflicts").conflict, true);
    assert.equal(prPresentation("Active", "Succeeded").conflict, false);
    assert.equal(prPresentation("Active", "Succeeded").label, "Active");
    assert.equal(prPresentation("Draft", "Queued").conflict, false);
    assert.equal(prPresentation("Completed", "Succeeded").tone, "completed");
});
test("calendar deduplicates shared records, includes resolved comments and groups dates in UTC", () => {
    const scope = { organization: "o", project: "p", repository: "r" };
    const evidence = evidenceDetails({ ...pr, pullRequestId: 7, creationDate: "2026-11-25T23:30:00-02:00" }, [
        { id: 8, status: "Fixed", comments: [{ id: 1, content: "Resolved", publishedDate: "2026-11-26T01:00:00Z" }, { id: 2, content: "Deleted", isDeleted: true, publishedDate: "2026-11-26T01:00:00Z" }] },
    ], { items: [{ id: 9, queueTime: "2026-11-25T23:00:00Z" }] }, scope, url);
    const calendar = activityCalendar([{ evidence }, { evidence }], new Date("2026-11-26T12:00:00Z"));
    assert.equal(calendar.total, 3);
    assert.equal(calendar.days.find(x => x.date === "2026-11-26").count, 2);
    assert.equal(calendar.days.find(x => x.date === "2026-11-25").count, 1);
    assert.equal(calendar.days[0].date, "2025-11-23");
    const historical = activityCalendar([{ evidence: { events: [{ id: "older", date: "2026-01-03" }], activityPartial: true } }], new Date("2026-11-26T12:00:00Z"));
    assert.equal(historical.days.find(day => day.date === "2026-01-03").count, 1);
    assert.equal(historical.partial, true);
    assert.equal(calendar.partial, false);
    assert.equal(activityCalendar([{}]).partial, true);
});
test("reviewer details are summarized without raw votes or long group names", () => {
    const checks = classify({ ...pr, reviewers: [{ id: "team", displayName: "[TEAM FOUNDATION]\\Team", vote: 10 }] }, [], null, {}, url);
    assert.doesNotMatch(checks.reviewers.detail, /TEAM FOUNDATION|vote 10|policy compliance/);
    assert.match(checks.reviewers.detail, /1 approved/);
});
test("auto-complete preserves supported completion options and refuses policy bypass", () => {
    const current = { ...pr, pullRequestId: 7, status: "Active", completionOptions: { mergeStrategy: "squash", deleteSourceBranch: true, transitionWorkItems: false, mergeCommitMessage: "Keep me" } };
    const args = autocompleteArguments(current, { organization: "o", project: "p", repository: "r" }, true);
    assert.equal(args.mergeStrategy, "Squash");
    assert.equal(args.deleteSourceBranch, true);
    assert.equal(args.transitionWorkItems, false);
    assert.equal(args.mergeCommitMessage, "Keep me");
    assert.throws(() => autocompleteArguments({ ...current, isDraft: true }, {}, true), /non-draft/);
    assert.throws(() => autocompleteArguments({ ...current, completionOptions: { bypassPolicy: true } }, {}, true), /bypass/);
});
test("auto-complete rejects stale settings and verifies a single write without retrying", async () => {
    const row = { id: 7, scope: { organization: "o", project: "p", repository: "r" } };
    const input = { enabled: true, expectedEnabled: false, expectedHead: "head" };
    const current = { pullRequestId: 7, status: "Active", lastMergeSourceCommit: { commitId: "head" } };
    let writes = 0, reads = 0;
    const verified = await changeAutocomplete(row, input, async () => reads++ ? { ...current, autoCompleteSetBy: { id: "me" } } : current, async () => { writes++; });
    assert.ok(verified.autoCompleteSetBy);
    assert.equal(writes, 1);
    await assert.rejects(() => changeAutocomplete(row, { ...input, expectedHead: "old" }, async () => current, async () => { writes++; }), /changed/);
    assert.equal(writes, 1);
    await assert.rejects(() => changeAutocomplete(row, input, async () => current, async () => { writes++; throw new Error("timeout"); }), /not confirmed/);
    assert.equal(writes, 2);
    await assert.rejects(() => changeAutocomplete(row, input, async () => current, async () => { writes++; }), /did not confirm/);
    assert.equal(writes, 3);
});
test("work-item tooltip metadata preserves assignee and valid zero estimates without inventing hours", () => {
    const fields = { "System.Title": "Full title", "System.State": "Active", "System.WorkItemType": "Task", "System.TeamProject": "Actual project", "System.AssignedTo": { displayName: "Assignee", imageUrl: "https://dev.azure.com/avatar" }, "Microsoft.VSTS.Scheduling.RemainingWork": 0 };
    const item = workItemRecord({ id: 17, fields }, "org");
    assert.equal(item.assignedTo, "Assignee");
    assert.equal(item.assignedAvatar, "https://dev.azure.com/avatar");
    assert.equal(item.remainingWork, 0);
    assert.equal(item.remainingWorkState, "estimated");
    assert.match(item.url, /Actual%20project/);
    assert.equal(workItemRecord({ id: 17, fields: {} }, "org").assignedTo, "Unassigned");
    assert.equal(workItemRecord({ id: 17, fields: { ...fields, "Microsoft.VSTS.Scheduling.RemainingWork": -1 } }, "org").remainingWorkState, "invalid estimate");
});
test("remaining-work totals deduplicate links and distinguish missing estimates from zero", () => {
    const first = { id: 1, remainingWork: 2.5, originalEstimate: 4, scope: { organization: "org" } };
    assert.deepEqual(remainingWorkTotal([first, first, { id: 2, remainingWork: 0, originalEstimate: 2 }, { id: 3, remainingWork: null }]), { value: 2.5, count: 3, estimated: 2, unknown: 1, originalEstimate: 6, originalEstimated: 2, originalUnknown: 1 });
    assert.deepEqual(remainingWorkTotal([{ id: 1, remainingWork: null }]), { value: 0, count: 1, estimated: 0, unknown: 1, originalEstimate: 0, originalEstimated: 0, originalUnknown: 1 });
});
test("work progress uses actual completed and remaining work, never missing-as-zero estimates", () => {
    assert.equal(workProgress([{ id: 1, remainingWork: 2, completedWork: 6 }]), 75);
    assert.equal(workProgress([{ id: 1, remainingWork: 2, completedWork: null }]), null);
    assert.equal(workProgress([{ id: 1, remainingWork: null, completedWork: 6 }]), null);
    assert.equal(workProgress([{ id: 1, remainingWork: 0, completedWork: 6 }]), 100);
    assert.equal(workProgress([{ id: 1, remainingWork: 0, completedWork: 0 }]), null);
});
test("chat activity follows observed host status, not process liveness or guessed percentages", () => {
    assert.equal(chatActivity({ is_running: false, activity: { status: "busy", busy_for_seconds: 24 } }).activity, "busy");
    assert.equal(chatActivity({ activity: { status: "busy", busy_for_seconds: 24 } }).busySeconds, 24);
    assert.equal(chatActivity({ activity: { status: "idle" }, awaiting_user_input: true }).needsInput, true);
    assert.equal(chatActivity(undefined).activity, "unknown");
});
test("failed work-item reads retain last-known icons and estimates with an explicit stale marker", () => {
    const previous = [{ id: 1, remainingWork: 3, iconUrl: "https://example.test/bug.svg" }, { id: 2, remainingWork: 8 }];
    const retained = retainWorkItems([], previous, [1], "2026-11-26T14:00:00Z");
    assert.equal(retained.length, 1);
    assert.equal(retained[0].remainingWork, 3);
    assert.equal(retained[0].iconUrl, previous[0].iconUrl);
    assert.equal(retained[0].stale, true);
    assert.equal(retained[0].observedAt, "2026-11-26T14:00:00Z");
    assert.equal(retainWorkItems([{ id: 1, remainingWork: 0 }], previous, [1], "")[0].remainingWork, 0);
    assert.equal(retainWorkItems([], previous, [3], "").length, 0);
});
test("failed refreshes preserve only affected checks and their original observation", () => {
    const previous = { build: { color: "green", text: "Passed", observedAt: "old", revision: "old-head" } };
    const fresh = { build: { color: "gray", detail: "Read failed" }, comments: { color: "green", text: "0 active comments" } };
    const retained = retainChecks(fresh, previous, ["build"], "new", "new-head");
    assert.equal(retained.build.color, "green");
    assert.equal(retained.build.stale, true);
    assert.equal(retained.build.observedAt, "old");
    assert.equal(retained.build.revision, "old-head");
    assert.equal(retained.build.refreshError, "Read failed");
    assert.equal(retained.comments, fresh.comments);
    assert.equal(previous.build.stale, undefined);
});
test("work grids preserve exact estimated and remaining units including fractions and overrun", () => {
    const sum = (grid, key) => grid.cells.reduce((n, cell) => n + cell[key], 0);
    const grid = workGrid({ originalEstimate: 8, remainingWork: 2.5 });
    assert.equal(grid.cells.length, 8);
    assert.equal(sum(grid, "used"), 5.5);
    assert.equal(sum(grid, "remaining"), 2.5);
    const overrun = workGrid({ originalEstimate: 2, remainingWork: 3.5 });
    assert.equal(sum(overrun, "remaining"), 2);
    assert.equal(sum(overrun, "overrun"), 1.5);
    assert.equal(sum(workGrid({ remainingWork: 2.5 }), "remaining"), 2.5);
    assert.equal(workGrid({ originalEstimate: 8 }).cells.length, 0);
    assert.equal(workGrid({ remainingWork: 0 }).remaining, 0);
    assert.equal(workGrid({ remainingWork: 450 }).omitted, 50);
    assert.equal(workItemRecord({ id: 1, fields: { "Microsoft.VSTS.Scheduling.OriginalEstimate": 7 } }, "org").originalEstimate, 7);
});
test("one task uses a 2-by-2 mosaic with three of four remaining and a central label", () => {
    const data = workMosaic([{ id: 1, originalEstimate: 4, remainingWork: 3 }]);
    assert.equal(data.columns, 2);
    assert.equal(data.rows, 2);
    assert.equal(data.cells.length, 4);
    assert.equal(data.cells.reduce((sum, cell) => sum + cell.remaining, 0), 3);
    assert.deepEqual(data.groups[0].label, { x: 1, y: 1, width: 2, height: 2, area: 4, centerX: 1, centerY: 1 });
    assert.equal(data.cells[0].right, false);
    assert.equal(data.cells[0].bottom, false);
});
test("an eight-unit bug badge is vertically centered despite its incomplete final row", () => {
    const data = workMosaic([{ id: 1, type: "Bug", originalEstimate: 8, remainingWork: 2 }]);
    assert.equal(data.groups[0].label.centerY / data.rows, 0.5);
    assert.equal(data.groups[0].label.centerX / data.columns, 0.5);
});
test("multiple work items share one mosaic with boundaries and labels inside their own regions", () => {
    const data = workMosaic([{ id: 1, originalEstimate: 4, remainingWork: 3 }, { id: 2, originalEstimate: 2, remainingWork: 1.5 }, { id: 3, remainingWork: null }]);
    assert.equal(data.cells.length, 6);
    assert.equal(data.columns, 3);
    assert.equal(data.rows, 2);
    for (const cell of data.cells) {
        for (const [edge, dx, dy] of [["left", -1, 0], ["right", 1, 0], ["top", 0, -1], ["bottom", 0, 1]]) {
            assert.equal(cell[edge], !data.cells.some(neighbor => neighbor.group === cell.group && neighbor.x === cell.x + dx && neighbor.y === cell.y + dy));
        }
    }
    for (const group of data.groups.filter(group => group.label)) {
        const x = Math.floor(group.label.x), y = Math.floor(group.label.y);
        assert.equal(data.cells.find(cell => cell.x === x && cell.y === y).group, group.index);
    }
    assert.equal(data.groups[2].label, null);
});
test("each work item's mosaic region stays edge-connected across row breaks", () => {
    for (const estimates of [[8, 4, 4, 6], [2, 2, 2], [1, 7, 3, 5, 2]]) {
        const data = workMosaic(estimates.map((estimate, id) => ({ id, originalEstimate: estimate, remainingWork: estimate })));
        assert.equal(data.cells.length, estimates.reduce((sum, value) => sum + value, 0));
        assert.equal(new Set(data.cells.map(cell => `${cell.x},${cell.y}`)).size, data.cells.length);
        for (const group of data.groups) {
            const cells = data.cells.filter(cell => cell.group === group.index);
            const remaining = new Set(cells.map(cell => `${cell.x},${cell.y}`));
            const pending = [cells[0]];
            remaining.delete(`${cells[0].x},${cells[0].y}`);
            while (pending.length) {
                const { x, y } = pending.pop();
                for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                    if (remaining.delete(`${x + dx},${y + dy}`)) pending.push({ x: x + dx, y: y + dy });
                }
            }
            assert.equal(remaining.size, 0, `Work item ${group.index} must not split into disconnected shapes`);
            const { x, y, width, height } = group.label;
            assert.equal(group.label.centerY, (Math.min(...cells.map(cell => cell.y)) + Math.max(...cells.map(cell => cell.y)) + 1) / 2);
            assert.ok(cells.some(cell => cell.x === Math.floor(group.label.centerX) && cell.y === Math.floor(group.label.centerY)), "Vertically centered labels must stay in their own region");
            assert.equal(cells.filter(cell => cell.x >= x - width / 2 && cell.x < x + width / 2 && cell.y >= y - height / 2 && cell.y < y + height / 2).length, width * height);
            const boxWidth = Math.max(...cells.map(cell => cell.x)) - Math.min(...cells.map(cell => cell.x)) + 1;
            const boxHeight = Math.max(...cells.map(cell => cell.y)) - Math.min(...cells.map(cell => cell.y)) + 1;
            assert.ok(Math.max(boxWidth, boxHeight) / Math.min(boxWidth, boxHeight) <= 2, "Regions should remain compact blobs, not long strips");
        }
    }
});
test("work inventory groups by type then recorded status without losing items", () => {
    const groups = groupWorkItems([
        { id: 1, type: "Task", state: "New" },
        { id: 2, type: "Bug", state: "Active" },
        { id: 3, type: "Task", state: "Active" },
        { id: 4, type: "Task", state: "New" },
    ]);
    assert.deepEqual(groups.map(group => [group.type, group.count]), [["Bug", 1], ["Task", 3]]);
    assert.deepEqual(groups[1].states.map(group => [group.state, group.items.map(item => item.id)]), [["Active", [3]], ["New", [1, 4]]]);
});
test("build status distinguishes failed runs from stopped runs", () => {
    assert.equal(classifyBuilds([{ id: 1, definitionId: 1, sourceVersion: "current", status: "Completed", result: "Failed" }]).build.text, "1 failed");
    assert.equal(classifyBuilds([{ id: 1, definitionId: 1, sourceVersion: "current", status: "Completed", result: "Canceled" }]).build.text, "1 stopped");
});
test("an interrupted connector read logs, waits, and retries once", async () => {
    let attempts = 0;
    const warnings = [], delays = [];
    const result = await retryInterruptedRead(async () => {
        if (++attempts === 1) throw new Error("Pending response rejected since connection got disposed");
        return { builds: [1] };
    }, error => warnings.push(error.message), async delay => delays.push(delay));
    assert.deepEqual(result, { builds: [1] });
    assert.equal(attempts, 2);
    assert.equal(warnings.length, 1);
    assert.deepEqual(delays, [1000]);
});
test("connection recovery is bounded and does not retry permission or throttling failures", async () => {
    for (const [message, expected] of [["Connection closed", 2], ["Authentication required", 1], ["Rate limit exceeded; retry after 60 seconds", 1]]) {
        let attempts = 0;
        await assert.rejects(retryInterruptedRead(async () => {
            attempts++;
            throw new Error(message);
        }, () => {}, async () => {}), { message });
        assert.equal(attempts, expected);
    }
});
