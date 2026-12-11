import { test } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp, rm, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAvatarCache } from "./avatars.mjs";
const source = "https://avatars.githubusercontent.com/u/123";
const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP9sAAAAASUVORK5CYII=",
    "base64",
);

test("avatar requests coalesce and successful images survive cache recreation", async () => {
    const directory = await mkdtemp(join(tmpdir(), "copilot-avatar-test-"));
    let calls = 0;
    const fetchImage = () => {
        calls++;
        return Promise.resolve(
            new Response(png, { headers: { "content-type": "image/png" } }),
        );
    };
    try {
        const cache = createAvatarCache(directory, fetchImage);
        const [first, second] = await Promise.all([
            cache(source),
            cache(source),
        ]);
        assert.deepEqual(first, second);
        assert.deepEqual(Buffer.from(first.content, "base64"), png);
        assert.equal(calls, 1);
        assert.deepEqual(
            await createAvatarCache(directory, fetchImage)(source),
            first,
        );
        assert.equal(calls, 1);
    } finally {
        await rm(directory, { recursive: true });
    }
});

test("cache-only avatar reads do not consume remote request capacity", async () => {
    const directory = await mkdtemp(join(tmpdir(), "copilot-avatar-test-"));
    let calls = 0;
    const cache = createAvatarCache(directory, () => {
        calls++;
        return Promise.resolve(
            new Response(png, { headers: { "content-type": "image/png" } }),
        );
    });
    try {
        assert.equal(await cache.peek(source), null);
        assert.equal(calls, 0);
        const image = await cache(source);
        assert.deepEqual(await cache.peek(source), image);
        assert.equal(calls, 1);
    } finally {
        await rm(directory, { recursive: true });
    }
});
test("access failures are not retained and a subsequent successful request recovers immediately", async () => {
    const directory = await mkdtemp(join(tmpdir(), "copilot-avatar-test-"));
    let calls = 0;
    const fetchImage = (_url: string, options?: RequestInit) => {
        calls++;
        assert.equal(options?.redirect, "manual");
        return Promise.resolve(
            calls === 1
                ? new Response("<html>Sign in</html>", {
                      status: 203,
                      headers: { "content-type": "text/html" },
                  })
                : new Response(png, {
                      headers: { "content-type": "image/png" },
                  }),
        );
    };
    try {
        const cache = createAvatarCache(directory, fetchImage);
        await assert.rejects(cache(source), /redirected or denied access/);
        assert.deepEqual(await readdir(directory), []);
        assert.equal((await cache(source)).type, "image/png");
        assert.equal(calls, 2);
    } finally {
        await rm(directory, { recursive: true });
    }
});

test("legacy negative records are evicted and undecodable photos can be invalidated", async () => {
    const directory = await mkdtemp(join(tmpdir(), "copilot-avatar-test-"));
    let calls = 0;
    try {
        await writeFile(
            join(
                directory,
                createHash("sha256").update(source).digest("hex") + ".json",
            ),
            JSON.stringify({
                error: "Old sign-in failure",
                until: Date.now() + 600000,
            }),
        );
        const cache = createAvatarCache(directory, () => {
            calls++;
            return Promise.resolve(
                new Response(png, {
                    headers: { "content-type": "image/png" },
                }),
            );
        });
        assert.equal((await cache(source)).error, undefined);
        assert.equal(calls, 1);
        await cache.invalidate(source);
        assert.deepEqual(await readdir(directory), []);
        await cache(source);
        assert.equal(calls, 2);
    } finally {
        await rm(directory, { recursive: true });
    }
});

test("SVG avatars are cached across restarts without accepting HTML or XML entities", async () => {
    const directory = await mkdtemp(join(tmpdir(), "copilot-avatar-test-"));
    const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="16" fill="#287d36"/></svg>';
    let calls = 0,
        content = svg;
    const fetchImage = (_source: string, options?: RequestInit) => {
        calls++;
        if (
            !new Headers(options?.headers)
                .get("Accept")
                ?.includes("image/svg+xml")
        )
            return Promise.resolve(new Response(null, { status: 406 }));
        return Promise.resolve(
            new Response(content, {
                headers: { "content-type": "image/svg+xml" },
            }),
        );
    };
    try {
        const cache = createAvatarCache(directory, fetchImage);
        const image = await cache(source);
        assert.equal(image.type, "image/svg+xml");
        assert.equal(Buffer.from(image.content, "base64").toString(), svg);
        assert.deepEqual(
            await createAvatarCache(directory, fetchImage)(source),
            image,
        );
        assert.equal(calls, 1);
        await cache.invalidate(source);
        for (content of [
            "<html>Sign in</html>",
            '<!DOCTYPE svg [<!ENTITY file SYSTEM "file:///test">]>' + svg,
        ]) {
            await assert.rejects(cache(source), /not a valid image/);
        }
    } finally {
        await rm(directory, { recursive: true });
    }
});

test("avatar caching rejects unsafe sources and HTML disguised as an image", async () => {
    const directory = await mkdtemp(join(tmpdir(), "copilot-avatar-test-"));
    let calls = 0;
    try {
        const cache = createAvatarCache(directory, () => {
            calls++;
            return Promise.resolve(
                new Response("<html>Not a photo</html>", {
                    headers: { "content-type": "image/png" },
                }),
            );
        });

        for (const url of [
            "http://avatars.githubusercontent.com/u/1",
            "https://avatars.githubusercontent.com.attacker.invalid/u/1",
            "https://user:password@avatars.githubusercontent.com/u/1",
            "https://avatars.githubusercontent.com:8443/u/1",
            "https://dev.azure.com/example/_apis/GraphProfile/MemberAvatars/synthetic",
            "https://example.visualstudio.com/_api/_common/identityImage?id=1",
        ]) {
            await assert.rejects(cache(url), /Unsupported avatar source/);
        }
        assert.equal(calls, 0);
        await assert.rejects(cache(source), /not a valid image/);
    } finally {
        await rm(directory, { recursive: true });
    }
});

test("avatar caching rejects missing and oversized response bodies", async () => {
    const directory = await mkdtemp(join(tmpdir(), "copilot-avatar-test-"));
    let response = new Response(null, {
        headers: { "content-type": "image/png" },
    });
    const cache = createAvatarCache(directory, () => Promise.resolve(response));
    try {
        await assert.rejects(cache(source), /no image body/);
        response = new Response(Buffer.alloc(524289), {
            headers: { "content-type": "image/png" },
        });
        await assert.rejects(cache(source), /exceeds 512 KiB/);
        assert.deepEqual(await readdir(directory), []);
    } finally {
        await rm(directory, { recursive: true });
    }
});
