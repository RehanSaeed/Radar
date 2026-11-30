import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { joinSession, createCanvas, CanvasError } from "@microsoft/copilot-sdk/extension";
import { avatarUrl, createAvatarCache, createAzureAvatarFetch } from "./avatars.mjs";
import { deliverChatRequest, deliverEstimateRequest, prepareEstimateRequest } from "./estimates.mjs";
import { prepareFixRequest } from "./fixes.mjs";
import { createRequestScheduler } from "./requests.mjs";
import { readGithubActivity } from "./github.mjs";
import { readJsonBody } from "./http.mjs";
import { createWorkItemFetcher } from "./work-fetch.mjs";
import { createConnectorCall } from "./connector.mjs";
import { createActivityReader, createProjectDiscoverer } from "./activity.mjs";
import { createGithubActivityCache } from "./github-cache.mjs";
import { createChatRequestGuard } from "./chat-requests.mjs";
import { writeJsonAtomically } from "./persistence.mjs";
import { createProjectFetcher } from "./project-fetch.mjs";
import { createAutocompleteController } from "./autocomplete-controller.mjs";
import { createSnapshotStore } from "./snapshot-store.mjs";
import { columns, refreshInterval, refreshSelection, validateConfig } from "./model.mjs";

const servers = new Map();
const pending = new Map();
const typeIcons = new Map();
const mutatingDashboards = new Set();
const idSchema = { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$" };
const inputSchema = { type: "object", properties: { dashboardId: idSchema }, required: ["dashboardId"], additionalProperties: false };
let session;
let cachedAvatar;
const organizationBackoff = new Map();
const { load, save } = createSnapshotStore(filePath, () => join(session.workspacePath, "radar-dashboards"), organizationBackoff);
const remoteRequests = createRequestScheduler(organizationBackoff);
const call = createConnectorCall((toolName, args) => session.rpc.mcp.callTool({ serverName: "azure-devops", toolName, arguments: args }), remoteRequests, message => session.log(message, { level: "warning" }));
const fetchWorkItems = createWorkItemFetcher(call, typeIcons);
const fetchProject = createProjectFetcher(call, fetchWorkItems);
const setAutocomplete = createAutocompleteController(call, load, save, pending, mutatingDashboards);
const executeNative = (name, args) => session.rpc.tools.execute({ name, arguments: args });
const readActivity = createActivityReader(executeNative, () => session.sessionId);
const discoverProjects = createProjectDiscoverer(() => session.rpc.tools.getCurrentMetadata(), executeNative, () => session.sessionId, readActivity);
const githubActivity = createGithubActivityCache(filePath, () => session.workspacePath, load, readGithubActivity);
const guardEstimateRequest = createChatRequestGuard("estimate");
const guardFixRequest = createChatRequestGuard("fix");
let fetchAvatar;

function filePath(id) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) throw new CanvasError("invalid_dashboard_id", "Invalid dashboard ID.");
    if (!session.workspacePath) throw new CanvasError("workspace_unavailable", "The runtime did not provide an artifact workspace.");
    return join(session.workspacePath, "radar-dashboards", id + ".json");
}

