import { expect, test, vi } from "vitest";
import { createSprintReader } from "./sprint.mjs";

const team = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const iteration = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const me = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
const other = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const source = { organization: "synthetic", project: "Synthetic project" };
const responses = new Map<string, unknown>([
    ["teams", { value: [{ id: team, name: "Synthetic team" }] }],
    ["connectionData", { authenticatedUser: { id: me } }],
    [
        "iterations",
        {
            value: [
                {
                    id: iteration,
                    name: "Sprint 1",
                    attributes: {
                        startDate: "2026-12-07T00:00:00Z",
                        finishDate: "2026-12-13T00:00:00Z",
                    },
                },
            ],
        },
    ],
    [
        "teamsettings",
        {
            workingDays: [
                "monday",
                "tuesday",
                "wednesday",
                "thursday",
                "friday",
                "sunday",
            ],
        },
    ],
    ["teamdaysoff", { daysOff: [{ start: "2026-12-09", end: "2026-12-10" }] }],
    [
        me,
        {
            teamMember: { id: me, displayName: "Synthetic contributor" },
            activities: [{ capacityPerDay: 2 }, { capacityPerDay: 3 }],
            daysOff: [{ start: "2026-12-10", end: "2026-12-11" }],
        },
    ],
    [
        "workitems",
        {
            workItemRelations: [1, 2, 1, 3, 4].map((id) => ({
                target: { id },
            })),
        },
    ],
    [
        "workitemsbatch",
        {
            value: [
                [1, me, 36.5, "Active"],
                [2, other, 10, "Active"],
                [3, me, 5, "Done"],
                [4, me, 8, "Removed"],
            ].map(([id, assignee, remaining, state]) => ({
                id,
                fields: {
                    "System.AssignedTo": { id: assignee },
                    "Microsoft.VSTS.Scheduling.RemainingWork": remaining,
                    "System.State": state,
                },
            })),
        },
    ],
]);
const adapter = (override?: string) =>
    vi.fn((organization: string, path: string) => {
        if (organization !== source.organization)
            return Promise.reject(Error("Unexpected organization"));
        const route = path.split("?")[0].split("/").at(-1) ?? "";
        if (route === override) return Promise.reject(Error("Read failed"));
        if (!responses.has(route))
            return Promise.reject(Error("Unexpected path"));
        return Promise.resolve(responses.get(route));
    });

test("uses team workdays and holidays, personal time off, and only the signed-in member's sprint work", async () => {
    const read = adapter();
    const errors: string[] = [];
    const [sprint] = await createSprintReader(read)(source, errors);
    expect(errors).toEqual([]);
    expect(sprint.workingDates).toEqual([
        "2026-12-07",
        "2026-12-08",
        "2026-12-11",
        "2026-12-13",
    ]);
    expect(sprint.capacity).toMatchObject({
        assigned: 36.5,
        total: 15,
        person: { name: "Synthetic contributor" },
    });
    expect(read).toHaveBeenCalledWith(
        "synthetic",
        "/Synthetic%20project/_apis/wit/workitemsbatch?api-version=7.1",
        expect.objectContaining({ ids: [1, 2, 3, 4] }),
    );
});

test("keeps the sprint calendar without presenting a failed work-item read as zero assigned hours", async () => {
    const errors: string[] = [];
    const [sprint] = await createSprintReader(adapter("workitemsbatch"))(
        source,
        errors,
    );
    expect(sprint.workingDates).toHaveLength(4);
    expect(sprint.capacity).toBeUndefined();
    expect(errors[0]).toContain("personal capacity unavailable: Read failed");
});
