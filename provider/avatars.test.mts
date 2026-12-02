import { expect, test, vi } from "vitest";
import assert from "node:assert/strict";
import { mkdtemp, rm, readdir, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
    createAvatarCache,
    createAzureAvatarFetch,
    readAvatarThreads,
} from "./avatars.mjs";

const azureCommand = vi.hoisted(() =>
    vi.fn<(...args: unknown[]) => Promise<{ stdout: string }>>(),
);
vi.mock("node:child_process", () => ({
    execFile: Object.assign(vi.fn(), {
        [Symbol.for("nodejs.util.promisify.custom")]: azureCommand,
    }),
}));

test.each([
    ["ERROR: Please run 'az login' to setup account.", /Please run 'az login'/],
    ["ERROR: Decryption failed: synthetic detail", /sign-in repair/],
])(
    "CLI failures with a null signal permit browser authentication: %s",
    async (stderr, diagnostic) => {
        azureCommand.mockRejectedValueOnce(
            Object.assign(
                new Error("Command failed: synthetic private detail"),
                {
                    code: 1,
                    killed: false,
                    signal: null,
                    stderr,
                },
            ),
        );
        const fetchImage = vi.fn<() => Promise<Response>>();
        const authenticated = createAzureAvatarFetch(undefined, fetchImage, {
            configDirectory: "synthetic-azure-profile",
        });
        await assert.rejects(
            authenticated("https://dev.azure.com/example/avatar"),
            (error: unknown) => {
                assert.ok(error instanceof Error);
                assert.match(error.message, /Azure CLI|sign.in/);
                assert.match(error.message, diagnostic);
                assert.doesNotMatch(error.message, /synthetic private detail/);
                assert.match(error.message, /no failed photo is cached/i);
                return true;
            },
        );
        assert.equal(fetchImage.mock.calls.length, 0);
        expect(azureCommand.mock.lastCall?.[2]).toMatchObject({
            env: { AZURE_CONFIG_DIR: "synthetic-azure-profile" },
        });
    },
);

test("Azure avatar fetch coalesces sign-in reads and never sends its token to GitHub or redirects", async () => {
    let reads = 0;
    const fetchImage = createAzureAvatarFetch(
        () => {
            reads++;
            return Promise.resolve({ accessToken: "test-placeholder" });
        },
        (url, options) => {
            if (url.includes("dev.azure.com")) {
                assert.equal(
                    new Headers(options?.headers).get("Authorization"),
                    "Bearer test-placeholder",
                );
                assert.equal(options?.redirect, "manual");
            } else
                assert.equal(
                    new Headers(options?.headers).get("Authorization"),
                    null,
                );
            return Promise.resolve(new Response("test"));
        },
    );
    await Promise.all([
        fetchImage("https://dev.azure.com/example/avatar/one"),
        fetchImage("https://dev.azure.com/example/avatar/two"),
    ]);
    await fetchImage("https://avatars.githubusercontent.com/u/123");
    assert.equal(reads, 1);
    await assert.rejects(
        fetchImage("https://attacker.invalid/avatar"),
        /Unsupported avatar source/,
    );
});
test("Azure sign-in failures are not remembered and do not become successful image responses", async () => {
    let calls = 0;
    const fetchImage = createAzureAvatarFetch(
        () => {
            if (++calls === 1) return Promise.reject(Error("Sign in required"));
            return Promise.resolve({ accessToken: "test-placeholder" });
        },
        () => Promise.resolve(new Response("test")),
    );
    await assert.rejects(
        fetchImage("https://dev.azure.com/example/avatar"),
        /Sign in required/,
    );
    assert.equal(
        (await fetchImage("https://dev.azure.com/example/avatar")).status,
        200,
    );
    assert.equal(calls, 2);
});

const source = "https://avatars.githubusercontent.com/u/123";
const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jP9sAAAAASUVORK5CYII=",
    "base64",
);

test("authenticated comment photo metadata rejects sign-in pages, invalid JSON shapes and oversized responses", async () => {
    const metadataSource =
        "https://dev.azure.com/example/project/_apis/git/repositories/repo/pullRequests/1/threads?api-version=7.1";
    const metadata = [{ id: 1, comments: [{ id: 2, author: {} }] }];
    const fetchMetadata = vi.fn((_source: string, options?: RequestInit) => {
        assert.equal(
            new Headers(options?.headers).get("Accept"),
            "application/json",
        );
        assert.equal(options?.redirect, "manual");
        return Promise.resolve(Response.json({ value: metadata }));
    });
    assert.deepEqual(
        await readAvatarThreads(metadataSource, fetchMetadata),
        metadata,
    );
    for (const response of [
        new Response(null, { status: 401 }),
        new Response("<html>Sign in</html>", {
            headers: { "content-type": "text/html" },
        }),
    ])
        await assert.rejects(
            readAvatarThreads(metadataSource, () => Promise.resolve(response)),
            /authenticated Azure DevOps connection/,
        );
    await assert.rejects(
        readAvatarThreads(metadataSource, () =>
            Promise.resolve(Response.json({ value: "invalid" })),
        ),
    );
    const cancel = vi.fn();
    await assert.rejects(
        readAvatarThreads(metadataSource, () =>
            Promise.resolve(
                new Response(
                    new ReadableStream<Uint8Array>({
                        start(controller) {
                            controller.enqueue(new Uint8Array(2097153));
                        },
                        cancel,
                    }),
                    { headers: { "content-type": "application/json" } },
                ),
            ),
        ),
        /exceeds 2 MiB/,
    );
    assert.equal(cancel.mock.calls.length, 1);
});

