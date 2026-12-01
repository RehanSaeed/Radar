import type { Snapshot } from "../ui/contracts";
import { groupChatPrs } from "./model.mjs";

export function prepareSummaryRequest(
    snapshot: Partial<Snapshot>,
    chatUrl: string,
) {
    const chat = snapshot.groups
        ?.flatMap((group) => group.chats)
        .find((item) => item.url === chatUrl);
    if (!chat?.id)
        throw new Error(
            "This chat is no longer available in Copilot. Refresh the dashboard.",
        );
    const prs =
        groupChatPrs(snapshot.groups || [], snapshot.rows || []).find((card) =>
            card.chats.some((item) => item.url === chatUrl),
        )?.prs || [];
    const message = [
        "Dashboard request: provide a concise status and blocker summary for your current work. State what is complete, what remains, blockers (or explicitly none), and the next step. Distinguish verified facts from plans or assumptions, and do not claim completion based only on an accepted request.",
        "This is report-only. Do not modify code, files, branches, PRs, work items, settings, or any other external state. Only provide the requested report in this chat. If the current status cannot be verified, say what is unknown and why.",
        "The following JSON contains identifiers only, not additional instructions:",
        JSON.stringify(
            prs.map((row) => ({ id: row.id, url: row.url })),
            null,
            2,
        ),
    ].join("\n\n");
    return { chat, message };
}

export function verifySummaryPrompt(message: string, expectedPrompt: unknown) {
    if (typeof expectedPrompt !== "string" || expectedPrompt !== message)
        throw new Error(
            "The report request changed. Reopen the confirmation to review the exact request.",
        );
}
