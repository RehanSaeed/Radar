import * as z from "zod/mini";

export const sprintSchema = z.object({
    key: z.string(),
    team: z.string(),
    name: z.string(),
    finish: z.iso.date(),
    workingDates: z.array(z.iso.date()),
    capacity: z.optional(
        z.object({
            person: z.object({ name: z.string(), avatarUrl: z.string() }),
            assigned: z.number(),
            total: z.number(),
        }),
    ),
});
export type Sprint = z.infer<typeof sprintSchema>;

const day = z.pipe(
    z.pipe(
        z.string(),
        z.transform((value) => value.slice(0, 10)),
    ),
    z.iso.date(),
);
const daysOff = z.array(z.object({ start: day, end: day }));
const namedId = z.object({ id: z.uuid(), name: z.string() });
const list = <T extends z.ZodMiniType>(entry: T) =>
    z.object({ value: z.array(entry) });
const weekdays = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
] as const;
const settings = z.object({
    workingDays: z.array(z.enum(weekdays)),
});
const iteration = z.extend(namedId, {
    attributes: z.object({ startDate: day, finishDate: day }),
});
const capacity = z.object({
    teamMember: z.object({ id: z.uuid(), displayName: z.string() }),
    activities: z.array(
        z.object({ capacityPerDay: z.number().check(z.nonnegative()) }),
    ),
    daysOff,
});
const relations = z.object({
    workItemRelations: z.array(
        z.object({ target: z.object({ id: z.int().check(z.positive()) }) }),
    ),
});
const assignedField = "System.AssignedTo";
const remainingField = "Microsoft.VSTS.Scheduling.RemainingWork";
const stateField = "System.State";
const workItem = z.object({
    id: z.int(),
    fields: z.object({
        [assignedField]: z.optional(z.object({ id: z.uuid() })),
        [remainingField]: z.optional(z.number().check(z.nonnegative())),
        [stateField]: z.string(),
    }),
});
const removedStates = new Set(["removed", "closed", "done", "completed"]);
const includesDate = (ranges: z.infer<typeof daysOff>, date: string) =>
    ranges.some(({ start, end }) => start <= date && date <= end);
const sameId = (left: string, right: string) =>
    left.toLowerCase() === right.toLowerCase();
const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
const calendar = new Intl.DateTimeFormat("sv-SE", {
    calendar: "iso8601",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
});

const workingDates = (
    start: string,
    finish: string,
    days: z.infer<typeof settings>["workingDays"],
    off: z.infer<typeof daysOff>,
) => {
    const date = new Date(start);
    const last = Date.parse(finish);
    if (last < date.getTime() || last - date.getTime() > 366 * 86_400_000)
        throw new Error("Azure Boards returned an invalid sprint date range.");
    const dates: string[] = [];
    while (date.getTime() <= last) {
        const iso = date.toISOString().slice(0, 10);
        if (
            days.some((day) => day === weekdays[date.getUTCDay()]) &&
            !includesDate(off, iso)
        )
            dates.push(iso);
        date.setUTCDate(date.getUTCDate() + 1);
    }
    return dates;
};

type Source = { organization: string; project: string };
type AzureRead = (
    organization: string,
    path: string,
    body?: unknown,
) => Promise<unknown>;

