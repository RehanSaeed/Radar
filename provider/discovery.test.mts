import { describe, expect, it } from "vitest";
import {
    chatActivity,
    groupSessions,
    parseNativeValue,
    parseResult,
} from "./discovery.mts";

describe("native discovery validation", () => {
    it("rejects malformed session identities instead of grouping them", () => {
        expect(() => groupSessions([{ id: 7 }], "self")).toThrow();
    });

    it("rejects malformed activity values rather than reporting them as valid", () => {
        expect(() =>
            chatActivity({ activity: { busy_for_seconds: "24" } }),
        ).toThrow();
    });

    it("rejects malformed connector and native envelopes", () => {
        expect(() => parseResult({ content: [{ type: "text" }] })).toThrow(
            "text block without text",
        );
        expect(() => parseNativeValue({ resultType: "success" })).toThrow(
            "returned no text",
        );
    });
});
