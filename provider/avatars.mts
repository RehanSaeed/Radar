import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import {
    commentAvatarThread,
    type CommentAvatarReference,
} from "./evidence.mjs";

const execute = promisify(execFile);
const tokenSchema = z.object({
    accessToken: z.string().min(1),
    expires_on: z.union([z.string(), z.number()]).optional(),
});
const cacheSchema = z.object({
    type: z.string(),
    content: z.string().max(699052),
    until: z.number(),
    error: z.unknown().optional(),
});
const processErrorSchema = z.object({
    killed: z.boolean().optional(),
    code: z.union([z.string(), z.number()]).optional(),
    signal: z.string().nullish(),
    stderr: z.string().optional(),
});
const threadPageSchema = z.object({ value: z.array(z.unknown()) });
type Token = z.infer<typeof tokenSchema>;
type CachedImage = z.infer<typeof cacheSchema>;
type FetchImage = (source: string, options?: RequestInit) => Promise<Response>;
class AvatarMetadataSizeError extends Error {}

function fetchAvatarImage(source: string, options: RequestInit = {}) {
    const timeout = AbortSignal.timeout(8000);
    return fetch(source, {
        ...options,
        signal: options.signal
            ? AbortSignal.any([options.signal, timeout])
            : timeout,
    });
}
export async function azureAccessToken(
    configDirectory?: string,
): Promise<Token> {
    let stdout: string;
    try {
        ({ stdout } = await execute(
            "az",
            [
                "account",
                "get-access-token",
                "--resource",
                "499b84ac-1321-427f-aa17-267ca6975798",
                "--output",
                "json",
                "--only-show-errors",
            ],
            {
                timeout: 60000,
                maxBuffer: 1048576,
                windowsHide: true,
                shell: process.platform === "win32",
                env: {
                    ...process.env,
                    ...(configDirectory
                        ? { AZURE_CONFIG_DIR: configDirectory }
                        : {}),
                },
            },
        ));
    } catch (error) {
        const parsed = processErrorSchema.safeParse(error);
        if (!parsed.success) throw error;
        const failure = parsed.data;
        const reason = failure.killed
            ? "Azure CLI timed out acquiring the avatar token."
            : failure.code === "ENOENT"
              ? "Azure CLI was not found in the extension's environment."
              : "Azure CLI token acquisition failed (exit " +
                String(failure.code || failure.signal || "unknown") +
                ").";
        const diagnostic =
            /AADSTS\d+|Decryption failed|Please run ['"]az login['"]|not recognized|cannot find|No module named [\w.]+/i.exec(
                failure.stderr || "",
            )?.[0];
        throw new Error(
            /Decryption failed/i.test(failure.stderr || "")
                ? "Avatar photos require Azure sign-in repair: Azure CLI could not decrypt its existing credentials. No failed photo is cached."
                : reason +
                      (diagnostic ? " " + diagnostic + "." : "") +
                      " Existing sign-in was not changed; no failed photo is cached.",
        );
    }
    let output: unknown;
    try {
        output = JSON.parse(stdout) as unknown;
    } catch {
        throw new Error("Azure CLI returned invalid token output.");
    }
    const token = tokenSchema.safeParse(output);
    if (!token.success)
        throw new Error(
            "Azure CLI did not provide a valid Azure DevOps image access token.",
        );
    return token.data;
}

