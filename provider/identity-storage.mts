import { execFile } from "node:child_process";
import {
    createCipheriv,
    createDecipheriv,
    createHash,
    randomBytes,
    timingSafeEqual,
} from "node:crypto";
import { mkdir, readFile, open, unlink } from "node:fs/promises";
import { join, resolve } from "node:path";
import { z } from "zod";
import { writeJsonAtomically } from "./persistence.mjs";

const envelopeSchema = z.object({
    version: z.literal(1),
    iv: z.string(),
    tag: z.string(),
    ciphertext: z.string(),
});
const storageError = () =>
    new Error(
        "Radar's OS-protected sign-in storage is unavailable or invalid. Unlock your system keychain and retry. Linux requires Secret Service and secret-tool. No plaintext fallback is permitted.",
    );
type Run = (
    command: string,
    args: string[],
    input?: string,
) => Promise<{ stdout: string; code: number }>;

const runCommand: Run = (command, args, input) =>
    new Promise((resolve, reject) => {
        const child = execFile(
            command,
            args,
            { timeout: 15000, maxBuffer: 1048576, windowsHide: true },
            (error, stdout) => {
                if (error && (typeof error.code !== "number" || error.killed))
                    reject(storageError());
                else
                    resolve({
                        stdout,
                        code: typeof error?.code === "number" ? error.code : 0,
                    });
            },
        );
        child.stdin?.on("error", () => {
            reject(storageError());
        });
        child.stdin?.end(input ?? "");
    });

export const createIdentityStorage = (
    directory: string,
    platform: NodeJS.Platform = process.platform,
    run: Run = runCommand,
) => {
    const cachePath = join(directory, "cache.encrypted.json");
    const keyPath = join(directory, "key.dpapi");
    const account = createHash("sha256")
        .update(resolve(directory))
        .digest("hex");
    const service = "com.github.radar.oauth";
    const dpapi = async (value: string, protect: boolean) => {
        const operation = protect ? "Protect" : "Unprotect";
        const script = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $data=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $result=[Security.Cryptography.ProtectedData]::${operation}($data,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Out.Write([Convert]::ToBase64String($result))`;
        const result = await run(
            "powershell.exe",
            [
                "-NoProfile",
                "-NonInteractive",
                "-EncodedCommand",
                Buffer.from(script, "utf16le").toString("base64"),
            ],
            value,
        );
        if (result.code !== 0) throw storageError();
        return result.stdout.trim();
    };
    const readKey = async (create: boolean): Promise<Buffer> => {
        let encoded: string;
        if (platform === "win32") {
            let protectedKey: string;
            try {
                protectedKey = await readFile(keyPath, "utf8");
            } catch (error) {
                if (
                    !create ||
                    !(error instanceof Error) ||
                    !("code" in error) ||
                    error.code !== "ENOENT"
                )
                    throw storageError();
                protectedKey = await dpapi(
                    randomBytes(32).toString("base64"),
                    true,
                );
                const file = await open(keyPath, "wx", 0o600);
                try {
                    await file.writeFile(protectedKey);
                } finally {
                    await file.close();
                }
            }
            encoded = await dpapi(protectedKey, false);
        } else if (platform === "darwin" || platform === "linux") {
            const lookup = () =>
                platform === "darwin"
                    ? run("security", [
                          "find-generic-password",
                          "-s",
                          service,
                          "-a",
                          account,
                          "-w",
                      ])
                    : run("secret-tool", [
                          "lookup",
                          "service",
                          service,
                          "account",
                          account,
                      ]);
            let result = await lookup();
            const absent = platform === "darwin" ? 44 : 1;
            if (result.code === absent && create) {
                const secret = randomBytes(32).toString("base64");
                // Keychain interactive input keeps the key out of process arguments.
                const stored =
                    platform === "darwin"
                        ? await run(
                              "security",
                              ["-i"],
                              `add-generic-password -s ${service} -a ${account} -w ${secret}\n`,
                          )
                        : await run(
                              "secret-tool",
                              [
                                  "store",
                                  "--label=Radar sign-in encryption key",
                                  "service",
                                  service,
                                  "account",
                                  account,
                              ],
                              secret,
                          );
                if (stored.code !== 0) throw storageError();
                result = await lookup();
                if (result.stdout.trim() !== secret) throw storageError();
            }
            if (result.code !== 0) throw storageError();
            encoded = result.stdout.trim();
        } else throw storageError();
        const key = Buffer.from(encoded, "base64");
        if (key.length !== 32) throw storageError();
        return key;
    };
    const load = async (): Promise<string | null> => {
        let contents: string;
        try {
            contents = await readFile(cachePath, "utf8");
        } catch (error) {
            if (
                error instanceof Error &&
                "code" in error &&
                error.code === "ENOENT"
            )
                return null;
            throw storageError();
        }
        try {
            const envelope = envelopeSchema.parse(
                JSON.parse(contents) as unknown,
            );
            const key = await readKey(false);
            try {
                const decipher = createDecipheriv(
                    "aes-256-gcm",
                    key,
                    Buffer.from(envelope.iv, "base64"),
                );
                decipher.setAAD(Buffer.from(account));
                decipher.setAuthTag(Buffer.from(envelope.tag, "base64"));
                return Buffer.concat([
                    decipher.update(Buffer.from(envelope.ciphertext, "base64")),
                    decipher.final(),
                ]).toString("utf8");
            } finally {
                key.fill(0);
            }
        } catch {
            throw storageError();
        }
    };
    const save = async (value: string) => {
        const key = await readKey(true);
        try {
            const iv = randomBytes(12);
            const cipher = createCipheriv("aes-256-gcm", key, iv);
            cipher.setAAD(Buffer.from(account));
            const ciphertext = Buffer.concat([
                cipher.update(value, "utf8"),
                cipher.final(),
            ]);
            await writeJsonAtomically(cachePath, {
                version: 1,
                iv: iv.toString("base64"),
                tag: cipher.getAuthTag().toString("base64"),
                ciphertext: ciphertext.toString("base64"),
            });
            const verified = await load();
            if (
                verified === null ||
                !timingSafeEqual(
                    createHash("sha256").update(verified).digest(),
                    createHash("sha256").update(value).digest(),
                )
            )
                throw storageError();
        } finally {
            key.fill(0);
        }
    };
    const lockedTransaction = async <T,>(
        action: (store: { load: typeof load; save: typeof save }) => Promise<T>,
    ): Promise<T> => {
        await mkdir(directory, { recursive: true, mode: 0o700 });
        const lockPath = join(directory, "cache.lock");
        let lock;
        try {
            lock = await open(lockPath, "wx", 0o600);
        } catch {
            throw new Error(
                "Radar sign-in storage is busy or locked. Close other Radar sign-in operations before retrying. An interrupted operation may require removal of its cache.lock file while Radar is stopped.",
            );
        }
        try {
            return await action({ load, save });
        } finally {
            await lock.close();
            await unlink(lockPath);
        }
    };
    let tail: Promise<unknown> = Promise.resolve();
    const transaction: typeof lockedTransaction = (action) => {
        const job = tail.then(() => lockedTransaction(action));
        tail = job.catch(() => undefined);
        return job;
    };
    return { transaction };
};
