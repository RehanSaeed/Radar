import * as z from "zod/mini";

const scopeSchema = z.looseObject({
    organization: z.string(),
    project: z.string(),
    repository: z.string(),
});
const pullRequestSchema = z.looseObject({
    pullRequestId: z.number(),
    status: z.string(),
    isDraft: z.nullish(z.boolean()),
    autoCompleteSetBy: z.nullish(
        z.looseObject({ displayName: z.nullish(z.string()) }),
    ),
    lastMergeSourceCommit: z.nullish(
        z.looseObject({ commitId: z.nullish(z.string()) }),
    ),
    completionOptions: z.nullish(
        z.looseObject({
            bypassPolicy: z.nullish(z.boolean()),
            autoCompleteIgnoreConfigIds: z.nullish(z.array(z.string())),
            mergeStrategy: z.nullish(z.string()),
            squashMerge: z.nullish(z.boolean()),
            deleteSourceBranch: z.nullish(z.boolean()),
            transitionWorkItems: z.nullish(z.boolean()),
            mergeCommitMessage: z.nullish(z.string()),
        }),
    ),
});
const rowSchema = z.looseObject({ id: z.number(), scope: scopeSchema });
const inputSchema = z.looseObject({
    enabled: z.boolean(),
    expectedEnabled: z.boolean(),
    expectedHead: z.string(),
});

export function autocompleteArguments(
    input: unknown,
    scopeInput: unknown,
    enabled: unknown,
) {
    if (typeof enabled !== "boolean")
        throw new Error("Auto-complete must be a boolean.");
    const pr = z.parse(pullRequestSchema, input);
    if (pr.status.toLowerCase() !== "active" || pr.isDraft)
        throw new Error(
            "Auto-complete is available only for active, non-draft PRs.",
        );
    const options = pr.completionOptions || {};
    if (options.bypassPolicy || options.autoCompleteIgnoreConfigIds?.length)
        throw new Error(
            "This PR has policy-bypass settings. Change auto-complete in Azure DevOps instead.",
        );
    const strategies: Partial<Record<string, string>> = {
        nofastforward: "NoFastForward",
        squash: "Squash",
        rebase: "Rebase",
        rebasemerge: "RebaseMerge",
    };
    const strategy = options.mergeStrategy
        ? strategies[options.mergeStrategy.toLowerCase()]
        : options.squashMerge
          ? "Squash"
          : "NoFastForward";
    if (!strategy)
        throw new Error(
            "The PR's merge strategy is not supported. Change auto-complete in Azure DevOps instead.",
        );
    const scope = z.parse(scopeSchema, scopeInput);
    return {
        action: "update",
        orgName: scope.organization,
        project: scope.project,
        repositoryId: scope.repository,
        pullRequestId: pr.pullRequestId,
        autoComplete: enabled,
        mergeStrategy: strategy,
        deleteSourceBranch: options.deleteSourceBranch ?? false,
        transitionWorkItems: options.transitionWorkItems ?? true,
        ...(options.mergeCommitMessage
            ? { mergeCommitMessage: options.mergeCommitMessage }
            : {}),
    };
}

export async function changeAutocomplete(
    rowInput: unknown,
    requestInput: unknown,
    read: () => Promise<unknown>,
    write: (args: ReturnType<typeof autocompleteArguments>) => Promise<unknown>,
) {
    const row = z.parse(rowSchema, rowInput);
    const input = z.parse(inputSchema, requestInput);
    const current = z.parse(pullRequestSchema, await read());
    if (current.pullRequestId !== row.id)
        throw new Error("Azure DevOps returned an unexpected PR.");
    if (
        current.lastMergeSourceCommit?.commitId !== input.expectedHead ||
        !!current.autoCompleteSetBy !== input.expectedEnabled
    )
        throw new Error(
            "The PR changed since it was displayed. Refresh and review it before trying again.",
        );
    if (input.enabled === input.expectedEnabled)
        throw new Error("Choose a different auto-complete setting.");
    const args = autocompleteArguments(current, row.scope, input.enabled);
    try {
        await write(args);
    } catch (error) {
        const detail = error instanceof Error ? error.message : "Unknown error";
        throw new Error(
            `Auto-complete update was not confirmed: ${detail}. Check Azure DevOps before retrying.`,
        );
    }
    let verified;
    try {
        verified = z.parse(pullRequestSchema, await read());
    } catch (error) {
        const detail = error instanceof Error ? error.message : "Unknown error";
        throw new Error(
            `Update sent, but verification failed: ${detail}. Check Azure DevOps before retrying.`,
        );
    }
    if (
        verified.pullRequestId !== row.id ||
        !!verified.autoCompleteSetBy !== input.enabled
    )
        throw new Error(
            "Azure DevOps did not confirm the requested auto-complete setting. Check the PR before retrying.",
        );
    return verified;
}