export function createAzureAvatarFetch(
    getAccessToken: (directory?: string) => Promise<Token> = azureAccessToken,
    fetchImage: FetchImage = fetchAvatarImage,
    {
        configDirectory,
        cacheCredentials = true,
    }: { configDirectory?: string; cacheCredentials?: boolean } = {},
) {
    let credentials: { value: string; until: number } | undefined;
    let pending: Promise<Token> | undefined;
    return async (value: string, options: RequestInit = {}) => {
        const source = avatarUrl(value);
        if (new URL(source).hostname === "avatars.githubusercontent.com")
            return fetchImage(source, options);
        if (!credentials || credentials.until <= Date.now()) {
            if (!pending) pending = getAccessToken(configDirectory);
            try {
                const token = await pending;
                credentials = {
                    value: token.accessToken,
                    until: cacheCredentials
                        ? Math.min(
                              Date.now() + 300000,
                              token.expires_on
                                  ? Number(token.expires_on) * 1000 - 60000
                                  : Date.now() + 60000,
                          )
                        : 0,
                };
            } finally {
                pending = undefined;
            }
        }
        return fetchImage(source, {
            ...options,
            redirect: "manual",
            headers: {
                ...Object.fromEntries(new Headers(options.headers)),
                Authorization: "Bearer " + credentials.value,
            },
        });
    };
}

const imageTypes = new Map<string, (bytes: Buffer) => boolean>([
    [
        "image/png",
        (bytes) =>
            bytes
                .subarray(0, 8)
                .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
    ],
    [
        "image/jpeg",
        (bytes) => bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
    ],
    [
        "image/gif",
        (bytes) => /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString()),
    ],
    [
        "image/webp",
        (bytes) =>
            bytes.subarray(0, 4).toString() === "RIFF" &&
            bytes.subarray(8, 12).toString() === "WEBP",
    ],
    [
        "image/svg+xml",
        (bytes) => {
            const svg = bytes
                .toString("utf8")
                .replace(/^\uFEFF/, "")
                .trimStart();
            return (
                /^(?:<\?xml[^?]*\?>\s*)?<svg(?:\s|\/?>)/i.test(svg) &&
                !/<!DOCTYPE|<!ENTITY/i.test(svg)
            );
        },
    ],
]);

export function avatarUrl(value: string) {
    const url = new URL(value);
    if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        (!["dev.azure.com", "avatars.githubusercontent.com"].includes(
            url.hostname,
        ) &&
            !url.hostname.endsWith(".visualstudio.com"))
    ) {
        throw new Error("Unsupported avatar source.");
    }
    url.hash = "";
    return url.href;
}

async function readResponseBytes(
    body: ReadableStream<Uint8Array>,
    maximum: number,
    failure: Error,
) {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    try {
        for (;;) {
            const chunk = await reader.read();
            if (chunk.done) break;
            size += chunk.value.length;
            if (size > maximum) {
                await reader.cancel();
                throw failure;
            }
            chunks.push(chunk.value);
        }
    } finally {
        reader.releaseLock();
    }
    return Buffer.concat(chunks);
}

async function readAvatarMetadata(source: string, fetchImage: FetchImage) {
    const response = await fetchImage(avatarUrl(source), {
        redirect: "manual",
        headers: { Accept: "application/json" },
    });
    const type = response.headers.get("content-type")?.split(";")[0].trim();
    if (!response.ok || type !== "application/json") {
        await response.body?.cancel();
        throw new Error(
            `Comment photo metadata returned HTTP ${String(response.status)} (${type || "missing content type"}). An authenticated Azure DevOps connection is required.`,
        );
    }
    if (!response.body)
        throw new Error("Comment photo metadata has no response body.");
    const bytes = await readResponseBytes(
        response.body,
        2097152,
        new AvatarMetadataSizeError("Comment photo metadata exceeds 2 MiB."),
    );
    return JSON.parse(bytes.toString("utf8")) as unknown;
}

export async function readAvatarThreads(
    source: string,
    fetchImage: FetchImage,
    references: CommentAvatarReference[] = [],
) {
    try {
        return threadPageSchema.parse(
            await readAvatarMetadata(source, fetchImage),
        ).value;
    } catch (error) {
        if (!(error instanceof AvatarMetadataSizeError) || !references.length)
            throw error;
    }
    const threads = [];
    for (const reference of references) {
        if (
            ![reference.threadId, reference.commentId].every((id) =>
                /^\d+$/.test(id),
            )
        )
            throw new Error(
                "Comment photo metadata requires numeric thread/comment identifiers.",
            );
        const url = new URL(source);
        url.pathname += `/${encodeURIComponent(reference.threadId)}/comments/${encodeURIComponent(reference.commentId)}`;
        threads.push(
            commentAvatarThread(
                reference,
                await readAvatarMetadata(url.href, fetchImage),
            ),
        );
    }
    return threads;
}

