import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";

const execute = promisify(execFile);
const graphResponseSchema = z.object({
    errors: z.array(z.object({ message: z.string() })).optional(),
    data: z.unknown(),
});
const viewerSchema = z.object({
    viewer: z.looseObject({ login: z.string().min(1), url: z.string() }),
});
const contributionSchema = z.object({
    restrictedContributionsCount: z.number(),
    contributionCalendar: z.object({
        weeks: z.array(
            z.object({
                contributionDays: z.array(
                    z.object({
                        date: z.string(),
                        contributionCount: z.number(),
                    }),
                ),
            }),
        ),
    }),
});
async function graphql(
    query: string,
    env: NodeJS.ProcessEnv,
): Promise<unknown> {
    const { stdout } = await execute(
        "gh",
        ["api", "graphql", "-f", "query=" + query],
        {
            env: { ...env, GH_HOST: "github.com" },
            timeout: 45000,
            maxBuffer: 4194304,
            windowsHide: true,
        },
    );
    const result = graphResponseSchema.parse(JSON.parse(stdout) as unknown);
    if (result.errors?.length)
        throw new Error(result.errors.map((error) => error.message).join("; "));
    return result.data;
}

export async function readGithubActivity(
    env: NodeJS.ProcessEnv = process.env,
    query: (
        query: string,
        env: NodeJS.ProcessEnv,
    ) => Promise<unknown> = graphql,
) {
    const accounts = [
        env,
        ...Object.entries(env)
            .filter(
                ([key, value]) =>
                    /^COPILOT_GH_ACCOUNT_github_2E_com_/i.test(key) && value,
            )
            .map(([, token]) => ({ ...env, GH_TOKEN: token })),
    ];
    const sources: {
        login: string;
        url: string;
        restricted: number;
        days: { date: string; count: number }[];
    }[] = [];
    const errors: string[] = [];
    const seen = new Set<string>();
    for (const account of accounts) {
        try {
            const { viewer } = viewerSchema.parse(
                await query(
                    "query{viewer{login url contributionsCollection{restrictedContributionsCount contributionCalendar{weeks{contributionDays{date contributionCount}}}}}}",
                    account,
                ),
            );
            if (seen.has(viewer.login.toLowerCase())) continue;
            const contribution = contributionSchema.parse(
                viewer.contributionsCollection,
            );
            seen.add(viewer.login.toLowerCase());
            sources.push({
                login: viewer.login,
                url: viewer.url,
                restricted: contribution.restrictedContributionsCount,
                days: contribution.contributionCalendar.weeks
                    .flatMap((week) => week.contributionDays)
                    .map((day) => ({
                        date: day.date,
                        count: day.contributionCount,
                    })),
            });
        } catch (error) {
            errors.push(
                "GitHub account activity: " +
                    (error instanceof Error ? error.message : String(error)),
            );
        }
    }
    if (!sources.length)
        throw new Error(
            errors.join("\n") ||
                "No GitHub contribution calendars were returned.",
        );
    return {
        scope: "account" as const,
        sources,
        errors,
        observedAt: new Date().toISOString(),
    };
}
