import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { joinSession, createCanvas, CanvasError } from "@microsoft/copilot-sdk/extension";
import { createAvatarCache, createAzureAvatarFetch } from "./avatars.mjs";
import { deliverChatRequest, deliverEstimateRequest, prepareEstimateRequest } from "./estimates.mjs";
import { prepareFixRequest } from "./fixes.mjs";
import { createRequestScheduler } from "./requests.mjs";
import { readGithubActivity } from "./github.mjs";
import { createWorkItemFetcher } from "./work-fetch.mjs";
import { createConnectorCall } from "./connector.mjs";
import { createActivityReader, createProjectDiscoverer } from "./activity.mjs";
import { createGithubActivityCache } from "./github-cache.mjs";
import { createChatRequestGuard } from "./chat-requests.mjs";
import { writeJsonAtomically } from "./persistence.mjs";
import { createProjectFetcher } from "./project-fetch.mjs";
import { createAutocompleteController } from "./autocomplete-controller.mjs";
import { createSnapshotStore } from "./snapshot-store.mjs";
import { createRefreshController } from "./refresh-controller.mjs";
import { startDashboardServer } from "./server.mjs";
import { validateConfig } from "./model.mjs";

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
const refresh = createRefreshController(load, save, fetchProject, discoverProjects, pending, mutatingDashboards, organizationBackoff);
const githubActivity = createGithubActivityCache(filePath, () => session.workspacePath, load, readGithubActivity);
const guardEstimateRequest = createChatRequestGuard("estimate");
const guardFixRequest = createChatRequestGuard("fix");
let fetchAvatar;

function filePath(id) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) throw new CanvasError("invalid_dashboard_id", "Invalid dashboard ID.");
    if (!session.workspacePath) throw new CanvasError("workspace_unavailable", "The runtime did not provide an artifact workspace.");
    return join(session.workspacePath, "radar-dashboards", id + ".json");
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
    const html = await readFile(new URL("./web/index.html", import.meta.url), "utf8");
    const metadata = await session.rpc.tools.getCurrentMetadata();
    const estimateMessagingAvailable = metadata.tools?.some(tool => tool.name === "send_session_message") === true;
    return startDashboardServer({
        dashboardId, html, estimateMessagingAvailable, filePath,
        directory: () => join(session.workspacePath, "radar-dashboards"),
        load, refresh, githubActivity, readActivity, setAutocomplete,
        requestEstimates, requestFix,
        avatarRequest: source => avatarRequest(source, () => undefined),
        cachedAvatar, pending,
    });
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
