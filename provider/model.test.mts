import assert from "node:assert/strict";
import { test } from "vitest";
import { retryInterruptedRead } from "./model.mjs";

test("an interrupted connector read logs, waits, and retries once", async () => {
    let attempts = 0;
    const warnings: string[] = [],
        delays: number[] = [];
    const result = await retryInterruptedRead(
        () => {
            if (++attempts === 1)
                return Promise.reject(
                    new Error(
                        "Pending response rejected since connection got disposed",
                    ),
                );
            return Promise.resolve({ builds: [1] });
        },
        (error) => {
            if (!(error instanceof Error)) throw error;
            warnings.push(error.message);
        },
        (delay) => {
            delays.push(delay);
            return Promise.resolve();
        },
    );
    assert.deepEqual(result, { builds: [1] });
    assert.equal(attempts, 2);
    assert.equal(warnings.length, 1);
    assert.deepEqual(delays, [1000]);
});

test("connection recovery is bounded and does not retry permission or throttling failures", async () => {
    for (const [message, expected] of [
        ["Connection closed", 2],
        ["Authentication required", 1],
        ["Rate limit exceeded; retry after 60 seconds", 1],
    ] as const) {
        let attempts = 0;
        await assert.rejects(
            retryInterruptedRead(
                () => {
                    attempts++;
                    return Promise.reject(new Error(message));
                },
                () => {},
                () => Promise.resolve(),
            ),
            { message },
        );
        assert.equal(attempts, expected);
    }
});
