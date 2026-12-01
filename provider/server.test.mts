import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { get } from "node:http";
import { expect, test } from "vitest";
import { startDashboardServer } from "./server.mjs";

test("protects the loopback API and restricts avatar sources to the dashboard", async () => {
    const directory = await mkdtemp(join(tmpdir(), "radar-server-"));
    const assetsDirectory = join(directory, "assets");
    await mkdir(assetsDirectory);
    await writeFile(
        join(assetsDirectory, "app-123.js"),
        "export const test = true;",
    );
    await writeFile(
        join(assetsDirectory, "app-123.css"),
        ".app { color: red; }",
    );
    const source = "https://avatars.githubusercontent.com/u/123";
    const cachedAvatar = Object.assign(
        () => Promise.resolve({ type: "image/png", content: "YWJj" }),
        {
            peek: () => Promise.resolve(null),
            invalidate: () => Promise.resolve(),
        },
    );
    const entry = await startDashboardServer({
        dashboardId: "dashboard",
        html: "<html>__REQUEST_TOKEN__ __ESTIMATE_MESSAGING_AVAILABLE__</html>",
        assetsDirectory,
        estimateMessagingAvailable: true,
        filePath: () => join(directory, "dashboard.json"),
        directory: () => directory,
        load: () =>
            Promise.resolve({
                rows: [],
                workItems: [{ assignedAvatar: source }],
            }),
        refresh: () => Promise.resolve({ rows: [] }),
        githubActivity: () => Promise.resolve({}),
        readActivity: () => Promise.resolve({}),
        setAutocomplete: () => Promise.resolve({}),
        requestEstimates: () => Promise.resolve({}),
        requestFix: () => Promise.resolve({}),
        avatarRequest: () => Promise.resolve(),
        cachedAvatar,
        pending: new Map(),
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
        expect(html).toContain("true");
        for (const [file, type] of [
            ["app-123.js", "text/javascript; charset=utf-8"],
            ["app-123.css", "text/css; charset=utf-8"],
        ]) {
            const asset = await fetch(new URL(`assets/${file}`, entry.url));
            expect(asset.status).toBe(200);
            expect(asset.headers.get("content-type")).toBe(type);
            expect(asset.headers.get("cache-control")).toBe("no-store");
            expect(await asset.text()).not.toContain(token);
        }
        expect(
            (await fetch(new URL("assets/missing.js", entry.url))).status,
        ).toBe(403);
        expect(
            (
                await fetch(new URL("assets/app-123.js", entry.url), {
                    method: "POST",
                })
            ).status,
        ).toBe(403);
        expect((await fetch(new URL("state", entry.url))).status).toBe(403);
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
            (await fetch(new URL("state", entry.url), { headers })).status,
        ).toBe(200);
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
