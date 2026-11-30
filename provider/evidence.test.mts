import { expect, test } from "vitest";
import { classify, evidenceDetails } from "./evidence.mjs";

test("rejects malformed reviewer votes instead of inferring readiness", () => {
    expect(() =>
        classify(
            { reviewers: [{ vote: "10" }] },
            [],
            null,
            {},
            "https://example.test/pr",
        ),
    ).toThrow();
});

test("rejects malformed build evidence instead of presenting it as complete", () => {
    expect(() =>
        evidenceDetails(
            {},
            [],
            { items: "invalid" },
            { organization: "o", project: "p", repository: "r" },
            "https://example.test/pr",
        ),
    ).toThrow();
});
