import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test, vi } from "vitest";
import { createIdentityStorage } from "./identity-storage.mjs";

test("encrypts cache data, serializes access and rejects tampering without plaintext fallback", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-identity-test-"));
    let key: string | undefined;
    const run = vi.fn((_command: string, args: string[], input?: string) => {
        if (args[0] === "store") {
            key = input;
            return Promise.resolve({ stdout: "", code: 0 });
        }
        return Promise.resolve({ stdout: key ?? "", code: key ? 0 : 1 });
    });
    const store = createIdentityStorage(directory, "linux", run);
    try {
        const secret =
            '{"cache":"synthetic-refresh-token","account":"synthetic"}';
        await store.transaction(async ({ load, save }) => {
            expect(await load()).toBeNull();
            await save(secret);
            expect(await load()).toBe(secret);
        });
        const path = join(directory, "cache.encrypted.json");
        const encrypted = await readFile(path, "utf8");
        expect(encrypted).not.toContain("synthetic");
        expect(
            run.mock.calls.every(
                ([, args]) =>
                    !args.some((arg) => arg.includes(key ?? "missing")),
            ),
        ).toBe(true);
        expect(
            run.mock.calls.find(([, args]) => args[0] === "store")?.[2],
        ).toBe(key);
        const order: number[] = [];
        await Promise.all(
            [1, 2, 3].map((value) =>
                store.transaction(async ({ load }) => {
                    expect(await load()).toBe(secret);
                    order.push(value);
                }),
            ),
        );
        expect(order).toEqual([1, 2, 3]);
        await writeFile(
            path,
            encrypted.replace(
                /"tag":"[^"]+"/,
                '"tag":"AAAAAAAAAAAAAAAAAAAAAA=="',
            ),
        );
        await expect(store.transaction(({ load }) => load())).rejects.toThrow(
            /OS-protected/,
        );
        expect(await readdir(directory)).toEqual(["cache.encrypted.json"]);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("requires a working OS keyring before persisting anything", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-identity-test-"));
    const run = vi.fn(() => Promise.resolve({ stdout: "", code: 2 }));
    try {
        const store = createIdentityStorage(directory, "linux", run);
        await expect(
            store.transaction(({ save }) => save("synthetic")),
        ).rejects.toThrow(/No plaintext fallback/);
        expect(await readdir(directory)).toEqual([]);
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("Windows protects its encryption key through DPAPI CurrentUser using stdin", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-identity-test-"));
    let secret = "";
    const run = vi.fn((_command: string, args: string[], input?: string) => {
        const script = Buffer.from(args.at(-1) ?? "", "base64").toString(
            "utf16le",
        );
        expect(script).toContain("DataProtectionScope]::CurrentUser");
        expect(args).not.toContain(input);
        if (script.includes("::Protect(")) {
            secret = input ?? "";
            return Promise.resolve({ stdout: "protected-key", code: 0 });
        }
        return Promise.resolve({ stdout: secret, code: 0 });
    });
    try {
        const store = createIdentityStorage(directory, "win32", run);
        await store.transaction(async ({ save, load }) => {
            await save("synthetic-token-cache");
            expect(await load()).toBe("synthetic-token-cache");
        });
        expect(await readFile(join(directory, "key.dpapi"), "utf8")).toBe(
            "protected-key",
        );
        expect(
            await readFile(join(directory, "cache.encrypted.json"), "utf8"),
        ).not.toContain("synthetic-token");
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test("macOS writes only to Keychain stdin and verifies the stored key", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-identity-test-"));
    let key = "";
    const run = vi.fn((_command: string, args: string[], input?: string) => {
        if (args[0] === "-i") {
            key = input?.match(/ -w ([A-Za-z\d+/=]+)\n/)?.[1] ?? "";
            return Promise.resolve({ stdout: "", code: 0 });
        }
        return Promise.resolve({ stdout: key, code: key ? 0 : 44 });
    });

    try {
        const store = createIdentityStorage(directory, "darwin", run);
        await store.transaction(async ({ save, load }) => {
            await save("synthetic-cache");
            expect(await load()).toBe("synthetic-cache");
        });

        expect(run.mock.calls.every(([, args]) => !args.includes(key))).toBe(
            true,
        );
    } finally {
        await rm(directory, { recursive: true, force: true });
    }
});

test.skipIf(process.platform !== "win32")(
    "round-trips an isolated cache with real Windows DPAPI",
    async () => {
        const directory = await mkdtemp(join(tmpdir(), "radar-dpapi-test-"));
        try {
            const store = createIdentityStorage(directory);
            await store.transaction(async ({ save, load }) => {
                await save("synthetic-native-dpapi-cache");
                expect(await load()).toBe("synthetic-native-dpapi-cache");
            });
            expect(
                await readFile(join(directory, "key.dpapi"), "utf8"),
            ).not.toContain("synthetic");
            expect(
                await readFile(join(directory, "cache.encrypted.json"), "utf8"),
            ).not.toContain("synthetic");
        } finally {
            await rm(directory, { recursive: true, force: true });
        }
    },
    30000,
);
