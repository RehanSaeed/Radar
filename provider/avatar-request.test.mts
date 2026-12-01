import { expect, test } from "vitest";
import { createAvatarRequest } from "./avatar-request.mjs";
import { createRequestScheduler } from "./requests.mjs";

test("routes Azure avatars through the organization scheduler but not GitHub avatars", async () => {
    const scheduler = createRequestScheduler(
        new Map([["example", Date.now() + 60000]]),
        { spacing: 0 },
    );
    const request = createAvatarRequest(scheduler);
    expect(
        await request(
            "https://avatars.githubusercontent.com/u/123",
            () => "github",
        ),
    ).toBe("github");
    await expect(
        request("https://dev.azure.com/example/_apis/avatar", () => "azure"),
    ).rejects.toThrow("cooldown");
});
