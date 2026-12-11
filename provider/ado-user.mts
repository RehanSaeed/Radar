import * as z from "zod/mini";

export type AdoCall = (
    toolName: string,
    args: Record<string, unknown>,
) => Promise<unknown>;

const creatorSchema = z.array(
    z.looseObject({
        createdBy: z.looseObject({
            uniqueName: z.string().check(z.minLength(1)),
            displayName: z.optional(z.string()),
        }),
    }),
);

export const missingAdoUser =
    "the Azure DevOps MCP does not expose the signed-in user, and no PR created by you was found to identify your account";

/**
 * The Azure DevOps MCP has no "current user" tool. A PR filtered with
 * createdByMe is authored by the signed-in user, so its creator identifies them.
 */
export const readAdoUser = async (
    call: AdoCall,
    organization: string,
    project: string,
) => {
    const pr = z
        .parse(
            creatorSchema,
            await call("repo_pull_request", {
                orgName: organization,
                project,
                action: "list",
                createdByMe: true,
                status: "All",
                top: 1,
            }),
        )
        .at(0);
    return pr
        ? {
              uniqueName: pr.createdBy.uniqueName,
              displayName: pr.createdBy.displayName || pr.createdBy.uniqueName,
          }
        : null;
};

/** Matches an MCP identity rendered as an object, "Name <unique>" or a bare unique name. */
export const sameAdoUser = (value: unknown, uniqueName: string) => {
    const expected = uniqueName.toLowerCase();
    if (typeof value === "string") {
        const match = /<([^>]+)>\s*$/.exec(value);
        return (match ? match[1] : value).trim().toLowerCase() === expected;
    }
    const parsed = z.safeParse(
        z.looseObject({ uniqueName: z.string() }),
        value,
    );
    return parsed.success && parsed.data.uniqueName.toLowerCase() === expected;
};

const identitySchema = z.looseObject({
    imageUrl: z.nullish(z.string()),
    uniqueName: z.nullish(z.string()),
    mailAddress: z.nullish(z.string()),
    _links: z.nullish(
        z.looseObject({
            avatar: z.nullish(z.looseObject({ href: z.nullish(z.string()) })),
        }),
    ),
});

const emailPattern = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;

const primes: number[] = [];
for (let candidate = 2; primes.length < 64; candidate++)
    if (primes.every((prime) => candidate % prime)) primes.push(candidate);
const roundConstants = primes.map((prime) =>
    Math.floor((Math.cbrt(prime) % 1) * 2 ** 32),
);

/**
 * Synchronous SHA-256 so this module stays browser-safe; model.mts shares it
 * with the UI bundle, where node:crypto is unavailable.
 */
export const sha256 = (text: string) => {
    const bytes = new TextEncoder().encode(text);
    const length = Math.ceil((bytes.length + 9) / 64) * 64;
    const data = new Uint8Array(length);
    data.set(bytes);
    data[bytes.length] = 0x80;
    new DataView(data.buffer).setUint32(length - 4, bytes.length * 8);
    const hash = Uint32Array.of(
        0x6a09e667,
        0xbb67ae85,
        0x3c6ef372,
        0xa54ff53a,
        0x510e527f,
        0x9b05688c,
        0x1f83d9ab,
        0x5be0cd19,
    );
    const words = new Uint32Array(64);
    const view = new DataView(data.buffer);
    const rotate = (value: number, bits: number) =>
        (value >>> bits) | (value << (32 - bits));
    for (let offset = 0; offset < length; offset += 64) {
        for (let index = 0; index < 64; index++)
            words[index] =
                index < 16
                    ? view.getUint32(offset + index * 4)
                    : (rotate(words[index - 2], 17) ^
                          rotate(words[index - 2], 19) ^
                          (words[index - 2] >>> 10)) +
                      words[index - 7] +
                      (rotate(words[index - 15], 7) ^
                          rotate(words[index - 15], 18) ^
                          (words[index - 15] >>> 3)) +
                      words[index - 16];
        let [a, b, c, d, e, f, g, h] = hash;
        for (let index = 0; index < 64; index++) {
            const first =
                (h +
                    (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25)) +
                    ((e & f) ^ (~e & g)) +
                    roundConstants[index] +
                    words[index]) >>>
                0;
            const second =
                ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22)) +
                    ((a & b) ^ (a & c) ^ (b & c))) >>>
                0;
            [h, g, f, e, d, c, b, a] = [
                g,
                f,
                e,
                (d + first) >>> 0,
                c,
                b,
                a,
                (first + second) >>> 0,
            ];
        }
        [a, b, c, d, e, f, g, h].forEach((value, index) => {
            hash[index] = (hash[index] + value) >>> 0;
        });
    }
    return [...hash]
        .map((value) => value.toString(16).padStart(8, "0"))
        .join("");
};

/** Gravatar only receives the SHA-256 hash of the address, never the address. */
export const gravatarUrl = (email: string, size = 80) =>
    `https://www.gravatar.com/avatar/${sha256(email.trim().toLowerCase())}?d=404&s=${String(size)}`;

/**
 * Returns avatar sources for an MCP identity in display order: an Azure DevOps
 * avatar link already in the payload, then Gravatar for a real email address.
 * The browser loads both best-effort and falls back to initials; Radar never
 * fetches them itself.
 */
export const adoAvatar = (
    identity: unknown,
): { avatarUrl: string | null; avatarFallbackUrl: string | null } => {
    const parsed = z.safeParse(
        identitySchema,
        typeof identity === "string"
            ? { uniqueName: /<([^>]+)>\s*$/.exec(identity)?.[1] ?? identity }
            : identity,
    );
    if (!parsed.success) return { avatarUrl: null, avatarFallbackUrl: null };
    const source = parsed.data._links?.avatar?.href || parsed.data.imageUrl;
    let avatarUrl: string | null = null;
    if (source)
        try {
            const url = new URL(source);
            if (
                url.protocol === "https:" &&
                (url.hostname === "dev.azure.com" ||
                    url.hostname.endsWith(".visualstudio.com"))
            )
                avatarUrl = url.href;
        } catch {
            avatarUrl = null;
        }
    const email = [parsed.data.mailAddress, parsed.data.uniqueName]
        .map((value) => value?.trim() ?? "")
        .find((value) => emailPattern.test(value));
    return { avatarUrl, avatarFallbackUrl: email ? gravatarUrl(email) : null };
};
