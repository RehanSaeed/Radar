import * as z from "zod/mini";
import { changeAutocomplete, classify } from "./model.mjs";

const requestSchema = z.looseObject({
    url: z.string(),
    enabled: z.boolean(),
    expectedEnabled: z.boolean(),
    expectedHead: z.string(),
});
const rowSchema = z.looseObject({
    id: z.number(),
    url: z.string(),
    scope: z.nullish(
        z.looseObject({
            provider: z.optional(z.string()),
            organization: z.string(),
            project: z.string(),
            repository: z.string(),
        }),
    ),
    checks: z.record(z.string(), z.unknown()),
    evidence: z.nullish(
        z.looseObject({ autoCompleteBy: z.nullish(z.string()) }),
    ),
});
const snapshotSchema = z.looseObject({ rows: z.array(rowSchema) });
type Call = (name: string, args: Record<string, unknown>) => Promise<unknown>;
type Load = (id: string) => Promise<unknown>;
type Save = (
    id: string,
    snapshot: z.infer<typeof snapshotSchema>,
) => Promise<void>;

export function createAutocompleteController(
    call: Call,
    load: Load,
    save: Save,
    pending: Map<string, Promise<unknown>>,
    mutatingDashboards: Set<string>,
) {
    const mutations = new Set<string>();
    return async function setAutocomplete(dashboardId: string, input: unknown) {
        const parsed = z.safeParse(requestSchema, input);
        if (!parsed.success) throw new Error("Invalid auto-complete request.");
        const request = parsed.data;
        if (mutations.has(request.url))
            throw new Error(
                "An auto-complete update is already pending for this PR. Do not retry until its result is known.",
            );
        if (mutatingDashboards.has(dashboardId))
            throw new Error(
                "Another PR setting is being updated. Wait for its result.",
            );
        mutations.add(request.url);
        mutatingDashboards.add(dashboardId);
        try {
            if (pending.has(dashboardId)) await pending.get(dashboardId);
            const snapshot = z.parse(snapshotSchema, await load(dashboardId));
            const row = snapshot.rows.find(
                (entry) => entry.url === request.url,
            );
            if (!row?.scope)
                throw new Error(
                    "This PR is not part of the configured dashboard.",
                );
            const scope = row.scope;
            if (scope.provider === "github")
                throw new Error("Change GitHub auto-merge on GitHub.");
            const read = () =>
                call("repo_pull_request", {
                    action: "get",
                    orgName: scope.organization,
                    project: scope.project,
                    repositoryId: scope.repository,
                    pullRequestId: row.id,
                });
            const verified = await changeAutocomplete(
                row,
                request,
                read,
                (args) => call("repo_pull_request_write", args),
            );
            if (pending.has(dashboardId)) await pending.get(dashboardId);
            const latest = z.parse(snapshotSchema, await load(dashboardId));
            const saved = latest.rows.find((entry) => entry.url === row.url);
            if (saved) {
                saved.checks.autocomplete = classify(
                    verified,
                    null,
                    null,
                    {},
                    row.url,
                ).autocomplete;
                if (saved.evidence)
                    saved.evidence.autoCompleteBy =
                        verified.autoCompleteSetBy?.displayName || null;
                await save(dashboardId, latest);
            }
            return { enabled: !!verified.autoCompleteSetBy, verified: true };
        } finally {
            mutations.delete(request.url);
            mutatingDashboards.delete(dashboardId);
        }
    };
}
