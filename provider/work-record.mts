import * as z from "zod/mini";

const nullableString = z.nullish(z.string());
const workItemRecordSchema = z.looseObject({
    id: z.number(),
    fields: z.looseObject({
        "System.Title": nullableString,
        "System.State": nullableString,
        "System.WorkItemType": nullableString,
        "System.TeamProject": nullableString,
        "System.AssignedTo": z.nullish(
            z.union([
                z.string(),
                z.looseObject({
                    displayName: nullableString,
                    imageUrl: nullableString,
                    _links: z.nullish(
                        z.looseObject({
                            avatar: z.nullish(
                                z.looseObject({ href: nullableString }),
                            ),
                        }),
                    ),
                }),
            ]),
        ),
        "System.AreaPath": nullableString,
        "System.IterationPath": nullableString,
        "System.ChangedDate": nullableString,
        "Microsoft.VSTS.Common.Priority": z.nullish(z.number()),
        "Microsoft.VSTS.Common.Severity": nullableString,
        "Microsoft.VSTS.Scheduling.RemainingWork": z.optional(z.unknown()),
        "Microsoft.VSTS.Scheduling.CompletedWork": z.optional(z.unknown()),
        "Microsoft.VSTS.Scheduling.OriginalEstimate": z.optional(z.unknown()),
    }),
});
const amount = (value: unknown): value is number =>
    typeof value === "number" && Number.isFinite(value) && value >= 0;

export function workItemRecord(input: unknown, organization: string) {
    const record = z.parse(workItemRecordSchema, input);
    const f = record.fields;
    const assigned = f["System.AssignedTo"];
    const remaining = f["Microsoft.VSTS.Scheduling.RemainingWork"];
    const completed = f["Microsoft.VSTS.Scheduling.CompletedWork"];
    const original = f["Microsoft.VSTS.Scheduling.OriginalEstimate"];
    return {
        id: record.id,
        title: f["System.Title"],
        state: f["System.State"],
        type: f["System.WorkItemType"],
        assignedTo:
            typeof assigned === "string"
                ? assigned
                : assigned?.displayName || "Unassigned",
        assignedAvatar:
            typeof assigned === "object"
                ? assigned?.imageUrl || assigned?._links?.avatar?.href || null
                : null,
        area: f["System.AreaPath"] || null,
        iteration: f["System.IterationPath"] || null,
        changedAt: f["System.ChangedDate"] || null,
        priority: f["Microsoft.VSTS.Common.Priority"] ?? null,
        severity: f["Microsoft.VSTS.Common.Severity"] || null,
        remainingWork: amount(remaining) ? remaining : null,
        remainingWorkState:
            remaining == null
                ? "not estimated"
                : amount(remaining)
                  ? "estimated"
                  : "invalid estimate",
        completedWork: amount(completed) ? completed : null,
        originalEstimate: amount(original) ? original : null,
        url: `https://dev.azure.com/${encodeURIComponent(organization)}/${encodeURIComponent(String(f["System.TeamProject"]))}/_workitems/edit/${String(record.id)}`,
    };
}
