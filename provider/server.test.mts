import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get } from "node:http";
import { expect, test, vi } from "vitest";
import { startDashboardServer } from "./server.mjs";

test("protects the loopback API and restricts avatar sources to the dashboard", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-server-"));
    const source = "https://avatars.githubusercontent.com/u/123";
    const humanReviewRequests: unknown[] = [];
    const githubReviewRequests: unknown[] = [];
    const publish = vi.fn(() => Promise.resolve({ verified: true }));
    const identity = {
        status: vi.fn(() =>
            Promise.resolve({
                state: "disabled" as const,
                message: "Synthetic registration awaiting approval.",
            }),
        ),
        begin: vi.fn(() =>
            Promise.resolve({
                authorizationUrl:
                    "https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize",
                opened: true as const,
            }),
        ),
        cancel: vi.fn(),
        signOut: vi.fn(() =>
            Promise.resolve({
                state: "signedOut" as const,
                message: "Synthetic sign-out.",
                account: null,
            }),
        ),
    };
    const cachedAvatar = Object.assign(
        () => Promise.resolve({ type: "image/png", content: "YWJj" }),
        {
            peek: () => Promise.resolve(null),
            invalidate: () => Promise.resolve(),
        },
    );
    const entry = await startDashboardServer({
        dashboardId: "dashboard",
        html: '<html>__REQUEST_TOKEN__ __ESTIMATE_MESSAGING_AVAILABLE__ __GITHUB_REVIEW_AVAILABLE__ <meta name="dashboard-preview" content="__SYNTHETIC_PREVIEW__"></html>',
        estimateMessagingAvailable: true,
        githubReviewAvailable: true,
        syntheticPreview: true,
        filePath: () => join(directory, "dashboard.json"),
        directory: () => directory,
        load: () =>
            Promise.resolve({
                rows: [],
                workItems: [{ assignedAvatar: source }],
            }),
        refresh: () => Promise.resolve({ rows: [] }),
        githubActivity: () => Promise.resolve({}),
        adoActivity: () => Promise.resolve({}),
        readActivity: () => Promise.resolve({}),
        setAutocomplete: () => Promise.resolve({}),
        completion: {
            prepare: () => Promise.resolve({}),
            complete: () => Promise.resolve({}),
        },
        githubMerge: {
            prepare: () => Promise.resolve({}),
            complete: () => Promise.resolve({}),
        },
        publish,
        requestEstimates: () => Promise.resolve({}),
        requestFix: () => Promise.resolve({}),
        requestHumanReview: (_id, input) => {
            humanReviewRequests.push(input);
            return Promise.resolve({ status: "submitted" });
        },
        requestGithubReview: (_id, input) => {
            githubReviewRequests.push(input);
            return Promise.resolve({ status: "submitted" });
        },
        requestSummary: (id, input) =>
            Promise.resolve({ id, request: input, status: "submitted" }),
        avatarRequest: () => Promise.resolve(),
        cachedAvatar,
        pending: new Map(),
        identity,
    });
    try {
        const page = await fetch(entry.url);
        expect(page.headers.get("cache-control")).toBe("no-store");
        expect(page.headers.get("content-security-policy")).toContain(
            "default-src 'none'",
        );
        const html = await page.text();
        const token = html.match(/[a-f0-9]{48}/)?.[0];
        expect(token).toBeDefined();
        expect(html).toContain(
            '<meta name="dashboard-preview" content="true">',
        );
        expect((await fetch(new URL("state", entry.url))).status).toBe(403);
        expect(
            (
                await fetch(new URL("request-review", entry.url), {
                    method: "POST",
                })
            ).status,
        ).toBe(403);
        const invalidHost = await new Promise<number | undefined>(
            (resolve, reject) => {
                const request = get(
                    entry.url,
                    { headers: { host: "localhost" } },
                    (response) => {
                        response.resume();
                        resolve(response.statusCode);
                    },
                );
                request.once("error", reject);
            },
        );
        expect(invalidHost).toBe(403);
        const headers = {
            "x-dashboard-token": token || "",
            "content-type": "application/json",
        };
        expect(
            (
                await fetch(new URL("publish", entry.url), {
                    method: "POST",
                    body: JSON.stringify({ url: "synthetic" }),
                })
            ).status,
        ).toBe(403);
        expect(publish).not.toHaveBeenCalled();
        expect((await fetch(new URL("identity", entry.url))).status).toBe(403);
        expect(
            (
                await fetch(new URL("identity/begin", entry.url), {
                    method: "POST",
                })
            ).status,
        ).toBe(403);
        expect(identity.begin).not.toHaveBeenCalled();
        expect(
            await (
                await fetch(new URL("identity", entry.url), { headers })
            ).json(),
        ).toEqual({
            state: "disabled",
            message: "Synthetic registration awaiting approval.",
        });
        expect(
            await (
                await fetch(new URL("identity/begin", entry.url), {
                    method: "POST",
                    headers,
                })
            ).json(),
        ).toEqual({
            authorizationUrl:
                "https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize",
            opened: true,
        });
        expect(identity.begin).toHaveBeenCalledOnce();
        await fetch(new URL("identity/cancel", entry.url), {
            method: "POST",
            headers,
        });
        expect(identity.cancel).toHaveBeenCalledOnce();
        await fetch(new URL("identity/sign-out", entry.url), {
            method: "POST",
            headers,
        });
        expect(identity.signOut).toHaveBeenCalledOnce();
        const publishResponse = await fetch(new URL("publish", entry.url), {
            method: "POST",
            headers,
            body: JSON.stringify({ url: "synthetic" }),
        });
        expect(await publishResponse.json()).toEqual({ verified: true });
        expect(publish).toHaveBeenCalledWith("dashboard", {
            url: "synthetic",
        });
        expect(
            (await fetch(new URL("state", entry.url), { headers })).status,
        ).toBe(200);
        const expansionUrl = new URL("expansion", entry.url);
        expect((await fetch(expansionUrl)).status).toBe(403);
        expect(await (await fetch(expansionUrl, { headers })).json()).toEqual({
            chats: [],
            projects: [],
        });
        const expansion = { chats: ["chat-id"], projects: ["project-id"] };
        expect(
            (
                await fetch(expansionUrl, {
                    method: "POST",
                    headers,
                    body: JSON.stringify(expansion),
                })
            ).status,
        ).toBe(200);
        expect(await (await fetch(expansionUrl, { headers })).json()).toEqual(
            expansion,
        );
        expect(
            (
                await fetch(expansionUrl, {
                    method: "POST",
                    headers,
                    body: JSON.stringify({ ...expansion, extra: true }),
                })
            ).status,
        ).toBe(500);
        expect(await (await fetch(expansionUrl, { headers })).json()).toEqual(
            expansion,
        );
        const reviewRequest = await fetch(
            new URL("request-review", entry.url),
            {
                method: "POST",
                headers,
                body: JSON.stringify({ requestId: "synthetic" }),
            },
        );
        expect(await reviewRequest.json()).toEqual({ status: "submitted" });
        expect(humanReviewRequests).toEqual([{ requestId: "synthetic" }]);
        const review = await fetch(new URL("github-review", entry.url), {
            method: "POST",
            headers,
            body: JSON.stringify({
                prUrl: "https://github.com/example/repo/pull/42",
                expectedHead: "a".repeat(40),
                requestId: "11111111-1111-1111-1111-111111111111",
            }),
        });
        expect(await review.json()).toEqual({ status: "submitted" });
        expect(githubReviewRequests).toEqual([
            {
                prUrl: "https://github.com/example/repo/pull/42",
                expectedHead: "a".repeat(40),
                requestId: "11111111-1111-1111-1111-111111111111",
            },
        ]);
        const preferences = await fetch(new URL("preferences", entry.url), {
            method: "POST",
            headers,
            body: JSON.stringify({ autoRefreshEnabled: false }),
        });
        expect(preferences.status).toBe(200);
        expect(
            JSON.parse(
                await readFile(
                    join(directory, "dashboard.json.preferences.json"),
                    "utf8",
                ),
            ),
        ).toEqual({ autoRefreshEnabled: false });
        const invalid = await fetch(new URL("preferences", entry.url), {
            method: "POST",
            headers,
            body: JSON.stringify({ autoRefreshEnabled: false, extra: true }),
        });
        expect(invalid.status).toBe(500);
        const summary = await fetch(new URL("request-summary", entry.url), {
            method: "POST",
            headers,
            body: JSON.stringify({
                chatUrl: "ghapp://session/synthetic",
                expectedPrompt: "Report only",
                requestId: "11111111-1111-1111-1111-111111111111",
            }),
        });
        expect(summary.status).toBe(200);
        expect(await summary.json()).toMatchObject({
            id: "dashboard",
            request: { expectedPrompt: "Report only" },
            status: "submitted",
        });
        const allowed = await fetch(
            new URL("avatar?url=" + encodeURIComponent(source), entry.url),
            { headers },
        );
        expect(await allowed.json()).toEqual({
            image: "data:image/png;base64,YWJj",
        });
        const denied = await fetch(
            new URL(
                "avatar?url=" +
                    encodeURIComponent(
                        "https://avatars.githubusercontent.com/u/456",
                    ),
                entry.url,
            ),
            { headers },
        );
        expect(denied.status).toBe(500);
    } finally {
        entry.server.closeIdleConnections();
        await new Promise<void>((resolve, reject) =>
            entry.server.close((error) => {
                if (error) reject(error);
                else resolve();
            }),
        );
        await rm(directory, { recursive: true });
    }
});
