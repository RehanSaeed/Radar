import { get } from "node:http";
import {
    PublicClientApplication,
    type AuthenticationResult,
} from "@azure/msal-node";
import { expect, test, vi } from "vitest";
import { createAzureIdentity } from "./identity.mjs";

const clientId = "11111111-1111-4111-8111-111111111111";
const tenantId = "22222222-2222-4222-8222-222222222222";
const account = {
    homeAccountId: "synthetic-home",
    localAccountId: "synthetic-object",
    tenantId,
    environment: "login.windows.net",
    username: "synthetic-user",
};
const result = (
    overrides: Record<string, unknown> = {},
): AuthenticationResult => ({
    authority: `https://login.microsoftonline.com/${tenantId}`,
    uniqueId: account.localAccountId,
    tenantId,
    scopes: ["user_impersonation"],
    account,
    idToken: "synthetic-id-token",
    idTokenClaims: {},
    fromCache: false,
    expiresOn: new Date(Date.now() + 3600000),
    tokenType: "Bearer",
    correlationId: "synthetic-correlation",
    accessToken: [
        "synthetic-header",
        Buffer.from(
            JSON.stringify({
                aud: "499b84ac-1321-427f-aa17-267ca6975798",
                oid: account.localAccountId,
                tid: tenantId,
                scp: "user_impersonation",
                exp: Math.floor(Date.now() / 1000) + 3600,
                ...overrides,
            }),
        ).toString("base64url"),
        "synthetic-signature",
    ].join("."),
});
const setup = (
    registration: { clientId: string } | null = { clientId },
    launchResult: () => Promise<void> = () => Promise.resolve(),
) => {
    let saved: string | null = null;
    const save = vi.fn((value: string) => {
        saved = value;
        return Promise.resolve();
    });
    const storageCalls = vi.fn();
    const storage = {
        transaction: async <T,>(
            action: (store: {
                load: () => Promise<string | null>;
                save: typeof save;
            }) => Promise<T>,
        ) => {
            storageCalls();
            return action({
                load: () => Promise.resolve(saved),
                save,
            });
        },
    };
    const client = new PublicClientApplication({
        auth: {
            clientId,
            authority: "https://login.microsoftonline.com/organizations",
        },
    });
    const authorize = vi
        .spyOn(client, "getAuthCodeUrl")
        .mockImplementation((args) => {
            const url = new URL(
                "https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize",
            );
            url.searchParams.set("redirect_uri", args.redirectUri);
            url.searchParams.set("state", args.state ?? "");
            return Promise.resolve(url.href);
        });
    const exchange = vi
        .spyOn(client, "acquireTokenByCode")
        .mockImplementation(() =>
            Promise.resolve({
                ...result(),
                idTokenClaims: { nonce: authorize.mock.calls[0]?.[0].nonce },
            }),
        );
    const silent = vi
        .spyOn(client, "acquireTokenSilent")
        .mockResolvedValue(result());
    vi.spyOn(client.getTokenCache(), "serialize").mockReturnValue(
        "synthetic-encrypted-cache-input",
    );
    const deserialize = vi
        .spyOn(client.getTokenCache(), "deserialize")
        .mockImplementation(() => undefined);
    vi.spyOn(client.getTokenCache(), "getAllAccounts").mockResolvedValue([
        account,
    ]);
    const factory = vi.fn(() => client);
    const launch = vi.fn<(url: string) => Promise<void>>(() => launchResult());
    const onChange = vi.fn();
    return {
        identity: createAzureIdentity(
            "unused-synthetic-directory",
            registration,
            storage,
            factory,
            { launch, onChange },
        ),
        launch,
        onChange,
        storageCalls,
        save,
        factory,
        authorize,
        exchange,
        silent,
        deserialize,
    };
};
const callback = (
    authorizationUrl: string,
    changes: Record<string, string> = {},
) => {
    const authorization = new URL(authorizationUrl);
    const redirect = new URL(
        authorization.searchParams.get("redirect_uri") ?? "",
    );
    redirect.searchParams.set(
        "state",
        authorization.searchParams.get("state") ?? "",
    );
    redirect.searchParams.set("code", "synthetic-code");
    for (const [key, value] of Object.entries(changes))
        redirect.searchParams.set(key, value);
    return new Promise<{ status: number | undefined; text: string }>(
        (resolve, reject) => {
            const request = get(
                {
                    hostname: "127.0.0.1",
                    port: redirect.port,
                    path: redirect.pathname + redirect.search,
                    headers: { host: redirect.host },
                },
                (response) => {
                    let text = "";
                    response.setEncoding("utf8");
                    response.on("data", (chunk: string) => {
                        text += chunk;
                    });
                    response.on("end", () => {
                        resolve({ status: response.statusCode, text });
                    });
                },
            );
            request.once("error", reject);
        },
    );
};

