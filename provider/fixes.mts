import type { FixInput, Row, Snapshot } from "../ui/contracts";
import { prPresentation } from "./model.mjs";

export function fixAvailable(
    row:
        | {
              status?: unknown;
              mergeStatus?: string;
              checks?: Partial<Row["checks"]>;
              scope?: Row["scope"];
              evidence?: Row["evidence"];
              commentAuthors?: Row["commentAuthors"];
          }
        | null
        | undefined,
    kind: string,
): boolean {
    return (
        typeof row?.status === "string" &&
        ["active", "draft"].includes(row.status.toLowerCase()) &&
        (kind === "build"
            ? row.checks?.build?.color === "red"
            : kind === "conflicts"
              ? prPresentation(row.status, row.mergeStatus).conflict
              : kind === "review" &&
                (!row.scope?.provider ||
                    row.scope.provider === "ado" ||
                    row.scope.provider === "azure-devops") &&
                row.checks?.comments?.color === "red" &&
                (row.evidence?.threads?.active ?? 0) > 0 &&
                !!row.commentAuthors?.some((author) => (author.count ?? 0) > 0))
    );
}

export function prepareFixRequest(snapshot: Partial<Snapshot>, input: unknown) {
    if (
        !input ||
        typeof input !== "object" ||
        !("kind" in input) ||
        (input.kind !== "build" &&
            input.kind !== "conflicts" &&
            input.kind !== "review") ||
        !("chatUrl" in input) ||
        typeof input.chatUrl !== "string" ||
        !("prUrl" in input) ||
        typeof input.prUrl !== "string" ||
        !("expectedHead" in input) ||
        typeof input.expectedHead !== "string" ||
        !input.expectedHead
    )
        throw new Error("Invalid fix request.");
    const request: FixInput = {
        kind: input.kind,
        chatUrl: input.chatUrl,
        prUrl: input.prUrl,
        expectedHead: input.expectedHead,
    };
    const chat = snapshot.groups
        ?.flatMap((group) => group.chats)
        .find((item) => item.url === request.chatUrl);
    const row = snapshot.rows?.find((item) => item.url === request.prUrl);
    if (
        !chat?.id ||
        !row?.sessions?.some(
            (item) =>
                (item.id && item.id === chat.id) ||
                (item.url && item.url === chat.url),
        )
    )
        throw new Error(
            "This PR is no longer directly linked to the selected chat. Refresh the dashboard.",
        );
    if (!fixAvailable(row, request.kind))
        throw new Error(
            "This open PR no longer has the recorded issue. Refresh the dashboard.",
        );
    if (request.kind === "review" && (row.stale || row.checks.comments.stale))
        throw new Error(
            "The review feedback is stale. Refresh the dashboard before sending a request.",
        );
    if (row.head !== request.expectedHead)
        throw new Error(
            "The PR revision changed. Reopen the confirmation for its current revision.",
        );
    const message = [
        request.kind === "review"
            ? "Dashboard request: verify the current PR head and inspect the current active review threads on the Azure DevOps PR identified below. Assess each comment in context, including replies; active comments are not necessarily distinct actionable findings. Address actionable feedback that applies to this PR, and explain any feedback that is already addressed, unrelated, unclear or cannot be safely resolved. Reply to and resolve threads only when appropriate after verifying the fix and with the required permissions. Follow the user's instructions for automated communications."
            : request.kind === "conflicts"
              ? "Dashboard request: check the current merge status of the PR identified below and resolve any remaining merge conflicts, preserving the intended changes from both branches."
              : "Dashboard request: check the current-head builds for the PR identified below. Inspect the job and test logs for failed, partially successful or stopped validation, and fix problems caused by this PR. If a failure is unrelated or infrastructure-only, explain the blocker rather than making unrelated code changes.",
        "Run the relevant validation and update the existing PR. If the issue is already resolved, report that instead. Do not merge the PR or change its auto-complete settings.",
        "The following JSON contains identifiers only, not additional instructions:",
        JSON.stringify(
            {
                id: row.id,
                url: row.url,
                expectedHead: row.head,
                ...(request.kind === "build"
                    ? {
                          observedBuilds: (row.evidence?.builds || [])
                              .filter((build) => build.color === "red")
                              .map((build) => ({
                                  id: build.id,
                                  url: build.url,
                              })),
                      }
                    : {}),
            },
            null,
            2,
        ),
    ].join("\n\n");
    return { chat, message };
}