test("oversized thread history is cancelled before reading only the requested author comments", async () => {
    const source =
        "https://dev.azure.com/example/project/_apis/git/repositories/repo/pullRequests/1/threads?api-version=7.1";
    const cancel = vi.fn();
    const requests: string[] = [];
    const author = {
        imageUrl: "https://dev.azure.com/example/avatar",
    };
    const threads = await readAvatarThreads(
        source,
        (url) => {
            requests.push(url);
            if (url === source)
                return Promise.resolve(
                    new Response(
                        new ReadableStream<Uint8Array>({
                            start(controller) {
                                controller.enqueue(new Uint8Array(2097153));
                            },
                            cancel,
                        }),
                        { headers: { "content-type": "application/json" } },
                    ),
                );
            assert.equal(cancel.mock.calls.length, 1);
            return Promise.resolve(Response.json({ id: 2, author }));
        },
        [
            { threadId: "7", commentId: "2" },
            { threadId: "8", commentId: "2" },
        ],
    );
    assert.deepEqual(requests, [
        source,
        source.replace("/threads?", "/threads/7/comments/2?"),
        source.replace("/threads?", "/threads/8/comments/2?"),
    ]);
    assert.deepEqual(threads, [
        { id: "7", comments: [{ id: 2, author }] },
        { id: "8", comments: [{ id: 2, author }] },
    ]);
});

test.each(["unauthorized", "mismatched", "oversized", "invalid-reference"])(
    "targeted comment metadata fails explicitly for %s responses",
    async (failure) => {
        let requests = 0;
        const source = "https://dev.azure.com/example/threads?api-version=7.1";
        const oversized = () =>
            new Response(new Uint8Array(2097153), {
                headers: { "content-type": "application/json" },
            });
        await assert.rejects(
            readAvatarThreads(source, () => {
                if (++requests === 1) return Promise.resolve(oversized());
                return Promise.resolve(
                    failure === "unauthorized"
                        ? new Response(null, { status: 401 })
                        : failure === "oversized"
                          ? oversized()
                          : Response.json({ id: 99, author: {} }),
                );
            }, [
                {
                    threadId: failure === "invalid-reference" ? ".." : "7",
                    commentId: "2",
                },
            ]),
            failure === "unauthorized"
                ? /authenticated Azure DevOps connection/
                : failure === "oversized"
                  ? /exceeds 2 MiB/
                  : failure === "invalid-reference"
                    ? /numeric thread\/comment identifiers/
                    : /unexpected comment/,
        );
        assert.equal(
            requests,
            failure === "invalid-reference" ? 1 : 2,
            "A failed targeted read must not retry or continue reading comments.",
        );
    },
);

test("photo download timeouts start after request pacing and token acquisition", async () => {
    const directory = await mkdtemp(join(tmpdir(), "copilot-avatar-test-"));
    let downloadTimers = 0;
    vi.spyOn(AbortSignal, "timeout").mockImplementation(() => {
        downloadTimers++;
        return new AbortController().signal;
    });
    vi.spyOn(globalThis, "fetch").mockImplementation((_source, options) => {
        assert.equal(downloadTimers, 1);
        assert.equal(options?.signal?.aborted, false);
        return Promise.resolve(
            new Response(png, {
                headers: { "content-type": "image/png" },
            }),
        );
    });
    const authenticated = createAzureAvatarFetch(() => {
        assert.equal(
            downloadTimers,
            0,
            "token acquisition must not consume the image download budget",
        );
        return Promise.resolve({ accessToken: "test-placeholder" });
    });
    const cache = createAvatarCache(directory, async (source, options) => {
        await Promise.resolve();
        assert.equal(
            downloadTimers,
            0,
            "waiting for request pacing must not consume the image download budget",
        );
        return authenticated(source, options);
    });
    try {
        assert.equal(
            (await cache("https://dev.azure.com/example/avatar")).type,
            "image/png",
        );
    } finally {
        await rm(directory, { recursive: true });
    }
});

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

test("cache-only avatar reads do not request credentials or consume remote request capacity", async () => {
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
test("sign-in failures are not retained and a subsequent successful request recovers immediately", async () => {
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
        await assert.rejects(cache(source), /signed-in image connection/);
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

test("Azure DevOps SVG avatars are cached across restarts without accepting HTML or XML entities", async () => {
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
            "http://dev.azure.com/avatar",
            "https://dev.azure.com.attacker.invalid/avatar",
            "https://user:password@dev.azure.com/avatar",
            "https://dev.azure.com:8443/avatar",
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