test("disabled activation never reads credentials, opens a listener or calls MSAL", async () => {
    const { identity, storageCalls, factory } = setup(null);
    expect(await identity.status()).toMatchObject({ state: "disabled" });
    await expect(identity.begin()).rejects.toThrow(/unavailable in this build/);
    await expect(identity.acquire()).rejects.toThrow(/not configured/);
    expect(storageCalls).not.toHaveBeenCalled();
    expect(factory).not.toHaveBeenCalled();
});

test("uses explicit account selection, PKCE, a single-use validated loopback response and pinned silent renewal", async () => {
    const {
        identity,
        authorize,
        exchange,
        silent,
        save,
        deserialize,
        launch,
        onChange,
    } = setup();
    try {
        const begun = await identity.begin();
        const { authorizationUrl } = begun;
        expect(begun).toMatchObject({ opened: true });
        expect(launch).toHaveBeenCalledExactlyOnceWith(authorizationUrl);
        const request = authorize.mock.calls[0][0];
        expect(request.prompt).toBe("select_account");
        expect(request.codeChallengeMethod).toBe("S256");
        expect(request.codeChallenge).toMatch(/^[A-Za-z\d_-]{43}$/);
        expect(request.state).toMatch(/^[A-Za-z\d_-]{43}$/);
        expect(request.nonce).toMatch(/^[A-Za-z\d_-]{43}$/);
        expect(request.nonce).not.toBe(request.state);
        expect(request.redirectUri).toMatch(
            /^http:\/\/localhost:\d+\/radar\/oauth$/,
        );
        expect(await identity.status()).toMatchObject({ state: "pending" });
        const fallback = vi.fn(() => Promise.resolve("synthetic-cli-token"));
        expect(await identity.acquire(fallback)).toBe("synthetic-cli-token");
        await expect(identity.begin()).rejects.toThrow(/already in progress/);
        expect(
            (await callback(authorizationUrl, { state: "wrong-state" })).status,
        ).toBe(400);
        expect(
            (await callback(authorizationUrl, { state: "\u00e9".repeat(43) }))
                .status,
        ).toBe(400);
        expect(exchange).not.toHaveBeenCalled();
        expect(onChange).not.toHaveBeenCalled();
        expect((await callback(authorizationUrl)).status).toBe(200);
        expect(exchange).toHaveBeenCalledOnce();
        expect(onChange).toHaveBeenCalledOnce();
        expect(exchange.mock.calls[0]?.[0].codeVerifier).toMatch(
            /^[A-Za-z\d_-]{43}$/,
        );
        expect(await identity.status()).toMatchObject({ state: "signedIn" });
        const renewed = result();
        silent.mockResolvedValue(renewed);
        const access = await identity.acquire(fallback);
        expect(access).toMatchObject({ accessToken: renewed.accessToken });
        expect(fallback).toHaveBeenCalledOnce();
        expect(deserialize).toHaveBeenCalledWith(
            "synthetic-encrypted-cache-input",
        );
        expect(silent).toHaveBeenCalledWith(
            expect.objectContaining({
                account,
                authority: `https://login.microsoftonline.com/${tenantId}`,
            }),
        );
        const written = save.mock.calls.at(-1)?.[0] ?? "";
        expect(written).not.toContain("synthetic-code");
        expect(written).not.toContain("codeVerifier");
        await expect(identity.begin()).rejects.toThrow(/Sign out before/);
        expect(await identity.signOut()).toMatchObject({ state: "signedOut" });
        expect(onChange).toHaveBeenCalledTimes(2);
        await expect(identity.acquire()).rejects.toThrow(/sign-in is required/);
        expect(await identity.acquire(fallback)).toBe("synthetic-cli-token");
        expect(fallback).toHaveBeenCalledTimes(2);
    } finally {
        identity.cancel();
    }
});

test.each([
    { aud: "another-resource" },
    { oid: "another-account" },
    { tid: "33333333-3333-4333-8333-333333333333" },
    { scp: "unrelated" },
    { exp: 1 },
])(
    "rejects unexpected resource/account/tenant/scope/expiry before saving a sign-in: %j",
    async (claims) => {
        const { identity, authorize, exchange, save } = setup();
        try {
            const { authorizationUrl } = await identity.begin();
            exchange.mockResolvedValue({
                ...result(claims),
                idTokenClaims: { nonce: authorize.mock.calls[0][0].nonce },
            });
            expect((await callback(authorizationUrl)).status).toBe(400);
            const status = await identity.status();
            expect(status.state).toBe("signedOut");
            expect(status.message).toContain("No other identity");
            expect(save).toHaveBeenCalledTimes(1);
        } finally {
            identity.cancel();
        }
    },
);

