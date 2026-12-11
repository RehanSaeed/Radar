import * as z from "zod/mini";
import {
    missingAdoUser,
    readAdoUser,
    sameAdoUser,
    adoAvatar,
    type AdoCall,
} from "./ado-user.mjs";

export const sprintSchema = z.object({
    key: z.string(),
    team: z.string(),
    name: z.string(),
    finish: z.iso.date(),
    workingDates: z.array(z.iso.date()),
    capacity: z.optional(
        z.object({
            person: z.object({
                name: z.string(),
                avatarUrl: z.optional(z.string()),
                avatarFallbackUrl: z.optional(z.string()),
            }),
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
const namedId = z.looseObject({ id: z.string(), name: z.string() });
const weekdays = [
    "sunday",
    "monday",
    "tuesday",
    "wednesday",
    "thursday",
    "friday",
    "saturday",
] as const;
const settings = z.looseObject({
    workingDays: z.array(
        z.pipe(
            z.string(),
            z.transform((value) => value.toLowerCase()),
        ),
    ),
});
const iteration = z.extend(namedId, {
    attributes: z.looseObject({ startDate: day, finishDate: day }),
});
const capacity = z.looseObject({
    teamMembers: z.array(
        z.looseObject({
            teamMember: z.looseObject({
                displayName: z.string(),
                uniqueName: z.string(),
            }),
            activities: z.array(
                z.looseObject({
                    capacityPerDay: z.number().check(z.nonnegative()),
                }),
            ),
            daysOff: z.optional(daysOff),
        }),
    ),
});
const relations = z.looseObject({
    workItemRelations: z.array(
        z.looseObject({
            target: z.looseObject({ id: z.int().check(z.positive()) }),
        }),
    ),
});
const assignedField = "System.AssignedTo";
const remainingField = "Microsoft.VSTS.Scheduling.RemainingWork";
const stateField = "System.State";
const workItem = z.looseObject({
    id: z.int(),
    fields: z.looseObject({
        [assignedField]: z.optional(z.unknown()),
        [remainingField]: z.optional(z.number().check(z.nonnegative())),
        [stateField]: z.string(),
    }),
});
const removedStates = new Set(["removed", "closed", "done", "completed"]);
const includesDate = (ranges: z.infer<typeof daysOff>, date: string) =>
    ranges.some(({ start, end }) => start <= date && date <= end);
const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);
const calendar = new Intl.DateTimeFormat("sv-SE", {
    calendar: "iso8601",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
});

const workingDates = (start: string, finish: string, days: string[]) => {
    const date = new Date(start);
    const last = Date.parse(finish);
    if (last < date.getTime() || last - date.getTime() > 366 * 86_400_000)
        throw new Error("Azure Boards returned an invalid sprint date range.");
    const dates: string[] = [];
    while (date.getTime() <= last) {
        if (days.includes(weekdays[date.getUTCDay()]))
            dates.push(date.toISOString().slice(0, 10));
        date.setUTCDate(date.getUTCDate() + 1);
    }
    return dates;
};

type Source = { organization: string; project: string };

/**
 * Reads current sprints through the Azure DevOps MCP. The MCP does not expose
 * team days off, so working dates exclude only non-working weekdays.
 */
export const createSprintReader = (call: AdoCall) => {
    return async ({ organization, project }: Source, errors: string[]) => {
        const today = calendar.format(new Date());
        const prefix = `Azure Boards ${organization}/${project}`;
        const scope = { orgName: organization, project };
        const sprints: Sprint[] = [];
        try {
            const teams = z.parse(
                z.array(namedId),
                await call("core_list_project_teams", {
                    ...scope,
                    mine: true,
                }),
            );
            if (!teams.length) return sprints;
            let user: Awaited<ReturnType<typeof readAdoUser>> | undefined;
            for (const team of teams) {
                const work = (args: Record<string, unknown>) =>
                    call("work", { ...scope, team: team.id, ...args });
                try {
                    const current = z.parse(
                        z.array(iteration),
                        await work({
                            action: "list_team_iterations",
                            timeframe: "current",
                        }),
                    );
                    if (!current.length) continue;
                    const { workingDays } = z.parse(
                        settings,
                        await work({ action: "get_team_settings" }),
                    );
                    for (const sprint of current) {
                        const dates = workingDates(
                            sprint.attributes.startDate,
                            sprint.attributes.finishDate,
                            workingDays,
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
                            user ??= await readAdoUser(
                                call,
                                organization,
                                project,
                            );
                            if (!user) throw new Error(missingAdoUser);
                            const { uniqueName } = user;
                            const member = z
                                .parse(
                                    capacity,
                                    await work({
                                        action: "get_team_capacity",
                                        iterationId: sprint.id,
                                    }),
                                )
                                .teamMembers.find((entry) =>
                                    sameAdoUser(entry.teamMember, uniqueName),
                                );
                            if (!member)
                                throw new Error(
                                    "you have no capacity entry in this sprint",
                                );
                            const ids = [
                                ...new Set(
                                    z
                                        .parse(
                                            relations,
                                            await call("wit_work_item", {
                                                ...scope,
                                                action: "list_for_iteration",
                                                team: team.id,
                                                iterationId: sprint.id,
                                            }),
                                        )
                                        .workItemRelations.map(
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
                                const value = z.parse(
                                    z.array(workItem),
                                    await call("wit_work_item", {
                                        ...scope,
                                        action: "get_batch",
                                        ids: batch,
                                        fields: [
                                            assignedField,
                                            remainingField,
                                            stateField,
                                        ],
                                    }),
                                );
                                const returned = new Set(
                                    value.map((item) => item.id),
                                );
                                if (batch.some((id) => !returned.has(id)))
                                    throw new Error(
                                        "Azure Boards did not return every sprint work item.",
                                    );
                                for (const { fields } of value)
                                    if (
                                        sameAdoUser(
                                            fields[assignedField],
                                            uniqueName,
                                        ) &&
                                        !removedStates.has(
                                            fields[stateField].toLowerCase(),
                                        )
                                    )
                                        assigned += fields[remainingField] ?? 0;
                            }
                            const daily = member.activities.reduce(
                                (sum, activity) =>
                                    sum + activity.capacityPerDay,
                                0,
                            );
                            const avatar = adoAvatar(member.teamMember);
                            summary.capacity = {
                                person: {
                                    name: member.teamMember.displayName,
                                    ...(avatar.avatarUrl
                                        ? { avatarUrl: avatar.avatarUrl }
                                        : {}),
                                    ...(avatar.avatarFallbackUrl
                                        ? {
                                              avatarFallbackUrl:
                                                  avatar.avatarFallbackUrl,
                                          }
                                        : {}),
                                },
                                assigned,
                                total:
                                    daily *
                                    dates.filter(
                                        (date) =>
                                            date >= today &&
                                            !includesDate(
                                                member.daysOff ?? [],
                                                date,
                                            ),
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
