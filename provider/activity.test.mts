import { expect, test, vi } from "vitest";
import { createActivityReader, createProjectDiscoverer } from "./activity.mjs";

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