test.each([undefined, "wrong-nonce"])(
    "rejects a missing or mismatched ID token nonce",
    async (nonce) => {
        const { identity, exchange, save } = setup();
        try {
            const { authorizationUrl } = await identity.begin();
            exchange.mockResolvedValue({
                ...result(),
                idTokenClaims: { nonce },
            });
            expect((await callback(authorizationUrl)).status).toBe(400);
            expect(await identity.status()).toMatchObject({
                state: "signedOut",
            });
            expect(save).toHaveBeenCalledTimes(1);
        } finally {
            identity.cancel();
        }
    },
);

test("denied consent does not exchange a code and does not expose provider error descriptions", async () => {
    const { identity, exchange } = setup();
    try {
        const { authorizationUrl } = await identity.begin();
        const response = await callback(authorizationUrl, {
            error: "access_denied",
            error_description: "synthetic-private-diagnostic",
        });
        expect(response.status).toBe(400);
        expect(exchange).not.toHaveBeenCalled();
        expect(JSON.stringify(await identity.status())).not.toContain(
            "synthetic-private-diagnostic",
        );
    } finally {
        identity.cancel();
    }
});

test("cancellation during code exchange retires the attempt and never persists tokens", async () => {
    const { identity, authorize, exchange, save } = setup();
    let finish: ((value: AuthenticationResult) => void) | undefined;
    exchange.mockImplementation(
        () =>
            new Promise((resolve) => {
                finish = resolve;
            }),
    );
    try {
        const { authorizationUrl } = await identity.begin();
        const response = callback(authorizationUrl);
        await vi.waitFor(() => {
            expect(finish).toBeDefined();
        });
        identity.cancel();
        finish?.({
            ...result(),
            idTokenClaims: { nonce: authorize.mock.calls[0][0].nonce },
        });
        expect((await response).status).toBe(400);
        expect(save).toHaveBeenCalledTimes(1);
        expect(await identity.status()).toMatchObject({ state: "signedOut" });
    } finally {
        identity.cancel();
    }
});

test("renewal does not switch accounts or start interactive fallback", async () => {
    const { identity, silent, authorize, save } = setup();
    try {
        const { authorizationUrl } = await identity.begin();
        await callback(authorizationUrl);
        silent.mockResolvedValue({
            ...result(),
            account: { ...account, homeAccountId: "another-home" },
        });

        await expect(identity.acquire()).rejects.toThrow(/No other identity/);
        const fallback = vi.fn(() => Promise.resolve("synthetic-cli-token"));
        await expect(identity.acquire(fallback)).rejects.toThrow(
            /No other identity/,
        );
        expect(fallback).not.toHaveBeenCalled();
        silent.mockRejectedValue({
            errorCode: "interaction_required",
            message: "synthetic-private-message",
        });
        await expect(identity.acquire()).rejects.toThrow(
            /interaction_required/,
        );
        expect(save).toHaveBeenCalledTimes(2);
        expect(authorize).toHaveBeenCalledTimes(1);
    } finally {
        identity.cancel();
    }
});

test("keeps the attempt open with an actionable error when the browser cannot open", async () => {
    const { identity, launch } = setup(undefined, () =>
        Promise.reject(new Error("spawn xdg-open ENOENT")),
    );
    try {
        const begun = await identity.begin();
        expect(launch).toHaveBeenCalledExactlyOnceWith(begun.authorizationUrl);
        expect(begun).toMatchObject({
            opened: false,
            openError: expect.stringMatching(
                /could not open your default browser.*Continue to Microsoft/,
            ) as unknown,
        });
        expect(JSON.stringify(begun)).not.toContain("ENOENT");
        expect(await identity.status()).toMatchObject({ state: "pending" });
        expect((await callback(begun.authorizationUrl)).status).toBe(200);
        expect(await identity.status()).toMatchObject({ state: "signedIn" });
    } finally {
        identity.cancel();
    }
});

test("sign-out refuses to overwrite a cache from another registration", async () => {
    const { identity, save } = setup();
    const { authorizationUrl } = await identity.begin();
    await callback(authorizationUrl);
    const original = save.mock.calls.at(-1)?.[0];
    expect(original).toBeDefined();
    const anotherRegistration = createAzureIdentity(
        "unused-synthetic-directory",
        { clientId: "33333333-3333-4333-8333-333333333333" },
        {
            transaction: async <T,>(
                action: (store: {
                    load: () => Promise<string | null>;
                    save: (value: string) => Promise<void>;
                }) => Promise<T>,
            ) =>
                action({
                    load: () => Promise.resolve(original ?? null),
                    save,
                }),
        },
    );
    await expect(anotherRegistration.signOut()).rejects.toThrow(
        /registration changed/,
    );
    expect(save).toHaveBeenCalledTimes(2);
});
