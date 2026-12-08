import {
    createServer,
    type IncomingMessage,
    type ServerResponse,
} from "node:http";
import { randomBytes } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import * as z from "zod/mini";
import { avatarUrl } from "./avatars.mjs";
import { readJsonBody } from "./http.mjs";
import { columns } from "./model.mjs";
import { writeJsonAtomically } from "./persistence.mjs";
import { expansionSchema } from "./expansion.mjs";
import type { createAzureIdentity } from "./identity.mjs";
import { sprintSchema } from "./sprint.mjs";

const text = z.nullish(z.string());
const personSchema = z.looseObject({ avatarUrl: text });
const avatarSnapshotSchema = z.looseObject({
    workItems: z.nullish(z.array(z.looseObject({ assignedAvatar: text }))),
    sprints: z.optional(z.array(sprintSchema)),
    rows: z.nullish(
        z.array(
            z.looseObject({
                reviewers: z.nullish(z.array(personSchema)),
                commentAuthors: z.nullish(z.array(personSchema)),
                evidence: z.nullish(
                    z.looseObject({
                        reviewers: z.nullish(z.array(personSchema)),
                    }),
                ),
            }),
        ),
    ),
});
const preferencesSchema = z.strictObject({ autoRefreshEnabled: z.boolean() });
type Image = { type: string; content: string };
type AvatarCache = {
    (source: string): Promise<Image | null>;
    peek(source: string): Promise<Image | null>;
    invalidate(source: string): Promise<unknown>;
};
type Dependencies = {
    dashboardId: string;
    html: string;
    estimateMessagingAvailable: boolean;
    githubReviewAvailable: boolean;
    syntheticPreview: boolean;
    filePath: (id: string) => string;
    directory: () => string;
    load: (id: string) => Promise<unknown>;
    refresh: (id: string, manual: boolean) => Promise<unknown>;
    githubActivity: (id: string) => Promise<unknown>;
    adoActivity: (id: string) => Promise<unknown>;
    readActivity: () => Promise<unknown>;
    setAutocomplete: (id: string, input: unknown) => Promise<unknown>;
    completion: {
        prepare: (id: string, input: unknown) => Promise<unknown>;
        complete: (id: string, input: unknown) => Promise<unknown>;
    };
    githubMerge: {
        prepare: (id: string, input: unknown) => Promise<unknown>;
        complete: (id: string, input: unknown) => Promise<unknown>;
    };
    publish: (id: string, input: unknown) => Promise<unknown>;
    requestEstimates: (id: string, input: unknown) => Promise<unknown>;
    requestFix: (id: string, input: unknown) => Promise<unknown>;
    requestHumanReview: (id: string, input: unknown) => Promise<unknown>;
    requestGithubReview: (id: string, input: unknown) => Promise<unknown>;
    requestSummary: (id: string, input: unknown) => Promise<unknown>;
    avatarRequest: (source: string) => Promise<unknown>;
    cachedAvatar: AvatarCache;
    pending: Map<string, Promise<unknown>>;
    identity?: Pick<
        ReturnType<typeof createAzureIdentity>,
        "status" | "begin" | "cancel" | "signOut"
    >;
};
const errorMessage = (error: unknown) =>
    error instanceof Error ? error.message : String(error);

