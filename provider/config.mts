import * as z from "zod/mini";

const configSchema = z.looseObject({
    title: z.string(),
    projects: z.optional(z.unknown()),
    organization: z.optional(z.unknown()),
    project: z.optional(z.unknown()),
    repository: z.optional(z.unknown()),
    prs: z.optional(z.unknown()),
    workItemIds: z.optional(z.unknown()),
});
const prsSchema = z.array(
    z.looseObject({
        id: z.number().check(z.int(), z.minimum(1)),
        ui: z.optional(z.boolean()),
    }),
);
const workItemIdsSchema = z.array(z.number().check(z.int(), z.minimum(1)));

export function validateConfig(input: unknown) {
    const parsed = z.safeParse(configSchema, input);
    if (!parsed.success || !parsed.data.title.trim())
        throw new Error("A dashboard title is required.");
    const config = parsed.data;
    if (config.projects) {
        const projects = z.safeParse(z.array(z.unknown()), config.projects);
        if (!projects.success || projects.data.length > 20)
            throw new Error("Supply up to 20 project data sources.");
        for (const project of projects.data) validateConfig(project);
        return config;
    }
    const prs = z.safeParse(prsSchema, config.prs);
    const workItemIds = z.safeParse(workItemIdsSchema, config.workItemIds);
    const hasRecords =
        (Array.isArray(config.prs) && config.prs.length > 0) ||
        (Array.isArray(config.workItemIds) && config.workItemIds.length > 0);
    if (
        hasRecords &&
        ![config.organization, config.project, config.repository].every(
            (value) => typeof value === "string" && value.trim(),
        )
    )
        throw new Error(
            "Organization, project and repository are required for Azure DevOps records.",
        );
    if (!prs.success || prs.data.length > 30)
        throw new Error(
            "Supply up to 30 PRs with positive numeric IDs and an optional ui boolean.",
        );
    if (new Set(prs.data.map((pr) => pr.id)).size !== prs.data.length)
        throw new Error("PR IDs must be unique.");
    if (!workItemIds.success || workItemIds.data.length > 150)
        throw new Error("Supply up to 150 positive work item IDs.");
    return config;
}
