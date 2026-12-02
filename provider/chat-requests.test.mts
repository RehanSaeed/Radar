import { expect, test } from "vitest";
import { createChatRequestGuard } from "./chat-requests.mjs";

const request = {
    chatUrl: "copilot://chat/synthetic",
    requestId: "11111111-1111-1111-1111-111111111111",
};

test("blocks concurrent submissions to the same chat and duplicate attempts", async () => {
    const guard = createChatRequestGuard("estimate");
    let release: () => void = () => {
        throw new Error("Missing test release.");
    };
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const first = guard(request, async (_input, markAttempted) => {
        markAttempted();
        await gate;
        return "submitted";
    });
    await expect(
        guard(request, () => Promise.resolve("duplicate")),
    ).rejects.toThrow("already attempted");
    await expect(
        guard(
            { ...request, requestId: "22222222-2222-2222-2222-222222222222" },
            () => Promise.resolve("duplicate"),
        ),
    ).rejects.toThrow("already being submitted");
    release();
    expect(await first).toBe("submitted");
});

test("allows a retry when preparation failed before submission", async () => {
    const guard = createChatRequestGuard("fix");
    await expect(
        guard(request, () => Promise.reject(new Error("Preparation failed"))),
    ).rejects.toThrow("Preparation failed");
    expect(await guard(request, () => Promise.resolve("prepared"))).toBe(
        "prepared",
    );
    await expect(guard({}, () => Promise.resolve())).rejects.toThrow(
        "Invalid fix request",
    );
});

test("serializes report-only requests with a distinct summary guard", async () => {
    const guard = createChatRequestGuard("summary");
    let release: () => void = () => {
        throw new Error("Missing test release.");
    };
    const gate = new Promise<void>((resolve) => {
        release = resolve;
    });
    const first = guard(request, async (_input, markAttempted) => {
        markAttempted();
        await gate;
        return "submitted";
    });
    await expect(
        guard(
            { ...request, requestId: "22222222-2222-2222-2222-222222222222" },
            () => Promise.resolve("duplicate"),
        ),
    ).rejects.toThrow("A summary request is already being submitted");
    release();
    expect(await first).toBe("submitted");
});