async function refresh(id, manual = false) {
    if (pending.has(id)) return pending.get(id);
    if (mutatingDashboards.has(id)) return load(id);
    const job = (async () => {
        const old = await load(id);
        const config = validateConfig(old.config || { title: "Radar", prs: [], workItemIds: [] });
        if (old.nextRefreshAt > Date.now()) {
            for (const project of config.projects || [config]) organizationBackoff.set(project.organization?.toLowerCase(), old.nextRefreshAt);
            return { ...old, errors: [...new Set([...(old.errors || []), "Azure DevOps requested a cooldown; cached records remain visible until " + new Date(old.nextRefreshAt).toLocaleTimeString() + "."])] };
        }
        if (!manual && old.autoRefreshEnabled === false) return old;
        const cacheInterval = manual ? 60000 : refreshInterval;
        if (old.updatedAt && Date.now() - Date.parse(old.updatedAt) < cacheInterval) return old;
        const startedAt = new Date().toISOString();
        const rows = [], workItems = [], errors = [];
        let groups = old.groups || [];
        try { groups = await discoverProjects(); }
        catch (error) { errors.push(`Copilot group discovery: ${error.message}`); }
        const projects = config.projects || [config];
        const selection = refreshSelection(config, old, manual);
        for (const project of projects) {
            const data = await fetchProject(project, old, selection);
            rows.push(...data.rows);
            workItems.push(...data.workItems);
            errors.push(...data.errors);
        }
        const byUrl = new Map();
        for (const row of rows) {
            const previous = byUrl.get(row.url);
            if (previous) row.sessions = [...new Map([...previous.sessions, ...row.sessions].map(chat => [chat.url, chat])).values()];
            byUrl.set(row.url, row);
        }
        const uniqueRows = [...byUrl.values()];
        const uniqueItems = [...new Map(workItems.map(item => [item.url, item])).values()];
        const nextRefreshAt = Math.max(0, ...projects.map(project => organizationBackoff.get(project.organization?.toLowerCase()) || 0));
        const workItemsAttemptedAt = selection.refreshWorkItems ? startedAt : old.workItemsAttemptedAt || old.updatedAt || startedAt;
        const data = { config, groups, rows: uniqueRows, workItems: uniqueItems, errors, startedAt, updatedAt: new Date().toISOString(), nextRefreshAt, workItemsAttemptedAt };
        await save(id, data);
        return load(id);
    })();
    pending.set(id, job);
    try { return await job; } finally { pending.delete(id); }
}

async function requestEstimates(dashboardId, input) {
    return guardEstimateRequest(input, async (requestInput, markAttempted) => {
        const metadata = await session.rpc.tools.getCurrentMetadata();
        if (!metadata.tools?.some(tool => tool.name === "send_session_message")) throw new Error("This Copilot host does not expose chat messaging.");
        const snapshot = await load(dashboardId);
        snapshot.groups = await discoverProjects();
        const request = prepareEstimateRequest(snapshot, requestInput.chatUrl, requestInput.expectedItems);
        markAttempted();
        return await deliverEstimateRequest(request, args => session.rpc.tools.execute({ name: "send_session_message", arguments: args }));
    });
}

async function requestFix(dashboardId, input) {
    return guardFixRequest(input, async (requestInput, markAttempted) => {
        const metadata = await session.rpc.tools.getCurrentMetadata();
        if (!metadata.tools?.some(tool => tool.name === "send_session_message")) throw new Error("This Copilot host does not expose chat messaging.");
        const snapshot = await load(dashboardId);
        snapshot.groups = await discoverProjects();
        const request = prepareFixRequest(snapshot, requestInput);
        markAttempted();
        return await deliverChatRequest(request, args => session.rpc.tools.execute({ name: "send_session_message", arguments: args }));
    });
}

function avatarRequest(source, job) {
    const url = new URL(source);
    if (url.hostname === "avatars.githubusercontent.com") return job();
    const organization = url.hostname === "dev.azure.com" ? decodeURIComponent(url.pathname.split("/")[1]) : url.hostname.split(".")[0];
    return remoteRequests.run(organization, () => job(organization));
}

