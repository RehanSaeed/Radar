import type { Day, GithubActivity, Row } from "../ui/contracts";
import * as z from "zod";

export const adoEventSchema = z.object({
    id: z.string(),
    date: z.iso.date(),
    kind: z.string(),
    source: z.url(),
});
export const adoActivitySchema = z.object({
    scopeKey: z.string(),
    identityKey: z.string(),
    observedAt: z.iso.datetime(),
    start: z.iso.date(),
    end: z.iso.date(),
    partial: z.boolean(),
    stale: z.optional(z.boolean()),
    errors: z.array(z.string()),
    days: z.array(
        z.object({
            date: z.iso.date(),
            count: z.nullable(z.int().check(z.nonnegative())),
            events: z.array(adoEventSchema),
        }),
    ),
});
export type AdoActivity = z.infer<typeof adoActivitySchema>;

export function githubCalendar(
    activity:
        | (Omit<GithubActivity, "sources"> & {
              sources?: GithubActivity["sources"];
          })
        | null
        | undefined,
    dates: Pick<Day, "date">[],
) {
    if (activity?.scope !== "account" || !activity.sources?.length) return null;
    const sources = [
        ...new Map(
            activity.sources.map((source) => [
                source.login.toLowerCase(),
                source,
            ]),
        ).values(),
    ];
    const counts = new Map<string, number>();
    for (const source of sources)
        for (const day of source.days) {
            if (
                !/^\d{4}-\d{2}-\d{2}$/.test(day.date) ||
                typeof day.count !== "number" ||
                !Number.isInteger(day.count) ||
                day.count < 0
            )
                throw new Error(
                    "GitHub returned an invalid daily contribution count.",
                );
            counts.set(day.date, (counts.get(day.date) || 0) + day.count);
        }
    return {
        days: dates.map((day) => ({
            date: day.date,
            count: counts.get(day.date) ?? null,
        })),
        sources,
        partial:
            !!activity.stale ||
            !!activity.errors?.length ||
            sources.some(
                (source) =>
                    source.restricted !== undefined && source.restricted > 0,
            ),
    };
}

export function activityCalendar(
    rows: Pick<Row, "evidence">[],
    now = new Date(),
) {
    const today = new Date(
        Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
    );
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - 364 - start.getUTCDay());
    const unique = new Map<string, NonNullable<Day["events"]>[number]>();
    for (const row of rows)
        for (const event of row.evidence?.events || []) {
            if (
                event.date >= start.toISOString().slice(0, 10) &&
                event.date <= today.toISOString().slice(0, 10)
            )
                unique.set(event.id, event);
        }
    const days: Day[] = [];
    for (
        let date = new Date(start);
        date <= today;
        date.setUTCDate(date.getUTCDate() + 1)
    ) {
        const key = date.toISOString().slice(0, 10);
        const events = [...unique.values()].filter(
            (event) => event.date === key,
        );
        days.push({ date: key, count: events.length, events });
    }
    return {
        days,
        total: unique.size,
        partial: rows.some(
            (row) => !row.evidence || row.evidence.activityPartial,
        ),
    };
}
