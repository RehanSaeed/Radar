import { expect, test } from "vitest";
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
    const unavailable = createProjectDiscoverer(
        () => Promise.resolve({ tools: [] }),
        execute,
        () => "self",
        read,
    );
    await expect(unavailable()).rejects.toThrow(
        "does not expose session discovery",
    );
});
