import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { createSprintReader } from "./sprint.mjs";

const team = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const iteration = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const me = "me@example.test";
const other = "other@example.test";
const source = { organization: "synthetic", project: "Synthetic project" };
type Fixtures = Map<string, unknown>;
const responses: Fixtures = new Map<string, unknown>([
    ["core_list_project_teams", [{ id: team, name: "Synthetic team" }]],
    [
        "repo_pull_request:list",
        [
            {
                createdBy: {
                    uniqueName: "ME@example.test",
                    displayName: "Synthetic contributor",
                },
            },
        ],
    ],
    [
        "work:list_team_iterations",
        [
            {
                id: iteration,
                name: "Sprint 1",
                attributes: {
                    startDate: "2026-12-07T00:00:00Z",
                    finishDate: "2026-12-13T00:00:00Z",
                },
            },
        ],
    ],
    [
        "work:get_team_settings",
        {
            workingDays: [
                "Monday",
                "Tuesday",
                "Wednesday",
                "Thursday",
                "Friday",
                "Sunday",
            ],
        },
    ],
    [
        "work:get_team_capacity",
        {
            teamMembers: [
                {
                    teamMember: { displayName: "Other", uniqueName: other },
                    activities: [{ capacityPerDay: 8 }],
                },
                {
                    teamMember: {
                        displayName: "Synthetic contributor",
                        uniqueName: me,
                    },
                    activities: [{ capacityPerDay: 2 }, { capacityPerDay: 3 }],
                    daysOff: [{ start: "2026-12-10", end: "2026-12-11" }],
                },
            ],
        },
    ],
    [
        "wit_work_item:list_for_iteration",
        {
            workItemRelations: [1, 2, 1, 3, 4].map((id) => ({
                target: { id },
            })),
        },
    ],
    [
        "wit_work_item:get_batch",
        [
            [1, `Synthetic contributor <${me}>`, 36.5, "Active"],
            [2, { uniqueName: other }, 10, "Active"],
            [3, { uniqueName: me }, 5, "Done"],
            [4, me, 8, "Removed"],
        ].map(([id, assignee, remaining, state]) => ({
            id,
            fields: {
                "System.AssignedTo": assignee,
                "Microsoft.VSTS.Scheduling.RemainingWork": remaining,
                "System.State": state,
            },
        })),
    ],
]);
const adapter = (override?: string, fixtures = responses) =>
    vi.fn((tool: string, args: Record<string, unknown>) => {
        if (args.orgName !== source.organization)
            return Promise.reject(Error("Unexpected organization"));
        const route =
            typeof args.action === "string" ? `${tool}:${args.action}` : tool;
        if (route === override) return Promise.reject(Error("Read failed"));
        if (!fixtures.has(route))
            return Promise.reject(Error(`Unexpected tool ${route}`));
        return Promise.resolve(fixtures.get(route));
    });

beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 7, 12));
});
afterEach(() => vi.useRealTimers());

test("uses MCP team workdays, personal time off and only the user's sprint work", async () => {
    const read = adapter();
    const errors: string[] = [];
    const [sprint] = await createSprintReader(read)(source, errors);
    expect(errors).toEqual([]);
    expect(sprint.workingDates).toEqual([
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
        "2026-12-10",
        "2026-12-11",
        "2026-12-13",
    ]);
    expect(sprint.capacity).toEqual({
        assigned: 36.5,
        total: 20,
        person: {
            name: "Synthetic contributor",
            avatarFallbackUrl: expect.stringMatching(
                /^https:\/\/www\.gravatar\.com\/avatar\/[0-9a-f]{64}\?d=404&s=80$/,
            ) as string,
        },
    });
    expect(read).toHaveBeenCalledWith(
        "wit_work_item",
        expect.objectContaining({ action: "get_batch", ids: [1, 2, 3, 4] }),
    );
    expect(read).toHaveBeenCalledWith(
        "core_list_project_teams",
        expect.objectContaining({ mine: true }),
    );
});

test.each([
    [new Date(2026, 10, 29, 12), 50],
    [new Date(2026, 10, 30, 12), 50],
    [new Date(2026, 11, 5, 12), 25],
    [new Date(2026, 11, 8, 12), 20],
    [new Date(2026, 11, 11, 12), 5],
    [new Date(2026, 11, 12, 12), 0],
])(
    "counts only remaining working days including today at %s",
    async (now, total) => {
        vi.setSystemTime(now);
        const fixtures = new Map(responses);
        fixtures.set("work:list_team_iterations", [
            {
                id: iteration,
                name: "Synthetic fortnight",
                attributes: {
                    startDate: "2026-11-30",
                    finishDate: "2026-12-11",
                },
            },
        ]);
        fixtures.set("work:get_team_settings", {
            workingDays: [
                "monday",
                "tuesday",
                "wednesday",
                "thursday",
                "friday",
            ],
        });
        fixtures.set("work:get_team_capacity", {
            teamMembers: [
                {
                    teamMember: {
                        displayName: "Synthetic contributor",
                        uniqueName: me,
                    },
                    activities: [{ capacityPerDay: 5 }],
                },
            ],
        });
        const errors: string[] = [];
        const [sprint] = await createSprintReader(adapter(undefined, fixtures))(
            source,
            errors,
        );
        expect(errors).toEqual([]);
        expect(sprint.workingDates).toHaveLength(10);
        expect(sprint.capacity).toMatchObject({ assigned: 36.5, total });
    },
);

test("keeps the sprint calendar without presenting a failed work-item read as zero assigned hours", async () => {
    const errors: string[] = [];
    const [sprint] = await createSprintReader(
        adapter("wit_work_item:get_batch"),
    )(source, errors);
    expect(sprint.workingDates).toHaveLength(6);
    expect(sprint.capacity).toBeUndefined();
    expect(errors[0]).toContain("personal capacity unavailable: Read failed");
});

test("reports an unidentified user instead of guessing a capacity entry", async () => {
    const fixtures = new Map(responses);
    fixtures.set("repo_pull_request:list", []);
    const errors: string[] = [];
    const [sprint] = await createSprintReader(adapter(undefined, fixtures))(
        source,
        errors,
    );
    expect(sprint.capacity).toBeUndefined();
    expect(errors[0]).toContain("does not expose the signed-in user");
});
