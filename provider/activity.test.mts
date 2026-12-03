import { afterEach, expect, test, vi } from "vitest";
import { createActivityReader, createProjectDiscoverer } from "./activity.mjs";

afterEach(() => vi.useRealTimers());

test("accepts slow host activity reads beyond the former browser deadline", async () => {
    vi.useFakeTimers();
    const execute = vi.fn(
        () =>
            new Promise((resolve) => {
                setTimeout(
                    () =>
                        resolve(JSON.stringify({ sessions: [{ id: "slow" }] })),
                    12000,
                );
            }),
    );
    const read = createActivityReader(execute, () => "self");
    const pending = expect(read()).resolves.toMatchObject({
        sessions: [{ id: "slow" }],
    });
    await vi.advanceTimersByTimeAsync(12000);
    await pending;
    expect(vi.getTimerCount()).toBe(0);
});

test("expires shared hung reads and recovers without accepting late stale results", async () => {
    vi.useFakeTimers();
    let resolveOld: (value: unknown) => void = () => undefined;
    let rejectOld: (reason: Error) => void = () => undefined;
    const execute = vi
        .fn<() => Promise<unknown>>()
        .mockImplementationOnce(
            () =>
                new Promise((resolve) => {
                    resolveOld = resolve;
                }),
        )
        .mockImplementationOnce(
            () =>
                new Promise((_, reject) => {
                    rejectOld = reject;
                }),
        )
        .mockResolvedValue(
            JSON.stringify({
                sessions: [{ id: "fresh", activity: { status: "busy" } }],
            }),
        );
    const read = createActivityReader(execute, () => "self");
    const first = expect(read()).rejects.toThrow(
        "get_sessions_status timed out",
    );
    const shared = expect(read()).rejects.toThrow(
        "get_sessions_status timed out",
    );
    await vi.advanceTimersByTimeAsync(30000);
    await Promise.all([first, shared]);
    expect(execute).toHaveBeenCalledTimes(1);
    const retry = expect(read()).rejects.toThrow(
        "get_sessions_status timed out",
    );
    resolveOld(JSON.stringify({ sessions: [{ id: "stale" }] }));
    await Promise.resolve();
    const sharedRetry = expect(read()).rejects.toThrow(
        "get_sessions_status timed out",
    );
    expect(execute).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(30000);
    await Promise.all([retry, sharedRetry]);
    const fresh = await read();
    rejectOld(new Error("Late host failure"));
    await Promise.resolve();
    expect(await read()).toEqual(fresh);
    expect(fresh.sessions).toMatchObject([{ id: "fresh", activity: "busy" }]);
    expect(execute).toHaveBeenCalledTimes(3);
    expect(vi.getTimerCount()).toBe(0);
});

test("retries rejected host reads and clears their deadline timers", async () => {
    vi.useFakeTimers();
    const execute = vi
        .fn()
        .mockRejectedValueOnce(new Error("Host unavailable"))
        .mockResolvedValue(JSON.stringify({ sessions: [] }));
    const read = createActivityReader(execute, () => "self");
    await expect(read()).rejects.toThrow("Host unavailable");
    expect(vi.getTimerCount()).toBe(0);
    await expect(read()).resolves.toMatchObject({ sessions: [] });
    expect(execute).toHaveBeenCalledTimes(2);
    expect(vi.getTimerCount()).toBe(0);
});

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
