import { test } from "vitest";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { adoAvatar, gravatarUrl, sha256 } from "./ado-user.mjs";

const hash = "973dfe463ec85785f5f95af5ba3906eedb2d931c24e69824a89ea65dba4e813b";

test("Gravatar receives only the SHA-256 of the trimmed lowercase address", () => {
    assert.equal(
        gravatarUrl("  Test@Example.com "),
        `https://www.gravatar.com/avatar/${hash}?d=404&s=80`,
    );
});

test("Azure DevOps avatars prefer the MCP link, then Gravatar for real addresses", () => {
    assert.deepEqual(
        adoAvatar({
            uniqueName: "test@example.com",
            _links: { avatar: { href: "https://dev.azure.com/org/avatar" } },
        }),
        {
            avatarUrl: "https://dev.azure.com/org/avatar",
            avatarFallbackUrl: `https://www.gravatar.com/avatar/${hash}?d=404&s=80`,
        },
    );
    assert.deepEqual(adoAvatar("Synthetic User <test@example.com>"), {
        avatarUrl: null,
        avatarFallbackUrl: `https://www.gravatar.com/avatar/${hash}?d=404&s=80`,
    });
    assert.deepEqual(
        adoAvatar({
            uniqueName: "CONTOSO\\synthetic",
            imageUrl: "http://dev.azure.com/org/avatar",
        }),
        { avatarUrl: null, avatarFallbackUrl: null },
    );
});

test("browser-safe SHA-256 matches Node for empty, multi-block and Unicode input", () => {
    for (const value of [
        "",
        "a".repeat(55),
        "b".repeat(64),
        "é@exämple.test",
        "x".repeat(200),
    ])
        assert.equal(
            sha256(value),
            createHash("sha256").update(value).digest("hex"),
        );
});
