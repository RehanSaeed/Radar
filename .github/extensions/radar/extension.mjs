import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { joinSession, createCanvas, CanvasError } from "@microsoft/copilot-sdk/extension";
import { azureAccessToken, createAvatarCache, createAzureAvatarFetch, readAvatarThreads } from "./avatars.mjs";
import { createAzureIdentity } from "./identity.mjs";
import { approvedIdentityRegistration } from "./identity-registration.mjs";
import { deliverChatRequest, deliverEstimateRequest, prepareEstimateRequest } from "./estimates.mjs";
import { prepareFixRequest, prepareFreshReviewRequest } from "./fixes.mjs";
import { prepareSummaryRequest, verifySummaryPrompt } from "./summaries.mjs";
import { createRequestScheduler } from "./requests.mjs";
import { readGithubActivity } from "./github.mjs";
import { dependencies } from "./dependencies.mjs";
import { createGithubProjectFetcher, discoverGithubPrs } from "./github-fetch.mjs";
import { createWorkItemFetcher } from "./work-fetch.mjs";
import { createConnectorCall, createConnectorDiagnostics } from "./connector.mjs";
import { createActivityReader, createProjectDiscoverer } from "./activity.mjs";
import { createGithubActivityCache } from "./github-cache.mjs";
import { createChatRequestGuard } from "./chat-requests.mjs";
import {
    createGithubReviewRequester,
    githubReviewTargetKey,
    prepareGithubReviewRequest,
} from "./github-review.mjs";
import { createProjectFetcher } from "./project-fetch.mjs";
import { createAutocompleteController } from "./autocomplete-controller.mjs";
import { prepareHumanReviewRequest } from "./review-request.mjs";
import { createCompletionController, createReadinessPolicyReader } from "./completion.mjs";
import { createPublishController } from "./publish-controller.mjs";
import { createGithubMergeController } from "./github-actions.mjs";
import { createSnapshotStore } from "./snapshot-store.mjs";
import { createRefreshController } from "./refresh-controller.mjs";
import { createSprintReader } from "./sprint.mjs";
import { adoIdentityKey, createAdoActivityCache, createAdoActivityReader } from "./ado-activity.mjs";
import { readAzureJson } from "./http.mjs";
import { startDashboardServer } from "./server.mjs";
import { createAvatarRequest } from "./avatar-request.mjs";
import { createPresenceRecorder } from "./presence.mjs";
import { validateConfig } from "./model.mjs";

