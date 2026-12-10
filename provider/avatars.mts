import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const cacheSchema = z.object({
    type: z.string(),
    content: z.string().max(699052),
    until: z.number(),
    error: z.unknown().optional(),
});
type CachedImage = z.infer<typeof cacheSchema>;
type FetchImage = (source: string, options?: RequestInit) => Promise<Response>;
function fetchAvatarImage(source: string, options: RequestInit = {}) {
    const timeout = AbortSignal.timeout(8000);
    return fetch(source, {
        ...options,
        signal: options.signal
            ? AbortSignal.any([options.signal, timeout])
            : timeout,
    });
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
        url.hostname !== "avatars.githubusercontent.com"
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
                "Avatar source redirected or denied access. This failure has not been cached.",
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
