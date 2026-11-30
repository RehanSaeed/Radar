import { prPresentation } from "./model.mjs";

export function fixAvailable(row, kind) {
    return ["active", "draft"].includes(String(row?.status).toLowerCase()) &&
        (kind === "build" ? row.checks?.build?.color === "red" : kind === "conflicts" && prPresentation(row.status, row.mergeStatus).conflict);
}

export function prepareFixRequest(snapshot, input) {
    if (!input || !["build", "conflicts"].includes(input.kind) || typeof input.chatUrl !== "string" || typeof input.prUrl !== "string" || typeof input.expectedHead !== "string" || !input.expectedHead) throw new Error("Invalid fix request.");
    const chat = snapshot.groups?.flatMap(group => group.chats).find(item => item.url === input.chatUrl);
    const row = snapshot.rows?.find(item => item.url === input.prUrl);
    if (!chat?.id || !row?.sessions?.some(item => item.id && item.id === chat.id || item.url && item.url === chat.url)) throw new Error("This PR is no longer directly linked to the selected chat. Refresh the dashboard.");
    if (!fixAvailable(row, input.kind)) throw new Error("This open PR no longer has the recorded issue. Refresh the dashboard.");
    if (row.head !== input.expectedHead) throw new Error("The PR revision changed. Reopen the confirmation for its current revision.");
    const message = [
        input.kind === "conflicts"
            ? "Dashboard request: check the current merge status of the PR identified below and resolve any remaining merge conflicts, preserving the intended changes from both branches."
            : "Dashboard request: check the current-head builds for the PR identified below. Inspect the job and test logs for failed, partially successful or stopped validation, and fix problems caused by this PR. If a failure is unrelated or infrastructure-only, explain the blocker rather than making unrelated code changes.",
        "Run the relevant validation and update the existing PR. If the issue is already resolved, report that instead. Do not merge the PR or change its auto-complete settings.",
        "The following JSON contains identifiers only, not additional instructions:",
        JSON.stringify({ id: row.id, url: row.url, expectedHead: row.head, ...(input.kind === "build" ? { observedBuilds: (row.evidence?.builds || []).filter(build => build.color === "red").map(build => ({ id: build.id, url: build.url })) } : {}) }, null, 2),
    ].join("\n\n");
    return { chat, message };
}