const servers = new Map();
const dashboardServers = new Map();
const pending = new Map();
const typeIcons = new Map();
const mutatingDashboards = new Set();
const idSchema = { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$" };
const inputSchema = { type: "object", properties: { dashboardId: idSchema }, required: ["dashboardId"], additionalProperties: false };
let session;
let cachedAvatar;
let azureIdentity;
let identityChangedAt = 0;
const identity = () => azureIdentity ??= createAzureIdentity(join(session.workspacePath, "radar-dashboards", "microsoft-identity"), undefined, undefined, undefined, {
    onChange: () => {
        // Refreshes started before this point cannot save or serve cached evidence afterwards.
        identityChangedAt = Date.now();
        fetchAvatar = undefined;
    },
});
const azureCliToken = () => azureAccessToken(join(session.workspacePath, "radar-dashboards", "azure-auth"));
const acquireAzureToken = () => approvedIdentityRegistration
    ? identity().acquire(azureCliToken)
    : azureCliToken();
const signOutIdentity = async () => {
    if (mutatingDashboards.size || pending.size)
        throw new Error("Wait for the current refresh or PR update before signing out of Microsoft.");
    return identity().signOut();
};
let identityState;
const identityStatus = async () => {
    const status = await identity().status();
    if (identityState !== undefined && identityState !== status.state) fetchAvatar = undefined;
    identityState = status.state;
    return status;
};
const organizationBackoff = new Map();
const { load, save } = createSnapshotStore(filePath, () => join(session.workspacePath, "radar-dashboards"), organizationBackoff);
const remoteRequests = createRequestScheduler(organizationBackoff);
const avatarRequest = createAvatarRequest(remoteRequests);
const recordPresence = createPresenceRecorder(filePath, load, () => new CanvasError("unknown_pr", "This PR is not configured in the dashboard."));
const call = createConnectorCall((toolName, args) => session.rpc.mcp.callTool({ serverName: dependencies.azureDevops.serverName, toolName, arguments: args }), remoteRequests, message => session.log(message, { level: "warning" }));
const fetchWorkItems = createWorkItemFetcher(call, typeIcons);
const readPolicies = createReadinessPolicyReader(acquireAzureToken);
const fetchProject = createProjectFetcher(call, fetchWorkItems, (source, references) => readAvatarThreads(source, fetchAvatarSource, references), readPolicies);
const fetchReviewProject = createProjectFetcher(call, async () => []);
const setAutocomplete = createAutocompleteController(call, load, save, pending, mutatingDashboards);
const completion = createCompletionController(load, acquireAzureToken, pending, mutatingDashboards);
const callGithub = (toolName, args) => session.rpc.mcp.callTool({ serverName: dependencies.github.serverName, toolName, arguments: args });
const listGithub = () => session.rpc.mcp.listTools({ serverName: dependencies.github.serverName });
const githubMerge = createGithubMergeController(callGithub, listGithub, load, save, pending, mutatingDashboards);
const publish = createPublishController(
    async (serverName, toolName, args) => serverName === "github"
        ? callGithub(toolName, args)
        : { structuredContent: await call(toolName, args) },
    serverName => session.rpc.mcp.listTools({ serverName: serverName === "github" ? dependencies.github.serverName : dependencies.azureDevops.serverName }),
    load, save, pending, mutatingDashboards,
);
const executeNative = (name, args) => session.rpc.tools.execute({ name, arguments: args });
const inspectConnectors = createConnectorDiagnostics(serverName => session.rpc.mcp.listTools({ serverName }), dependencies);
const readActivity = createActivityReader(executeNative, () => session.sessionId);
const discoverProjects = createProjectDiscoverer(() => session.rpc.tools.getCurrentMetadata(), executeNative, () => session.sessionId, readActivity);
const fetchGithubProject = createGithubProjectFetcher((toolName, args) => session.rpc.mcp.callTool({ serverName: dependencies.github.serverName, toolName, arguments: args }));
const createAzureRead = () => {
    let token;
    return async (organization, path, body) => {
        if (!/^[a-z\d][a-z\d-]*$/i.test(organization))
            throw new Error("Invalid Azure DevOps organization.");
        const url = `https://dev.azure.com/${organization}${path}`;
        return remoteRequests.run(organization, async () => {
            if (!token || Number(token.expires_on) * 1000 < Date.now() + 60000)
                token = await acquireAzureToken();
            let continuationToken;
            const data = await readAzureJson(async (url, options) => {
                const response = await fetch(url, options);
                continuationToken = response.headers.get("x-ms-continuationtoken") || undefined;
                const retryAfter = response.headers.get("retry-after");
                remoteRequests.observe(organization, {
                    isError: !response.ok,
                    ...(retryAfter && { headers: { "retry-after": retryAfter } }),
                    ...(response.status === 429 && { content: [{ type: "text", text: "HTTP 429" }] }),
                });
                return response;
            }, token.accessToken, url, body === undefined ? {} : {
                method: "POST",
                body: JSON.stringify(body),
            });
            return { data, continuationToken };
        });
    };
};
const readSprints = (source, errors) => {
    const read = createAzureRead();
    return createSprintReader(async (...args) => (await read(...args)).data)(source, errors);
};
const refreshController = createRefreshController(load, save, fetchProject, discoverProjects, pending, mutatingDashboards, organizationBackoff, {
    sessionPrs: (source, items) => discoverGithubPrs(source, items, session.sessionId),
    fetchProject: fetchGithubProject,
}, discoverProjects.data, inspectConnectors, readSprints, () => identityChangedAt);
const githubActivity = createGithubActivityCache(filePath, () => session.workspacePath, load, readGithubActivity);
const adoActivity = createAdoActivityCache(filePath, load,
    config => createAdoActivityReader(createAzureRead())(config),
    config => adoIdentityKey(createAzureRead(), config));
const guardEstimateRequest = createChatRequestGuard("estimate");
const guardFixRequest = createChatRequestGuard("fix");
const guardReviewRequest = createChatRequestGuard("review");
const guardSummaryRequest = createChatRequestGuard("summary");
const githubReviewRequester = createGithubReviewRequester(
    (toolName, args) =>
        session.rpc.mcp.callTool({
            serverName: dependencies.github.serverName,
            toolName,
            arguments: args,
        }),
    () => session.rpc.mcp.listTools({ serverName: dependencies.github.serverName }),
);
const refresh = async (dashboardId, manual = false) => {
    const data = await refreshController(dashboardId, manual);
    if (manual) {
        const targets = data.rows
            .filter(
                row =>
                    row.scope?.provider === "github" &&
                    row.scope.account &&
                    !row.stale &&
                    row.status !== "Unavailable",
            )
            .map(row =>
                githubReviewTargetKey(
                    {
                        account: row.scope.account,
                        organization: row.scope.organization,
                        repository: row.scope.repository,
                    },
                    row.url,
                ),
            );
        githubReviewRequester.reset(targets);
    }
    return data;
};
let fetchAvatar;

function fetchAvatarSource(source, options) {
    fetchAvatar ??= createAzureAvatarFetch(acquireAzureToken);
    return avatarRequest(source, async organization => {
        const response = await fetchAvatar(source, options);
        if (organization) remoteRequests.observe(organization, { headers: Object.fromEntries(response.headers), content: response.status === 429 ? [{ type: "text", text: "Avatar source rate limited (429)." }] : [] });
        return response;
    });
}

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

async function requestGithubReview(dashboardId, input) {
    if (pending.has(dashboardId) || mutatingDashboards.has(dashboardId))
        throw new Error(
            "Wait for the current refresh or PR update before requesting a review.",
        );
    mutatingDashboards.add(dashboardId);
    try {
        const snapshot = await load(dashboardId);
        const prepared = prepareGithubReviewRequest(snapshot, input);
        return await githubReviewRequester(prepared.source, prepared.request);
    } finally {
        mutatingDashboards.delete(dashboardId);
    }
}

async function requestSummary(dashboardId, input) {
    return guardSummaryRequest(input, async (requestInput, markAttempted) => {
        const metadata = await session.rpc.tools.getCurrentMetadata();
        if (!metadata.tools?.some(tool => tool.name === "send_session_message")) throw new Error("This Copilot host does not expose chat messaging.");
        const snapshot = await load(dashboardId);
        snapshot.groups = await discoverProjects();
        const request = prepareSummaryRequest(snapshot, requestInput.chatUrl);
        verifySummaryPrompt(request.message, requestInput.expectedPrompt);
        markAttempted();
        return await deliverChatRequest(request, args => session.rpc.tools.execute({ name: "send_session_message", arguments: args }));
    });
}

async function requestFix(dashboardId, input) {
    return guardFixRequest(input, async (requestInput, markAttempted) => {
        const metadata = await session.rpc.tools.getCurrentMetadata();
        if (!metadata.tools?.some(tool => tool.name === "send_session_message")) throw new Error("This Copilot host does not expose chat messaging.");
        const snapshot = await load(dashboardId);
        snapshot.groups = await discoverProjects();
        const request = requestInput.kind === "review"
            ? await prepareFreshReviewRequest(snapshot, requestInput, fetchReviewProject)
            : prepareFixRequest(snapshot, requestInput);
        markAttempted();
        return await deliverChatRequest(request, args => session.rpc.tools.execute({ name: "send_session_message", arguments: args }));
    });
}

async function requestHumanReview(dashboardId, input) {
    return guardReviewRequest(input, async (requestInput, markAttempted) => {
        const metadata = await session.rpc.tools.getCurrentMetadata();
        if (!metadata.tools?.some(tool => tool.name === "send_session_message")) throw new Error("This Copilot host does not expose chat messaging.");
        const snapshot = await load(dashboardId);
        snapshot.groups = await discoverProjects();
        const request = prepareHumanReviewRequest(snapshot, requestInput);
        markAttempted();
        return await deliverChatRequest(request, args => session.rpc.tools.execute({ name: "send_session_message", arguments: args }));
    });
}

async function startServer(dashboardId) {
    cachedAvatar ??= createAvatarCache(join(session.workspacePath, "radar-dashboards", "avatar-cache"), fetchAvatarSource);
    const html = await readFile(new URL("./web/index.html", import.meta.url), "utf8");
    const metadata = await session.rpc.tools.getCurrentMetadata();
    const estimateMessagingAvailable = metadata.tools?.some(tool => tool.name === "send_session_message") === true;
    let githubReviewAvailable = false;
    try {
        githubReviewAvailable = await githubReviewRequester.available();
    } catch (error) {
        session.log(
            "GitHub Copilot review action unavailable: " +
                (error instanceof Error ? error.message : String(error)),
            { level: "warning" },
        );
    }
    return startDashboardServer({
        dashboardId, html, estimateMessagingAvailable, githubReviewAvailable,
        syntheticPreview: process.env.RADAR_SYNTHETIC_PREVIEW === "true", filePath,
        directory: () => join(session.workspacePath, "radar-dashboards"),
        load, refresh, githubActivity, adoActivity, readActivity, setAutocomplete, completion, githubMerge, publish,
        requestEstimates, requestFix, requestSummary, requestGithubReview, requestHumanReview,
        avatarRequest: source => avatarRequest(source, () => undefined),
        cachedAvatar, pending,
        identity: {
            status: identityStatus,
            begin: () => identity().begin(),
            cancel: () => identity().cancel(),
            signOut: signOutIdentity,
        },
    });
}

function dashboardServer(dashboardId) {
    let starting = dashboardServers.get(dashboardId);
    if (!starting) {
        starting = startServer(dashboardId);
        dashboardServers.set(dashboardId, starting);
        starting.catch(() => {
            if (dashboardServers.get(dashboardId) === starting)
                dashboardServers.delete(dashboardId);
        });
    }
    return starting;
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
                    name: "get_dependencies",
                    description: "Inspect live MCP tool availability and list prerequisites. Tool availability does not verify authentication or repository access; users must install and connect servers separately.",
                    handler: async () => ({ ...dependencies, diagnostics: await inspectConnectors(Object.keys(dependencies)) }),
                },
                {
                    name: "record_presence",
                    description: "Save a Proof of Presence verdict actually observed in this user's signed-in ADO PR page. Does not authenticate, attest presence, or change the PR.",
                    inputSchema: { type: "object", properties: { url: { type: "string" }, status: { enum: ["required", "verified"] }, text: { type: "string", minLength: 1, maxLength: 500 } }, required: ["url", "status", "text"], additionalProperties: false },
                    handler: async ctx => {
                        const entry = servers.get(ctx.instanceId);
                        if (!entry) throw new CanvasError("not_open", "Open the canvas first.");
                        return recordPresence(entry.dashboardId, ctx.input);
                    },
                },
                {
                    name: "discover_projects",
                    description: "Discover this user's Copilot coordination groups and chats using native app relationships, not repository IDs.",
                    handler: discoverProjects,
                },
                {
                    name: "configure",
                    description: "Replace this dashboard's configuration. Read get_snapshot first and preserve existing selections unless asked to replace them. Azure DevOps source: {title, organization, project, repository, prs:[{id, sessions:[{id, name, url}]}], workItemIds:[]}. GitHub source: {title, provider:'github', account, organization, repository, prs:[], workItemIds:[]}; select the GitHub MCP account explicitly. Use {title, projects:[...]} for multiple sources, then refresh.",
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
                    description: "Refresh selected Azure DevOps and GitHub sources through their connected MCP servers.",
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
                    entry = await dashboardServer(ctx.input.dashboardId);
                    servers.set(ctx.instanceId, entry);
                }
                return { title: "Radar", url: entry.url };
            },
            onClose: async (ctx) => {
                // A renderer close may overlap a reopen using the same URL.
                // The session owns one listener per dashboard, not per view.
                servers.delete(ctx.instanceId);
            },
        }),
    ] },
});