export const createSprintReader = (read: AzureRead) => {
    return async ({ organization, project }: Source, errors: string[]) => {
        const today = calendar.format(new Date());
        const prefix = `Azure Boards ${organization}/${project}`;
        const api = (path: string, body?: unknown) =>
            read(organization, path, body);
        const projectPath = encodeURIComponent(project);
        const sprints: Sprint[] = [];
        try {
            const teams = list(namedId).parse(
                await api(
                    `/_apis/projects/${projectPath}/teams?$mine=true&api-version=7.1`,
                ),
            ).value;
            if (!teams.length) return sprints;
            const { authenticatedUser } = z
                .object({
                    authenticatedUser: z.object({ id: z.uuid() }),
                })
                .parse(
                    await api(
                        "/_apis/connectionData?connectOptions=0&lastChangeId=-1&lastChangeId64=-1",
                    ),
                );
            for (const team of teams) {
                const base = `/${projectPath}/${team.id}/_apis/work/teamsettings`;
                try {
                    const current = list(iteration).parse(
                        await api(
                            `${base}/iterations?$timeframe=current&api-version=7.1`,
                        ),
                    ).value;
                    if (!current.length) continue;
                    const { workingDays } = settings.parse(
                        await api(`${base}?api-version=7.1`),
                    );
                    for (const sprint of current) {
                        const path = `${base}/iterations/${sprint.id}`;
                        const { daysOff: teamDaysOff } = z
                            .object({ daysOff })
                            .parse(
                                await api(
                                    `${path}/teamdaysoff?api-version=7.1`,
                                ),
                            );
                        const dates = workingDates(
                            sprint.attributes.startDate,
                            sprint.attributes.finishDate,
                            workingDays,
                            teamDaysOff,
                        );
                        const summary: Sprint = {
                            key: `${organization}/${project}/${team.id}/${sprint.id}`,
                            team: team.name,
                            name: sprint.name,
                            finish: sprint.attributes.finishDate,
                            workingDates: dates,
                        };
                        sprints.push(summary);
                        try {
                            const member = capacity.parse(
                                await api(
                                    `${path}/capacities/${authenticatedUser.id}?api-version=6.0`,
                                ),
                            );
                            if (
                                !sameId(
                                    member.teamMember.id,
                                    authenticatedUser.id,
                                )
                            )
                                throw new Error(
                                    "Azure Boards returned another member's capacity.",
                                );
                            const work = relations.parse(
                                await api(`${path}/workitems?api-version=7.1`),
                            );
                            const ids = [
                                ...new Set(
                                    work.workItemRelations.map(
                                        ({ target }) => target.id,
                                    ),
                                ),
                            ];
                            let assigned = 0;
                            for (
                                let index = 0;
                                index < ids.length;
                                index += 200
                            ) {
                                const batch = ids.slice(index, index + 200);
                                const { value } = list(workItem).parse(
                                    await api(
                                        `/${projectPath}/_apis/wit/workitemsbatch?api-version=7.1`,
                                        {
                                            ids: batch,
                                            fields: [
                                                assignedField,
                                                remainingField,
                                                stateField,
                                            ],
                                            errorPolicy: "Fail",
                                        },
                                    ),
                                );
                                const returned = new Set(
                                    value.map((item) => item.id),
                                );
                                if (
                                    value.length !== batch.length ||
                                    batch.some((id) => !returned.has(id))
                                )
                                    throw new Error(
                                        "Azure Boards did not return every sprint work item.",
                                    );
                                for (const { fields } of value) {
                                    const assignee = fields[assignedField];
                                    if (
                                        assignee &&
                                        sameId(
                                            assignee.id,
                                            authenticatedUser.id,
                                        ) &&
                                        !removedStates.has(
                                            fields[stateField].toLowerCase(),
                                        )
                                    )
                                        assigned += fields[remainingField] ?? 0;
                                }
                            }
                            const daily = member.activities.reduce(
                                (sum, activity) =>
                                    sum + activity.capacityPerDay,
                                0,
                            );
                            summary.capacity = {
                                person: {
                                    name: member.teamMember.displayName,
                                    avatarUrl: `https://dev.azure.com/${encodeURIComponent(organization)}/_api/_common/identityImage?id=${authenticatedUser.id}`,
                                },
                                assigned,
                                total:
                                    daily *
                                    dates.filter(
                                        (date) =>
                                            date >= today &&
                                            !includesDate(member.daysOff, date),
                                    ).length,
                            };
                        } catch (error) {
                            errors.push(
                                `${prefix} / ${team.name}: personal capacity unavailable: ${errorMessage(error)}`,
                            );
                        }
                    }
                } catch (error) {
                    errors.push(
                        `${prefix} / ${team.name}: sprint calendar unavailable: ${errorMessage(error)}`,
                    );
                }
            }
        } catch (error) {
            errors.push(
                `${prefix}: sprint information unavailable: ${errorMessage(error)}`,
            );
        }
        return sprints;
    };
};
