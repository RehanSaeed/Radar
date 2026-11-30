import * as z from "zod/mini";
import { workItemRecord } from "./work-record.mjs";
import { retainWorkItems } from "./work.mjs";

const text = z.nullish(z.string());
const recordSchema = z.looseObject({
    id: z.number(),
    fields: z.looseObject({ "System.TeamProject": text }),
});
const previousSchema = z.looseObject({
    updatedAt: text,
    workItems: z.nullish(
        z.array(
            z.looseObject({
                id: z.number(),
                url: text,
                type: text,
                iconUrl: text,
                typeColor: text,
                observedAt: text,
                scope: z.nullish(z.looseObject({ organization: text })),
            }),
        ),
    ),
});
const iconSchema = z.looseObject({
    icon: z.nullish(z.looseObject({ url: text })),
    color: text,
});
type Icon = { url: string; color?: string | null };
type Call = (tool: string, args: Record<string, unknown>) => Promise<unknown>;
type Item = {
    id: number;
    url?: string | null;
    type?: string | null;
    iconUrl?: string | null;
    typeColor?: string | null;
    observedAt?: string | null;
    stale?: boolean;
    remainingWorkState?: string;
};

const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

export function createWorkItemFetcher(
    call: Call,
    typeIcons: Map<string, Icon>,
) {
    return async function fetchWorkItems(
        config: { organization?: string },
        ids: number[],
        previousInput: unknown,
        errors: string[],
    ) {
        const previous = z.parse(previousSchema, previousInput);
        let workItems: Item[] = [];
        if (ids.length) {
            try {
                const organization = config.organization;
                if (!organization)
                    throw new Error("Work item organization is required.");
                const result = z.parse(
                    z.array(recordSchema),
                    await call("wit_work_item", {
                        orgName: organization,
                        action: "get_batch",
                        ids,
                        fields: [
                            "System.Id",
                            "System.Title",
                            "System.State",
                            "System.WorkItemType",
                            "System.TeamProject",
                            "System.AssignedTo",
                            "System.AreaPath",
                            "System.IterationPath",
                            "System.ChangedDate",
                            "Microsoft.VSTS.Common.Priority",
                            "Microsoft.VSTS.Common.Severity",
                            "Microsoft.VSTS.Scheduling.RemainingWork",
                            "Microsoft.VSTS.Scheduling.CompletedWork",
                            "Microsoft.VSTS.Scheduling.OriginalEstimate",
                        ],
                    }),
                );
                workItems = result.map((record) => ({
                    ...workItemRecord(record, organization),
                    observedAt: new Date().toISOString(),
                    stale: false,
                }));
                for (const item of workItems)
                    if (item.remainingWorkState === "invalid estimate")
                        errors.push(
                            `Work item #${String(item.id)}: invalid Remaining Work value; excluded from totals.`,
                        );
                const attemptedTypes = new Set<string>();
                for (const item of workItems) {
                    const record = result.find((entry) => entry.id === item.id);
                    if (!record)
                        throw new Error("Work item metadata was not returned.");
                    const project = record.fields["System.TeamProject"];
                    const key = `${organization}/${String(project)}/${String(item.type)}`;
                    const last = previous.workItems?.find(
                        (entry) =>
                            entry.url === item.url && entry.type === item.type,
                    );
                    if (!typeIcons.has(key) && last?.iconUrl)
                        typeIcons.set(key, {
                            url: last.iconUrl,
                            color: last.typeColor,
                        });
                    if (!typeIcons.has(key) && !attemptedTypes.has(key)) {
                        attemptedTypes.add(key);
                        try {
                            const type = z.parse(
                                iconSchema,
                                await call("wit_work_item", {
                                    orgName: organization,
                                    project,
                                    action: "get_type",
                                    workItemType: item.type,
                                }),
                            );
                            if (!type.icon?.url)
                                throw new Error(
                                    "Work item type returned no icon URL.",
                                );
                            typeIcons.set(key, {
                                url: type.icon.url,
                                color: type.color,
                            });
                        } catch (error) {
                            errors.push(
                                `${String(item.type)} icon: ${errorMessage(error)}`,
                            );
                        }
                    }
                    const icon = typeIcons.get(key);
                    item.iconUrl = icon?.url || last?.iconUrl;
                    item.typeColor = icon?.color || last?.typeColor;
                }
                const missing = ids.filter(
                    (id) => !workItems.some((item) => item.id === id),
                );
                if (missing.length)
                    errors.push(
                        `Work items not returned: ${missing.join(", ")}.`,
                    );
            } catch (error) {
                errors.push(`Work items: ${errorMessage(error)}`);
            }
        }
        const oldItems = (previous.workItems || []).filter(
            (item) =>
                item.scope?.organization?.toLowerCase() ===
                config.organization?.toLowerCase(),
        );
        return retainWorkItems(
            workItems,
            oldItems,
            ids,
            previous.updatedAt || undefined,
        );
    };
}