export async function startDashboardServer({
    dashboardId,
    html,
    estimateMessagingAvailable,
    githubReviewAvailable,
    syntheticPreview,
    filePath,
    directory,
    load,
    refresh,
    githubActivity,
    adoActivity,
    readActivity,
    setAutocomplete,
    completion,
    githubMerge,
    publish,
    requestEstimates,
    requestFix,
    requestHumanReview,
    requestGithubReview,
    requestSummary,
    avatarRequest,
    cachedAvatar,
    pending,
    identity,
}: Dependencies) {
    const token = randomBytes(24).toString("hex");
    const server = createServer((req, res) => {
        void handleRequest(req, res).catch((error: unknown) => {
            if (!res.headersSent)
                res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: errorMessage(error) }));
        });
    });
    async function handleRequest(req: IncomingMessage, res: ServerResponse) {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader(
            "Content-Security-Policy",
            "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data: https://dev.azure.com https://*.visualstudio.com https://avatars.githubusercontent.com; base-uri 'none'; form-action 'none'",
        );
        const path = req.url?.split("?")[0];
        const address = server.address();
        if (
            !address ||
            typeof address === "string" ||
            req.headers.host !== `127.0.0.1:${String(address.port)}`
        ) {
            res.writeHead(403);
            res.end();
            return;
        }
        if (req.method === "GET" && path === "/") {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(
                html
                    .replaceAll("__REQUEST_TOKEN__", token)
                    .replaceAll(
                        "__ESTIMATE_MESSAGING_AVAILABLE__",
                        String(estimateMessagingAvailable),
                    )
                    .replaceAll(
                        "__GITHUB_REVIEW_AVAILABLE__",
                        String(githubReviewAvailable),
                    )
                    .replaceAll(
                        "__SYNTHETIC_PREVIEW__",
                        String(syntheticPreview),
                    ),
            );
            return;
        }
        if (req.headers["x-dashboard-token"] !== token) {
            res.writeHead(403);
            res.end();
            return;
        }
        try {
            let data: unknown;
            if (req.method === "GET" && path === "/identity") {
                data = identity
                    ? await identity.status()
                    : {
                          state: "disabled",
                          message:
                              "Microsoft sign-in is unavailable in this provider.",
                      };
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(data));
                return;
            } else if (
                req.method === "POST" &&
                path?.startsWith("/identity/")
            ) {
                if (!identity)
                    throw new Error(
                        "Microsoft sign-in is unavailable in this provider.",
                    );
                if (path === "/identity/begin") data = await identity.begin();
                else if (path === "/identity/sign-out")
                    data = await identity.signOut();
                else if (path === "/identity/cancel") {
                    identity.cancel();
                    data = await identity.status();
                } else throw new Error("Unknown Microsoft sign-in operation.");
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(data));
                return;
            } else if (req.method === "GET" && path === "/state")
                data = await load(dashboardId);
            else if (req.method === "GET" && path === "/expansion") {
                let contents: string;
                try {
                    contents = await readFile(
                        filePath(dashboardId) + ".expansion.json",
                        "utf8",
                    );
                } catch (error) {
                    if (
                        error instanceof Error &&
                        "code" in error &&
                        error.code === "ENOENT"
                    ) {
                        data = { chats: [], projects: [] };
                        res.setHeader(
                            "Content-Type",
                            "application/json; charset=utf-8",
                        );
                        res.end(JSON.stringify(data));
                        return;
                    }
                    throw error;
                }
                data = expansionSchema.parse(JSON.parse(contents) as unknown);
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(data));
                return;
            } else if (req.method === "POST" && path === "/expansion") {
                data = expansionSchema.parse(
                    await readJsonBody(req, 1024 * 1024),
                );
                await mkdir(directory(), { recursive: true });
                await writeJsonAtomically(
                    filePath(dashboardId) + ".expansion.json",
                    data,
                );
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(data));
                return;
            } else if (req.method === "POST" && path === "/ado-activity") {
                const activity = await adoActivity(dashboardId);
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(activity));
                return;
            } else if (req.method === "POST" && path === "/github-activity") {
                const activity = await githubActivity(dashboardId);
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(activity));
                return;
            } else if (req.method === "POST" && path === "/preferences") {
                const parsed = z.safeParse(
                    preferencesSchema,
                    await readJsonBody(req, 1024),
                );
                if (!parsed.success)
                    throw new Error("Invalid refresh preference.");
                await mkdir(directory(), { recursive: true });
                await writeJsonAtomically(
                    filePath(dashboardId) + ".preferences.json",
                    parsed.data,
                );
                data = parsed.data;
            } else if (
                ["GET", "DELETE", "POST"].includes(req.method || "") &&
                path === "/avatar"
            ) {
                const requestUrl = new URL(req.url || "", "http://127.0.0.1");
                const rawSource = requestUrl.searchParams.get("url");
                if (!rawSource) throw new Error("Unsupported avatar source.");
                const source = avatarUrl(rawSource);
                const snapshot = z.parse(
                    avatarSnapshotSchema,
                    await load(dashboardId),
                );
                const sources = [
                    ...(snapshot.sprints || []).map(
                        (sprint) => sprint.capacity?.person.avatarUrl,
                    ),
                    ...(snapshot.workItems || []).map(
                        (item) => item.assignedAvatar,
                    ),
                    ...(snapshot.rows || []).flatMap((row) =>
                        [
                            ...(row.reviewers || []),
                            ...(row.commentAuthors || []),
                            ...(row.evidence?.reviewers || []),
                        ].map((person) => person.avatarUrl),
                    ),
                ];
                if (!sources.includes(source))
                    throw new Error("Avatar is not part of this dashboard.");
                if (req.method === "POST") {
                    if (requestUrl.searchParams.get("browser") !== "true")
                        throw new Error("Unsupported avatar operation.");
                    await avatarRequest(source);
                    res.setHeader(
                        "Content-Type",
                        "application/json; charset=utf-8",
                    );
                    res.end(JSON.stringify({ permitted: true }));
                    return;
                }
                if (req.method === "DELETE") {
                    await cachedAvatar.invalidate(source);
                    res.setHeader(
                        "Content-Type",
                        "application/json; charset=utf-8",
                    );
                    res.end(JSON.stringify({ invalidated: true }));
                    return;
                }
                const cached =
                    requestUrl.searchParams.get("cacheOnly") === "true"
                        ? await cachedAvatar.peek(source)
                        : await cachedAvatar(source);
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(
                    JSON.stringify({
                        image: cached
                            ? `data:${cached.type};base64,${cached.content}`
                            : null,
                    }),
                );
                return;
            } else if (req.method === "GET" && path === "/activity") {
                data = await readActivity();
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(data));
                return;
            } else if (req.method === "POST" && path === "/refresh")
                data = await refresh(
                    dashboardId,
                    new URL(req.url || "", "http://127.0.0.1").searchParams.get(
                        "manual",
                    ) === "true",
                );
            else if (req.method === "POST" && path === "/autocomplete") {
                data = await setAutocomplete(
                    dashboardId,
                    await readJsonBody(req, 4096),
                );
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(data));
                return;
            } else if (req.method === "POST" && path === "/request-review") {
                data = await requestHumanReview(
                    dashboardId,
                    await readJsonBody(req, 65536),
                );
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(data));
                return;
            } else if (req.method === "POST" && path === "/publish") {
                data = await publish(
                    dashboardId,
                    await readJsonBody(req, 4096),
                );
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(data));
                return;
            } else if (
                req.method === "POST" &&
                (path === "/completion/prepare" ||
                    path === "/completion/complete" ||
                    path === "/github-merge/prepare" ||
                    path === "/github-merge/complete")
            ) {
                const controller = path.startsWith("/github-merge/")
                    ? githubMerge
                    : completion;
                data = await (
                    path.endsWith("/prepare")
                        ? controller.prepare
                        : controller.complete
                )(dashboardId, await readJsonBody(req, 4096));
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(data));
                return;
            } else if (
                req.method === "POST" &&
                [
                    "/estimates",
                    "/request-fix",
                    "/request-summary",
                    "/github-review",
                ].includes(path || "")
            ) {
                data = await (
                    path === "/estimates"
                        ? requestEstimates
                        : path === "/request-fix"
                          ? requestFix
                          : path === "/request-summary"
                            ? requestSummary
                            : requestGithubReview
                )(dashboardId, await readJsonBody(req, 65536));
                res.setHeader(
                    "Content-Type",
                    "application/json; charset=utf-8",
                );
                res.end(JSON.stringify(data));
                return;
            } else {
                res.writeHead(404);
                res.end();
                return;
            }
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(
                JSON.stringify({
                    ...z.parse(z.looseObject({}), data),
                    columns,
                    refreshing: pending.has(dashboardId),
                }),
            );
        } catch (error) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: errorMessage(error) }));
        }
    }
    await new Promise<void>((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    if (!address || typeof address === "string") {
        server.close();
        throw new Error("Unable to determine dashboard server address.");
    }
    server.unref();
    return {
        server,
        url: `http://127.0.0.1:${String(address.port)}/`,
        dashboardId,
    };
}
