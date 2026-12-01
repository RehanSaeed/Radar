import type { Day, GithubActivity, Row } from "../ui/contracts";

export function githubCalendar(
    activity:
        | (Omit<GithubActivity, "sources"> & {
              sources?: GithubActivity["sources"];
          })
        | null
        | undefined,
    dates: Pick<Day, "date">[],
) {
    if (!activity?.sources?.length) return null;
    const sources = [
        ...new Map(
            activity.sources.map((source) => [
                source.login.toLowerCase() +
                    "/" +
                    source.organization.toLowerCase(),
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
            count: counts.has(day.date) ? counts.get(day.date) : null,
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
