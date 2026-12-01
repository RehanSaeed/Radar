import * as z from "zod/mini";

const configSchema = z.looseObject({
    title: z.string(),
    projects: z.optional(z.unknown()),
    provider: z.optional(z.unknown()),
    account: z.optional(z.unknown()),
    organization: z.optional(z.unknown()),
    project: z.optional(z.unknown()),
    repository: z.optional(z.unknown()),
    prs: z.optional(z.unknown()),
    workItemIds: z.optional(z.unknown()),
});
const prsSchema = z.array(
    z.looseObject({
        id: z
            .number()
            .check(z.int(), z.minimum(1), z.maximum(Number.MAX_SAFE_INTEGER)),
        ui: z.optional(z.boolean()),
    }),
);
const workItemIdsSchema = z.array(
    z.number().check(z.int(), z.minimum(1), z.maximum(Number.MAX_SAFE_INTEGER)),
);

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
        const githubRepos = projects.data
            .filter(
                (project) =>
                    project !== null &&
                    typeof project === "object" &&
                    "provider" in project &&
                    project.provider === "github",
            )
            .map((project) => {
                const source = project as {
                    organization?: unknown;
                    repository?: unknown;
                };
                return `${String(source.organization)}/${String(source.repository)}`.toLowerCase();
            });
        if (new Set(githubRepos).size !== githubRepos.length)
            throw new Error("Select only one GitHub account per repository.");
        return config;
    }
    if (config.provider === "github") {
        const username = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
        if (
            typeof config.account !== "string" ||
            !username.test(config.account) ||
            typeof config.organization !== "string" ||
            !username.test(config.organization) ||
            typeof config.repository !== "string" ||
            !/^[A-Za-z0-9_-][A-Za-z0-9._-]{0,99}$/.test(config.repository) ||
            !Array.isArray(config.prs) ||
            config.prs.length > 0 ||
            !Array.isArray(config.workItemIds) ||
            config.workItemIds.length > 0
        )
            throw new Error(
                "Select a GitHub account, owner and repository; GitHub PR associations come from Copilot session metadata.",
            );
        return config;
    }
    if (config.provider && config.provider !== "azure-devops")
        throw new Error("Unsupported PR provider.");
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