async function startServer(dashboardId) {
    fetchAvatar ??= createAzureAvatarFetch(undefined, undefined, { configDirectory: join(session.workspacePath, "radar-dashboards", "azure-auth") });
    cachedAvatar ??= createAvatarCache(join(session.workspacePath, "radar-dashboards", "avatar-cache"), (source, options) => {
        return avatarRequest(source, async organization => {
            const response = await fetchAvatar(source, options);
            if (organization) remoteRequests.observe(organization, { headers: Object.fromEntries(response.headers), content: response.status === 429 ? [{ type: "text", text: "Avatar source rate limited (429)." }] : [] });
            return response;
        });
    });
    const token = randomBytes(24).toString("hex");
    const html = await readFile(new URL("./web/index.html", import.meta.url), "utf8");
    const metadata = await session.rpc.tools.getCurrentMetadata();
    const estimateMessagingAvailable = metadata.tools?.some(tool => tool.name === "send_session_message") === true;
    const server = createServer(async (req, res) => {
        res.setHeader("Cache-Control", "no-store");
        res.setHeader("X-Content-Type-Options", "nosniff");
        res.setHeader("Referrer-Policy", "no-referrer");
        res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data: https://dev.azure.com https://*.visualstudio.com https://avatars.githubusercontent.com; base-uri 'none'; form-action 'none'");
        const path = req.url?.split("?")[0];
        if (req.headers.host !== `127.0.0.1:${server.address().port}`) { res.writeHead(403); res.end(); return; }
        if (req.method === "GET" && path === "/") {
            res.setHeader("Content-Type", "text/html; charset=utf-8");
            res.end(html.replaceAll("__REQUEST_TOKEN__", token).replaceAll("__ESTIMATE_MESSAGING_AVAILABLE__", String(estimateMessagingAvailable)));
            return;
        }
        if (req.headers["x-dashboard-token"] !== token) { res.writeHead(403); res.end(); return; }
        try {
            let data;
            if (req.method === "GET" && path === "/state") data = await load(dashboardId);
            else if (req.method === "POST" && path === "/github-activity") {
                const activity = await githubActivity(dashboardId);
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(JSON.stringify(activity));
                return;
            }
            else if (req.method === "POST" && path === "/preferences") {
                const preferences = await readJsonBody(req, 1024);
                if (typeof preferences.autoRefreshEnabled !== "boolean" || Object.keys(preferences).length !== 1) throw new Error("Invalid refresh preference.");
                const path = filePath(dashboardId) + ".preferences.json";
                await mkdir(join(session.workspacePath, "radar-dashboards"), { recursive: true });
                await writeJsonAtomically(path, preferences);
                data = preferences;
            }
            else if (["GET", "DELETE", "POST"].includes(req.method) && path === "/avatar") {
                const source = avatarUrl(new URL(req.url, "http://127.0.0.1").searchParams.get("url"));
                const snapshot = await load(dashboardId);
                const sources = [...(snapshot.workItems || []).map(item => item.assignedAvatar), ...(snapshot.rows || []).flatMap(row => [...(row.reviewers || []), ...(row.commentAuthors || []), ...(row.evidence?.reviewers || [])].map(person => person.avatarUrl))];
                if (!sources.includes(source)) throw new Error("Avatar is not part of this dashboard.");
                if (req.method === "POST") {
                    if (new URL(req.url, "http://127.0.0.1").searchParams.get("browser") !== "true") throw new Error("Unsupported avatar operation.");
                    await avatarRequest(source, () => undefined);
                    res.setHeader("Content-Type", "application/json; charset=utf-8");
                    res.end(JSON.stringify({ permitted: true }));
                    return;
                }
                if (req.method === "DELETE") {
                    await cachedAvatar.invalidate(source);
                    res.setHeader("Content-Type", "application/json; charset=utf-8");
                    res.end(JSON.stringify({ invalidated: true }));
                    return;
                }
                const cached = new URL(req.url, "http://127.0.0.1").searchParams.get("cacheOnly") === "true" ? await cachedAvatar.peek(source) : await cachedAvatar(source);
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(JSON.stringify({ image: cached ? `data:${cached.type};base64,${cached.content}` : null }));
                return;
            }
            else if (req.method === "GET" && path === "/activity") {
                data = await readActivity();
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(JSON.stringify(data));
                return;
            }
            else if (req.method === "POST" && path === "/refresh") data = await refresh(dashboardId, new URL(req.url, "http://127.0.0.1").searchParams.get("manual") === "true");
            else if (req.method === "POST" && path === "/autocomplete") {
                data = await setAutocomplete(dashboardId, await readJsonBody(req, 4096));
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(JSON.stringify(data));
                return;
            }
            else if (req.method === "POST" && ["/estimates", "/request-fix"].includes(path)) {
                data = await (path === "/estimates" ? requestEstimates : requestFix)(dashboardId, await readJsonBody(req, 65536));
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(JSON.stringify(data));
                return;
            }
            else { res.writeHead(404); res.end(); return; }
            res.setHeader("Content-Type", "application/json; charset=utf-8");
            res.end(JSON.stringify({ ...data, columns, refreshing: pending.has(dashboardId) }));
        } catch (error) {
            res.writeHead(500, { "Content-Type": "application/json" });
            res.end(JSON.stringify({ error: error.message }));
        }
    });
    await new Promise((resolve, reject) => {
        server.once("error", reject);
        server.listen(0, "127.0.0.1", resolve);
    });
    return { server, url: `http://127.0.0.1:${server.address().port}/`, dashboardId };
}

