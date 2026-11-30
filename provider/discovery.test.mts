import { describe, expect, it } from "vitest";
import { chatActivity, groupSessions } from "./discovery.mts";

describe("native discovery validation", () => {
    it("rejects malformed session identities instead of grouping them", () => {
        expect(() => groupSessions([{ id: 7 }], "self")).toThrow();
    });

    it("rejects malformed activity values rather than reporting them as valid", () => {
        expect(() =>
            chatActivity({ activity: { busy_for_seconds: "24" } }),
        ).toThrow();
    });
});
