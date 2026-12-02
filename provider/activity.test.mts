import { expect, test, vi } from "vitest";
import { createActivityReader, createProjectDiscoverer } from "./activity.mjs";

test("enriches root chats with host entity types before grouping, even without live status coverage", async () => {
    const execute = vi.fn((name: string, args: Record<string, unknown>) =>
        Promise.resolve(
            JSON.stringify(
                name === "list_sessions_and_chats"
                    ? [
                          {
                              id: "project",
                              type: "chat",
                              title: "Synthetic root",
                          },
                          { id: "chat", type: "chat", title: "Synthetic root" },
                          {
                              id: "child",
                              type: "session",
                              coordinating_creator_session_id: "parent",
                          },
                          { id: "parent", type: "chat", session_type: "agent" },
                          {
                              id: "nested",
                              type: "chat",
                              parent_session_id: "parent",
                          },
                          { id: "mine", type: "chat", is_my_copilot: true },
                      ]
                    : {
                          id: args.project_session_id,
                          session_type:
                              args.project_session_id === "project"
                                  ? "agent"
                                  : "general_chat",
                      },
            ),
        ),
    );
    const discover = createProjectDiscoverer(
        () =>
            Promise.resolve({
                tools: [
                    { name: "list_sessions_and_chats" },
                    { name: "get_session" },
                ],
            }),
        execute,
        () => "self",
        createActivityReader(execute, () => "self"),
    );
    const data = await discover.data();
    expect(data.groups.find((group) => group.id === "project")).toMatchObject({
        chats: [],
    });
    expect(
        data.groups.find((group) => group.id === "ungrouped")?.chats,
    ).toMatchObject([{ id: "chat" }]);
    expect(data.items[0]).toMatchObject({ session_type: "agent" });
    expect(execute.mock.calls).toEqual([
        ["list_sessions_and_chats", {}],
        ["get_session", { project_session_id: "project" }],
        ["get_session", { project_session_id: "chat" }],
    ]);
});

test("rejects mismatched session detail identities instead of assigning another entity's type", async () => {
    const execute = (name: string) =>
        Promise.resolve(
            JSON.stringify(
                name === "list_sessions_and_chats"
                    ? [{ id: "root", type: "chat" }]
                    : { id: "different", session_type: "agent" },
            ),
        );
    const discover = createProjectDiscoverer(
        () =>
            Promise.resolve({
                tools: [
                    { name: "list_sessions_and_chats" },
                    { name: "get_session" },
                ],
            }),
        execute,
        () => "self",
        createActivityReader(execute, () => "self"),
    );
    await expect(discover()).rejects.toThrow("different identity");
});

test("shares activity reads, excludes the current session and preserves status", async () => {
    let reads = 0;
    const read = createActivityReader(
        () => {
            reads++;
            return Promise.resolve(
                JSON.stringify({
                    sessions: [
                        { id: "self" },
                        { id: "child", activity: { status: "busy" } },
                    ],
                }),
            );
        },
        () => "self",
    );
    const [first, second] = await Promise.all([read(), read()]);
    expect(first).toEqual(second);
    expect(first.sessions).toMatchObject([{ id: "child", activity: "busy" }]);
    expect(reads).toBe(1);
});

test("discovers coordinator relationships and reports unavailable host tools", async () => {
    const execute = (name: string) =>
        Promise.resolve(
            name === "list_sessions_and_chats"
                ? JSON.stringify([{ id: "child", name: "Synthetic chat" }])
                : JSON.stringify({
                      sessions: [{ id: "child", activity: { status: "idle" } }],
                  }),
        );
    const read = createActivityReader(execute, () => "self");
    const discover = createProjectDiscoverer(
        () =>
            Promise.resolve({
                tools: [
                    { name: "list_sessions_and_chats" },
                    { name: "get_sessions_status" },
                ],
            }),
        execute,
        () => "self",
        read,
    );
    const groups = await discover();
    expect(groups[0].chats[0]).toMatchObject({ id: "child", activity: "idle" });
    const data = await discover.data();
    expect(data.items).toMatchObject([{ id: "child" }]);
    expect(data.groups[0].chats[0]).toMatchObject({ id: "child" });
    const unavailableExecute = vi.fn(execute);
    const unavailable = createProjectDiscoverer(
        () => Promise.resolve({ tools: [] }),
        unavailableExecute,
        () => "self",
        read,
    );
    await expect(unavailable()).rejects.toThrow(
        "has not made list_sessions_and_chats available to Radar",
    );
    expect(unavailableExecute).not.toHaveBeenCalled();
});

test("preserves scoped activity coverage without turning omitted or unknown sessions into idle", async () => {
    const read = createActivityReader(
        () =>
            Promise.resolve(
                JSON.stringify({
                    scope: "coordinated_sessions",
                    sessions: [
                        { id: "self" },
                        { id: "child", activity: { status: "busy" } },
                        { id: "unknown", is_running: false },
                    ],
                }),
            ),
        () => "self",
    );
    expect(await read()).toMatchObject({
        scope: "coordinated_sessions",
        sessions: [
            { id: "child", activity: "busy" },
            { id: "unknown", activity: "unknown" },
        ],
    });
});
