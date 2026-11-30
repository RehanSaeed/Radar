import { createHash, randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);
function fetchAvatarImage(source, options = {}) {
    const timeout = AbortSignal.timeout(8000);
    return fetch(source, { ...options, signal: options.signal ? AbortSignal.any([options.signal, timeout]) : timeout });
}
async function azureAccessToken(configDirectory) {
    let stdout;
    try {
        ({ stdout } = await execute("az", ["account", "get-access-token", "--resource", "499b84ac-1321-427f-aa17-267ca6975798", "--output", "json", "--only-show-errors"], {
            timeout: 60000, maxBuffer: 1048576, windowsHide: true, shell: process.platform === "win32",
            env: { ...process.env, ...(configDirectory ? { AZURE_CONFIG_DIR: configDirectory } : {}) },
        }));
    } catch (error) {
        const reason = error.killed ? "Azure CLI timed out acquiring the avatar token." :
            error.code === "ENOENT" ? "Azure CLI was not found in the extension's environment." :
            "Azure CLI token acquisition failed (exit " + String(error.code || error.signal || "unknown") + ").";
        const diagnostic = /AADSTS\d+|Decryption failed|Please run ['"]az login['"]|not recognized|cannot find|No module named [\w.]+/i.exec(error.stderr || "")?.[0];
        throw new Error(/Decryption failed/i.test(error.stderr || "")
            ? "Avatar photos require Azure sign-in repair: Azure CLI could not decrypt its existing credentials. No failed photo is cached."
            : reason + (diagnostic ? " " + diagnostic + "." : "") + " Existing sign-in was not changed; no failed photo is cached.");
    }
    const token = JSON.parse(stdout);
    if (!token.accessToken) throw new Error("Azure CLI did not provide an Azure DevOps image access token.");
    return token;
}

export function createAzureAvatarFetch(getAccessToken = azureAccessToken, fetchImage = fetchAvatarImage, { configDirectory } = {}) {
    let credentials, pending;
    return async (value, options = {}) => {
        const source = avatarUrl(value);
        if (new URL(source).hostname === "avatars.githubusercontent.com") return fetchImage(source, options);
        if (!credentials || credentials.until <= Date.now()) {
            if (!pending) pending = getAccessToken(configDirectory);
            try {
                const token = await pending;
                credentials = { value: token.accessToken, until: Math.min(Date.now() + 300000, token.expires_on ? Number(token.expires_on) * 1000 - 60000 : Date.now() + 60000) };
            } finally { pending = undefined; }
        }
        return fetchImage(source, { ...options, redirect: "manual", headers: { ...options.headers, Authorization: "Bearer " + credentials.value } });
    };
}

const imageTypes = new Map([
    ["image/png", bytes => bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))],
    ["image/jpeg", bytes => bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255],
    ["image/gif", bytes => /^GIF8[79]a$/.test(bytes.subarray(0, 6).toString())],
    ["image/webp", bytes => bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP"],
    ["image/svg+xml", bytes => {
        const svg = bytes.toString("utf8").replace(/^\uFEFF/, "").trimStart();
        return /^(?:<\?xml[^?]*\?>\s*)?<svg(?:\s|\/?>)/i.test(svg) && !/<!DOCTYPE|<!ENTITY/i.test(svg);
    }],
]);

export function avatarUrl(value) {
    const url = new URL(value);
    if (url.protocol !== "https:" || url.username || url.password || url.port
        || !["dev.azure.com", "avatars.githubusercontent.com"].includes(url.hostname) && !url.hostname.endsWith(".visualstudio.com")) {
        throw new Error("Unsupported avatar source.");
    }
    url.hash = "";
    return url.href;
}

export function createAvatarCache(directory, fetchImage = fetchAvatarImage, now = Date.now) {
    const pending = new Map();
    const cachePath = source => join(directory, createHash("sha256").update(source).digest("hex") + ".json");
    const valid = cached => cached && !cached.error && Number.isFinite(cached.until) && imageTypes.has(cached.type) && typeof cached.content === "string" &&
        cached.content.length <= 699052 && imageTypes.get(cached.type)(Buffer.from(cached.content, "base64"));
    async function remove(source) {
        try { await unlink(cachePath(source)); }
        catch (error) { if (error.code !== "ENOENT") throw error; }
    }
    async function peek(source) {
        const path = cachePath(source);
        try {
            const cached = JSON.parse(await readFile(path, "utf8"));
            if (valid(cached) && cached.until > now()) return cached;
            await remove(source);
        } catch (error) {
            if (error instanceof SyntaxError) await remove(source);
            else if (error.code !== "ENOENT") throw error;
        }
        return null;
    }
    async function read(source) {
        const existing = await peek(source);
        if (existing) return existing;
        const path = cachePath(source);
        await mkdir(directory, { recursive: true });
        const response = await fetchImage(source, { redirect: "manual", headers: { Accept: "image/png,image/jpeg,image/webp,image/gif" } });
        const type = response.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
        let cached;
        if ([301, 302, 303, 307, 308, 401, 403].includes(response.status) || type === "text/html") {
            await response.body?.cancel();
            throw new Error("Avatar source requires a signed-in image connection. This failure has not been cached.");
        } else {
            if (!response.ok) throw new Error(`Avatar source returned HTTP ${response.status}.`);
            if (!imageTypes.has(type)) {
                await response.body?.cancel();
                throw new Error("Avatar source did not return a supported image (" + (type || "missing content type") + ").");
            }
            const chunks = [];
            let size = 0;
            for await (const chunk of response.body) {
                size += chunk.length;
                if (size > 524288) throw new Error("Avatar image exceeds 512 KiB.");
                chunks.push(chunk);
            }
            const bytes = Buffer.concat(chunks);
            if (!imageTypes.get(type)(bytes)) throw new Error("Avatar response is not a valid image.");
            cached = { type, content: bytes.toString("base64"), until: now() + 86400000 };
        }
        const temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
        await writeFile(temporary, JSON.stringify(cached), "utf8");
        await rename(temporary, path);
        return cached;
    }
    const get = async value => {
        const source = avatarUrl(value);
        if (pending.has(source)) return pending.get(source);
        const job = read(source);
        pending.set(source, job);
        try { return await job; }
        finally { pending.delete(source); }
    };
    get.invalidate = async value => {
        const source = avatarUrl(value);
        const job = pending.get(source);
        if (job) { try { await job; } catch { /* The original request reports its failure. */ } }
        await remove(source);
    };
    get.peek = value => peek(avatarUrl(value));
    return get;
}
