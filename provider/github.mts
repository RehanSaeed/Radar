import { z } from "zod";
import { activityCalendar } from "./calendar.mjs";
import { parseResult } from "./discovery.mjs";

export type GithubCall = (
    tool: string,
    args: Record<string, unknown>,
) => Promise<unknown>;

const meSchema = z.looseObject({
    login: z.string().min(1),
    profile_url: z.optional(z.string()),
    html_url: z.optional(z.string()),
});
const searchSchema = z.looseObject({
    total_count: z.number().int().nonnegative(),
    incomplete_results: z.optional(z.boolean()),
    items: z.array(z.looseObject({ created_at: z.string() })),
});
const perPage = 100;
// GitHub search returns at most 1,000 results for a query.
const maximumPages = 10;

/**
 * Counts PRs the signed-in GitHub MCP account opened per day. The MCP does not
 * expose GitHub's contribution calendar, so other contribution types are omitted.
 */
export const createGithubActivityReader =
    (call: GithubCall) =>
    async (now = new Date()) => {
        const dates = activityCalendar([], now).days.map(({ date }) => date);
        const start = dates[0];
        const end = dates.at(-1);
        if (!end) throw new Error("Contribution date range is empty.");
        const me = meSchema.parse(parseResult(await call("get_me", {})));
        const counts = new Map(dates.map((date) => [date, 0]));
        const errors: string[] = [];
        for (let page = 1; page <= maximumPages; page++) {
            const result = searchSchema.parse(
                parseResult(
                    await call("search_pull_requests", {
                        query: `author:${me.login} created:${start}..${end}`,
                        sort: "created",
                        order: "desc",
                        perPage,
                        page,
                    }),
                ),
            );
            if (result.incomplete_results)
                errors.push("GitHub returned incomplete PR search results.");
            for (const item of result.items) {
                const timestamp = Date.parse(item.created_at);
                if (!Number.isFinite(timestamp))
                    throw new Error("GitHub returned an invalid PR date.");
                const date = new Date(timestamp).toISOString().slice(0, 10);
                const count = counts.get(date);
                if (count !== undefined) counts.set(date, count + 1);
            }
            if (result.items.length < perPage) break;
            if (page === maximumPages && result.total_count > page * perPage)
                errors.push(
                    `GitHub search returned only the newest ${String(page * perPage)} of ${String(result.total_count)} PRs.`,
                );
        }
        return {
            scope: "account" as const,
            sources: [
                {
                    login: me.login,
                    url:
                        me.html_url ??
                        me.profile_url ??
                        `https://github.com/${encodeURIComponent(me.login)}`,
                    days: dates.map((date) => ({
                        date,
                        count: counts.get(date) ?? 0,
                    })),
                },
            ],
            errors,
            observedAt: new Date().toISOString(),
        };
    };
