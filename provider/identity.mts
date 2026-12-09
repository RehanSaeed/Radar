import { spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { createServer, type Server } from "node:http";
import { PublicClientApplication } from "@azure/msal-node";
import { z } from "zod";
import { approvedIdentityRegistration } from "./identity-registration.mjs";
import { createIdentityStorage } from "./identity-storage.mjs";

const resource = "499b84ac-1321-427f-aa17-267ca6975798";
const scopes = [`${resource}/.default`];
const accountSchema = z.object({
    homeAccountId: z.string().min(1),
    localAccountId: z.string().min(1),
    tenantId: z.uuid(),
    name: z.string().optional(),
    username: z.string().optional(),
});
const profileAvatar = (account: z.infer<typeof accountSchema>) =>
    // The account parameter keeps cached portraits separate per signed-in account.
    "https://app.vssps.visualstudio.com/_apis/profile/profiles/me/avatar?size=medium&format=png&api-version=7.1-preview.1&account=" +
    encodeURIComponent(account.localAccountId);
const savedSchema = z.object({
    clientId: z.uuid(),
    account: accountSchema.nullable(),
    cache: z.string(),
});
const claimsSchema = z.object({
    aud: z.literal(resource),
    oid: z.string().min(1),
    tid: z.uuid(),
    exp: z.number(),
    scp: z.string(),
});
type Registration = { clientId: string } | null;
type Saved = z.infer<typeof savedSchema>;
type Client = Pick<
    PublicClientApplication,
    | "getTokenCache"
    | "getAuthCodeUrl"
    | "acquireTokenByCode"
    | "acquireTokenSilent"
>;
const createClient = (clientId: string): Client =>
    new PublicClientApplication({
        auth: {
            clientId,
            authority: "https://login.microsoftonline.com/organizations",
        },
        system: {
            loggerOptions: { piiLoggingEnabled: false },
        },
    });
const sameAccount = (
    left: z.infer<typeof accountSchema>,
    right: z.infer<typeof accountSchema>,
) =>
    left.homeAccountId === right.homeAccountId &&
    left.localAccountId === right.localAccountId &&
    left.tenantId === right.tenantId;
const authFailure = (error: unknown) => {
    const parsed = z
        .object({ errorCode: z.string().regex(/^[a-z_]{1,80}$/) })
        .safeParse(error);
    return new Error(
        `Microsoft sign-in could not be completed${parsed.success ? ` (${parsed.data.errorCode})` : ""}. Sign in again or ask your administrator to review consent and access policy. No other identity or authentication method was substituted.`,
    );
};

const opener = (): [string, string[]] => {
    if (process.platform === "win32")
        return ["rundll32.exe", ["url.dll,FileProtocolHandler"]];
    if (process.platform === "darwin") return ["open", []];
    return ["xdg-open", []];
};
// Canvas webviews cannot reliably open windows, so hand the validated URL to the
// default system browser. Arguments are passed directly without a shell.
export const openSystemBrowser = (url: string) =>
    new Promise<void>((resolve, reject) => {
        const [command, args] = opener();
        const child = spawn(command, [...args, url], {
            stdio: "ignore",
            windowsHide: true,
        });
        const timer = setTimeout(() => {
            child.unref();
            resolve();
        }, 5000);
        child.once("error", (error) => {
            clearTimeout(timer);
            reject(error);
        });
        child.once("exit", (code) => {
            clearTimeout(timer);
            if (code === 0) resolve();
            else reject(new Error(`${command} exited with ${String(code)}.`));
        });
    });

export const createAzureIdentity = (
    directory: string,
    registration: Registration = approvedIdentityRegistration,
    storage = createIdentityStorage(directory),
    clientFactory = createClient,
    {
        launch = openSystemBrowser,
        onChange = () => undefined,
    }: {
        launch?: (url: string) => Promise<void>;
        onChange?: () => void;
    } = {},
) => {
    let pending:
        | {
              server: Server;
              timer: ReturnType<typeof setTimeout>;
              state: string;
          }
        | undefined;
    let starting = false;
    let committing = false;
    let generation = 0;
    let lastError: string | undefined;
    const requireRegistration = () => {
        if (!registration)
            throw new Error(
                "Microsoft sign-in is unavailable in this build. Radar's shared multi-tenant app registration is not configured.",
            );
        return z.uuid().parse(registration.clientId);
    };
    const read = async (
        load: () => Promise<string | null>,
        clientId: string,
    ): Promise<Saved> => {
        const value = await load();
        if (value === null) return { clientId, account: null, cache: "" };
        const saved = savedSchema.parse(JSON.parse(value) as unknown);
        if (saved.clientId !== clientId)
            throw new Error(
                "Radar's app registration changed. Its existing sign-in cache cannot be reused.",
            );
        return saved;
    };
    const dispose = () => {
        const attempt = pending;
        pending = undefined;
        if (attempt) {
            clearTimeout(attempt.timer);
            attempt.server.close();
            attempt.server.closeIdleConnections();
        }
    };
    const cancel = () => {
        if (committing)
            throw new Error(
                "Microsoft sign-in is finishing secure storage. Wait for it to finish before cancelling or signing out.",
            );
        generation++;
        dispose();
    };
    const status = async () => {
        if (!registration)
            return {
                state: "disabled" as const,
                message:
                    "Microsoft sign-in is unavailable in this build. Existing Azure CLI authentication remains in use. Azure DevOps MCP is a separate connection.",
            };
        if (pending || starting)
            return {
                state: "pending" as const,
                message: "Finish Microsoft sign-in in your browser.",
            };
        const clientId = requireRegistration();
        return storage.transaction(async ({ load }) => {
            const saved = await read(load, clientId);
            return {
                state: saved.account
                    ? ("signedIn" as const)
                    : ("signedOut" as const),
                message:
                    lastError ??
                    (saved.account
                        ? "Microsoft account selected. Resource access is verified when requested; MCP uses its own connection."
                        : "Sign in with a Microsoft work or school account. Until you sign in, existing Azure CLI authentication remains in use. Your organization may require administrator consent."),
                account: saved.account
                    ? {
                          name:
                              saved.account.name ||
                              saved.account.username ||
                              "Microsoft account",
                          username: saved.account.username ?? null,
                          avatarUrl: profileAvatar(saved.account),
                      }
                    : null,
            };
        });
    };
    const begin = async () => {
        const clientId = requireRegistration();
        if (pending || starting)
            throw new Error("A Microsoft sign-in is already in progress.");
        starting = true;
        const attemptGeneration = ++generation;
        let server: Server | undefined;
        try {
            await storage.transaction(async ({ load, save }) => {
                const saved = await read(load, clientId);
                if (saved.account)
                    throw new Error(
                        "Sign out before selecting another Microsoft account.",
                    );
                // Verify encrypted persistence before opening any authorization UI.
                await save(JSON.stringify(saved));
            });
            const client = clientFactory(clientId);
            const verifier = randomBytes(32).toString("base64url");
            const state = randomBytes(32).toString("base64url");
            const nonce = randomBytes(32).toString("base64url");
            const path = "/radar/oauth";
            let redirectUri = "";
            let exchanged = false;
            server = createServer((request, response) => {
                response.setHeader("Cache-Control", "no-store");
                response.setHeader("Referrer-Policy", "no-referrer");
                response.setHeader(
                    "Content-Security-Policy",
                    "default-src 'none'; frame-ancestors 'none'",
                );
                response.setHeader("Content-Type", "text/plain; charset=utf-8");
                if (!URL.canParse(request.url ?? "/", redirectUri)) {
                    response.writeHead(400);
                    response.end("Invalid sign-in callback URL.");
                    return;
                }
                const url = new URL(request.url ?? "/", redirectUri);
                const suppliedState = url.searchParams.get("state") ?? "";
                const matchesState =
                    Buffer.byteLength(suppliedState) ===
                        Buffer.byteLength(state) &&
                    timingSafeEqual(
                        Buffer.from(suppliedState),
                        Buffer.from(state),
                    );
                if (
                    request.method !== "GET" ||
                    request.headers.host !== new URL(redirectUri).host ||
                    url.pathname !== path ||
                    !matchesState ||
                    pending?.state !== state ||
                    exchanged
                ) {
                    response.writeHead(400);
                    response.end("Invalid or expired sign-in response.");
                    return;
                }
                exchanged = true;
                const complete = async () => {
                    if (
                        url.searchParams.has("error") ||
                        !url.searchParams.get("code")
                    )
                        throw new Error(
                            "Microsoft sign-in was cancelled or denied.",
                        );
                    await storage.transaction(async ({ load, save }) => {
                        const saved = await read(load, clientId);
                        if (saved.account)
                            throw new Error("The selected account changed.");
                        const result = await client.acquireTokenByCode({
                            code: url.searchParams.get("code") ?? "",
                            codeVerifier: verifier,
                            redirectUri,
                            scopes,
                        });
                        const idClaims = z
                            .object({ nonce: z.string() })
                            .safeParse(result.idTokenClaims);
                        if (!idClaims.success || idClaims.data.nonce !== nonce)
                            throw new Error(
                                "Microsoft sign-in returned an invalid nonce.",
                            );
                        const account = accountSchema.parse(result.account);
                        validateToken(result.accessToken, account);
                        if (pending?.state !== state)
                            throw new Error(
                                "Microsoft sign-in was cancelled or expired.",
                            );
                        committing = true;
                        try {
                            await save(
                                JSON.stringify({
                                    clientId,
                                    account,
                                    cache: client.getTokenCache().serialize(),
                                }),
                            );
                        } finally {
                            committing = false;
                        }
                    });
                    lastError = undefined;
                    onChange();
                };
                void complete()
                    .then(() =>
                        response.end(
                            "Radar sign-in completed. You can close this tab and return to Radar.",
                        ),
                    )
                    .catch((error: unknown) => {
                        if (pending?.state === state)
                            lastError = authFailure(error).message;
                        response.writeHead(400);
                        response.end(
                            "Radar sign-in did not complete. Return to Radar for details.",
                        );
                    })
                    .finally(() => {
                        if (pending?.state === state) dispose();
                    });
            });
            const listener = server;
            listener.headersTimeout = 10000;
            listener.requestTimeout = 15000;
            await new Promise<void>((resolve, reject) => {
                listener.once("error", reject);
                listener.listen(0, "127.0.0.1", resolve);
            });
            const address = listener.address();
            if (!address || typeof address === "string")
                throw new Error("The local sign-in callback is unavailable.");
            redirectUri = `http://localhost:${String(address.port)}${path}`;
            const authorizationUrl = await client.getAuthCodeUrl({
                scopes,
                redirectUri,
                codeChallenge: createHash("sha256")
                    .update(verifier)
                    .digest("base64url"),
                codeChallengeMethod: "S256",
                state,
                nonce,
                prompt: "select_account",
            });
            const parsed = new URL(authorizationUrl);
            if (
                parsed.protocol !== "https:" ||
                parsed.hostname !== "login.microsoftonline.com"
            )
                throw new Error(
                    "Microsoft returned an unexpected authorization destination.",
                );
            if (generation !== attemptGeneration)
                throw new Error("Microsoft sign-in was cancelled.");
            lastError = undefined;
            const timer = setTimeout(() => {
                if (committing) return;
                lastError = "Microsoft sign-in expired. Start a new sign-in.";
                cancel();
            }, 300000);
            timer.unref();
            pending = { server: listener, timer, state };
            try {
                await launch(parsed.href);
                return { authorizationUrl, opened: true as const };
            } catch {
                return {
                    authorizationUrl,
                    opened: false as const,
                    openError:
                        "Radar could not open your default browser. Use Continue to Microsoft to finish signing in.",
                };
            }
        } catch (error) {
            server?.close();
            throw error;
        } finally {
            starting = false;
        }
    };
    // A signed-in account never falls back; signedOut is used only without a saved account.
    const acquire = async <T = never,>(signedOut?: () => Promise<T>) => {
        const clientId = requireRegistration();
        if (pending || starting) {
            if (signedOut) return signedOut();
            throw new Error("Finish or cancel Microsoft sign-in first.");
        }
        const token = await storage.transaction(async ({ load, save }) => {
            const saved = await read(load, clientId);
            if (!saved.account) {
                if (signedOut) return null;
                throw new Error(
                    "Microsoft sign-in is required. Use Sign in to Microsoft in Radar.",
                );
            }
            const client = clientFactory(clientId);
            client.getTokenCache().deserialize(saved.cache);
            const pinned = saved.account;
            const account = (
                await client.getTokenCache().getAllAccounts()
            ).find((item) => sameAccount(item, pinned));
            if (!account)
                throw new Error(
                    "The pinned Microsoft account is unavailable. Sign out and sign in again.",
                );
            try {
                const result = await client.acquireTokenSilent({
                    account,
                    authority: `https://login.microsoftonline.com/${saved.account.tenantId}`,
                    scopes,
                });
                if (
                    !result.account ||
                    !sameAccount(result.account, saved.account)
                )
                    throw new Error("The Microsoft account changed.");
                const claims = validateToken(result.accessToken, saved.account);
                await save(
                    JSON.stringify({
                        ...saved,
                        cache: client.getTokenCache().serialize(),
                    }),
                );
                return {
                    accessToken: result.accessToken,
                    expires_on: claims.exp,
                };
            } catch (error) {
                throw authFailure(error);
            }
        });
        if (token) return token;
        if (!signedOut)
            throw new Error(
                "Microsoft sign-in is required. Use Sign in to Microsoft in Radar.",
            );
        return signedOut();
    };
    const signOut = async () => {
        const clientId = requireRegistration();
        cancel();
        await storage.transaction(async ({ load, save }) => {
            await read(load, clientId);
            await save(JSON.stringify({ clientId, account: null, cache: "" }));
        });
        lastError = undefined;
        onChange();
        return status();
    };
    return { status, begin, cancel, acquire, signOut };
};

const validateToken = (
    token: string,
    account: z.infer<typeof accountSchema>,
) => {
    const parts = token.split(".");
    if (parts.length !== 3)
        throw new Error("Unexpected Microsoft access token.");
    const claims = claimsSchema.parse(
        JSON.parse(
            Buffer.from(parts[1], "base64url").toString("utf8"),
        ) as unknown,
    );
    if (
        claims.oid !== account.localAccountId ||
        claims.tid !== account.tenantId ||
        claims.exp * 1000 <= Date.now() + 60000 ||
        !claims.scp.split(" ").includes("user_impersonation") ||
        claims.tid === "9188040d-6c67-4c5b-b112-36a304b66dad"
    )
        throw new Error(
            "Microsoft returned a different, expired or unsupported identity.",
        );
    return claims;
};