export function createAvatarCache(
    directory: string,
    fetchImage: FetchImage = fetchAvatarImage,
    now = Date.now,
) {
    const pending = new Map<string, Promise<CachedImage>>();
    const cachePath = (source: string) =>
        join(
            directory,
            createHash("sha256").update(source).digest("hex") + ".json",
        );
    const valid = (cached: CachedImage) =>
        !cached.error &&
        imageTypes.get(cached.type)?.(Buffer.from(cached.content, "base64")) ===
            true;
    async function remove(source: string) {
        try {
            await unlink(cachePath(source));
        } catch (error) {
            if (!isMissing(error)) throw error;
        }
    }
    async function peek(source: string) {
        const path = cachePath(source);
        try {
            const cached = cacheSchema.safeParse(
                JSON.parse(await readFile(path, "utf8")) as unknown,
            );
            if (
                cached.success &&
                valid(cached.data) &&
                cached.data.until > now()
            )
                return cached.data;
            await remove(source);
        } catch (error) {
            if (error instanceof SyntaxError) await remove(source);
            else if (!isMissing(error)) throw error;
        }
        return null;
    }
    async function read(source: string): Promise<CachedImage> {
        const existing = await peek(source);
        if (existing) return existing;
        const path = cachePath(source);
        await mkdir(directory, { recursive: true });
        const response = await fetchImage(source, {
            redirect: "manual",
            headers: {
                Accept: "image/png,image/jpeg,image/webp,image/gif,image/svg+xml",
            },
        });
        const type = response.headers
            .get("content-type")
            ?.split(";")[0]
            .trim()
            .toLowerCase();
        if (
            [301, 302, 303, 307, 308, 401, 403].includes(response.status) ||
            type === "text/html"
        ) {
            await response.body?.cancel();
            throw new Error(
                "Avatar source requires a signed-in image connection. This failure has not been cached.",
            );
        }
        if (!response.ok)
            throw new Error(
                `Avatar source returned HTTP ${String(response.status)}.`,
            );
        const validate = type ? imageTypes.get(type) : undefined;
        if (!type || !validate) {
            await response.body?.cancel();
            throw new Error(
                "Avatar source did not return a supported image (" +
                    (type || "missing content type") +
                    ").",
            );
        }
        if (!response.body)
            throw new Error("Avatar response has no image body.");
        const bytes = await readResponseBytes(
            response.body,
            524288,
            new Error("Avatar image exceeds 512 KiB."),
        );
        if (!validate(bytes))
            throw new Error("Avatar response is not a valid image.");
        const cached = {
            type,
            content: bytes.toString("base64"),
            until: now() + 86400000,
        };
        const temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
        await writeFile(temporary, JSON.stringify(cached), "utf8");
        await rename(temporary, path);
        return cached;
    }
    const get = async (value: string) => {
        const source = avatarUrl(value);
        const existing = pending.get(source);
        if (existing) return existing;
        const job = read(source);
        pending.set(source, job);
        try {
            return await job;
        } finally {
            pending.delete(source);
        }
    };
    get.invalidate = async (value: string) => {
        const source = avatarUrl(value);
        const job = pending.get(source);
        if (job) {
            try {
                await job;
            } catch {
                /* The original request reports its failure. */
            }
        }
        await remove(source);
    };
    get.peek = (value: string) => peek(avatarUrl(value));
    return get;
}

function isMissing(error: unknown): boolean {
    return error instanceof Error && "code" in error && error.code === "ENOENT";
}
