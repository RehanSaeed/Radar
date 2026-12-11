import { adoAvatar } from "./ado-user.mjs";
import * as z from "zod/mini";

const nullableString = z.nullish(z.string());
const workItemRecordSchema = z.looseObject({
    id: z.number(),
    relations: z.optional(
        z.array(z.looseObject({ rel: z.string(), url: z.string() })),
    ),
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

const parentId = (
    relations: { rel: string; url: string }[] | undefined,
    organization: string,
) => {
    const parents = (relations || []).filter(
        (relation) => relation.rel === "System.LinkTypes.Hierarchy-Reverse",
    );
    if (parents.length !== 1) return undefined;
    try {
        const url = new URL(parents[0].url);
        const parts = url.pathname.split("/").filter(Boolean);
        const modern = url.hostname.toLowerCase() === "dev.azure.com";
        const legacy =
            url.hostname.toLowerCase() ===
            `${organization.toLowerCase()}.visualstudio.com`;
        const scopedPath = modern ? parts.slice(1) : parts;
        const path = scopedPath.length === 5 ? scopedPath.slice(1) : scopedPath;
        if (
            url.protocol !== "https:" ||
            (!legacy &&
                (!modern ||
                    decodeURIComponent(parts[0] || "").toLowerCase() !==
                        organization.toLowerCase())) ||
            path.length !== 4 ||
            path[0].toLowerCase() !== "_apis" ||
            path[1].toLowerCase() !== "wit" ||
            path[2].toLowerCase() !== "workitems" ||
            !/^[1-9]\d*$/.test(path[3])
        )
            return undefined;
        const id = Number(path[3]);
        return Number.isSafeInteger(id) ? id : undefined;
    } catch {
        return undefined;
    }
};

export function workItemRecord(input: unknown, organization: string) {
    const record = z.parse(workItemRecordSchema, input);
    const f = record.fields;
    const assigned = f["System.AssignedTo"];
    const remaining = f["Microsoft.VSTS.Scheduling.RemainingWork"];
    const completed = f["Microsoft.VSTS.Scheduling.CompletedWork"];
    const original = f["Microsoft.VSTS.Scheduling.OriginalEstimate"];
    return {
        id: record.id,
        parentId: parentId(record.relations, organization),
        title: f["System.Title"],
        state: f["System.State"],
        type: f["System.WorkItemType"],
        assignedTo:
            typeof assigned === "string"
                ? assigned
                : assigned?.displayName || "Unassigned",
        assignedAvatar: adoAvatar(assigned).avatarUrl,
        assignedFallbackAvatar: adoAvatar(assigned).avatarFallbackUrl,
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