session = await joinSession({
    canvases: { definitions: [
        createCanvas({
            id: "radar",
            displayName: "Radar",
            icon: "radar.png",
            description: "Grouped Copilot chat cards with project filters and evidence-backed PR readiness visualizations.",
            inputSchema,
            actions: [
                {
                    name: "record_presence",
                    description: "Save a Proof of Presence verdict actually observed in this user's signed-in ADO PR page. Does not authenticate, attest presence, or change the PR.",
                    inputSchema: { type: "object", properties: { url: { type: "string" }, status: { enum: ["required", "verified"] }, text: { type: "string", minLength: 1, maxLength: 500 } }, required: ["url", "status", "text"], additionalProperties: false },
                    handler: async ctx => {
                        const entry = servers.get(ctx.instanceId);
                        if (!entry) throw new CanvasError("not_open", "Open the canvas first.");
                        const data = await load(entry.dashboardId);
                        if (!data.rows.some(row => row.url === ctx.input.url)) throw new CanvasError("unknown_pr", "This PR is not configured in the dashboard.");
                        const path = filePath(entry.dashboardId) + ".presence.json";
                        let observations = {};
                        try { observations = JSON.parse(await readFile(path, "utf8")); }
                        catch (error) { if (error.code !== "ENOENT") throw error; }
                        observations[ctx.input.url] = { status: ctx.input.status, text: ctx.input.text, observedAt: new Date().toISOString() };
                        await writeJsonAtomically(path, observations);
                        return { recorded: true, ...observations[ctx.input.url] };
                    },
                },
                {
                    name: "discover_projects",
                    description: "Discover this user's Copilot coordination groups and chats using native app relationships, not repository IDs.",
                    handler: discoverProjects,
                },
                {
                    name: "configure",
                    description: "Set this session dashboard's project and PR selection; stores configuration outside the shareable extension.",
                    inputSchema: { type: "object", properties: { config: { type: "object" } }, required: ["config"], additionalProperties: false },
                    handler: async ctx => {
                        const entry = servers.get(ctx.instanceId);
                        if (!entry) throw new CanvasError("not_open", "Open the canvas first.");
                        if (pending.has(entry.dashboardId) || mutatingDashboards.has(entry.dashboardId)) throw new CanvasError("refresh_in_progress", "Wait for the current refresh or PR update before changing configuration.");
                        const config = validateConfig(ctx.input.config);
                        await save(entry.dashboardId, { config, rows: [], workItems: [], errors: [], updatedAt: null });
                        return { dashboardId: entry.dashboardId, configured: true };
                    },
                },
                {
                    name: "refresh",
                    description: "Read fresh PRs, votes, comments, builds and work items through the connected Azure DevOps MCP server.",
                    handler: async ctx => {
                        const entry = servers.get(ctx.instanceId);
                        if (!entry) throw new CanvasError("not_open", "Open the canvas first.");
                        const data = await refresh(entry.dashboardId, true);
                        return { updatedAt: data.updatedAt, groups: data.groups, rows: data.rows.map(row => ({ id: row.id, title: row.title, comments: row.checks.comments, status: row.status })), workItems: data.workItems.length, errors: data.errors };
                    },
                },
                {
                    name: "get_snapshot",
                    description: "Read the persisted dashboard snapshot without external requests.",
                    handler: async ctx => {
                        const entry = servers.get(ctx.instanceId);
                        if (!entry) throw new CanvasError("not_open", "Open the canvas first.");
                        return load(entry.dashboardId);
                    },
                },
            ],
            open: async (ctx) => {
                let entry = servers.get(ctx.instanceId);
                if (entry && entry.dashboardId !== ctx.input.dashboardId) throw new CanvasError("dashboard_mismatch", "Use a new panel for a different dashboard.");
                if (!entry) {
                    entry = await startServer(ctx.input.dashboardId);
                    servers.set(ctx.instanceId, entry);
                }
                return { title: "Radar", url: entry.url };
            },
            onClose: async (ctx) => {
                const entry = servers.get(ctx.instanceId);
                if (entry) {
                    servers.delete(ctx.instanceId);
                    entry.server.closeIdleConnections();
                    await new Promise((resolve) => entry.server.close(() => resolve()));
                }
            },
        }),
    ] },
});
