import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import { joinSession, createCanvas, CanvasError } from "@microsoft/copilot-sdk/extension";
import { avatarUrl, createAvatarCache, createAzureAvatarFetch } from "./avatars.mjs";
import { deliverChatRequest, deliverEstimateRequest, prepareEstimateRequest } from "./estimates.mjs";
import { prepareFixRequest } from "./fixes.mjs";
import { createRequestScheduler } from "./requests.mjs";
import { readGithubActivity } from "./github.mjs";
import { dependencies } from "./dependencies.mjs";
import { createGithubReader, githubPendingRow, githubPrRow, githubSessionPrs } from "./github-pr.mjs";
import { changeAutocomplete, chatActivity, columns, classify, commentAuthors, connectionInterrupted, dashboardGroups, evidenceDetails, groupSessions, light, parseNativeResult, parseNativeValue, parseResult, prUrl, refreshInterval, refreshSelection, retainChecks, retainWorkItems, retryInterruptedRead, reviewApprovalColor, reviewParticipants, validateConfig, workItemRecord } from "./model.mjs";

const servers = new Map();
const pending = new Map();
const typeIcons = new Map();
const mutations = new Set();
const mutatingDashboards = new Set();
const estimateAttempts = new Set();
const estimateChatsPending = new Set();
const fixAttempts = new Set();
const fixChatsPending = new Set();
const idSchema = { type: "string", pattern: "^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$" };
const inputSchema = { type: "object", properties: { dashboardId: idSchema }, required: ["dashboardId"], additionalProperties: false };
let session;
let activityPending, activityCache;
let cachedAvatar;
let githubPending;
const organizationBackoff = new Map();
const remoteRequests = createRequestScheduler(organizationBackoff);
let fetchAvatar;

function filePath(id) {
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) throw new CanvasError("invalid_dashboard_id", "Invalid dashboard ID.");
    if (!session.workspacePath) throw new CanvasError("workspace_unavailable", "The runtime did not provide an artifact workspace.");
    return join(session.workspacePath, "radar-dashboards", id + ".json");
}

async function load(id) {
    try {
        const data = JSON.parse(await readFile(filePath(id), "utf8"));
        data.groups = dashboardGroups(data);
        if (data.rows?.some(row => row.status === "Unavailable" || row.stale)) {
            try {
                const backup = JSON.parse(await readFile(filePath(id) + ".last-known.json", "utf8"));
                for (const row of data.rows) {
                    if (row.status !== "Unavailable" && !row.stale) continue;
                    const last = backup.rows?.find(item => item.url === row.url && (row.scope?.provider !== "github" || item.scope?.provider === "github" && item.scope.account?.toLowerCase() === row.scope.account?.toLowerCase()));
                    if (!last) continue;
                    const checks = retainChecks(row.checks, last.checks, columns.map(([key]) => key), last.observedAt || backup.updatedAt, last.head);
                    Object.assign(row, last, { checks, sessions: row.sessions, lastAttemptedAt: row.lastAttemptedAt, stale: true, refreshError: row.refreshError || "Latest PR read failed; showing last-known data." });
                }
            } catch (error) { if (error.code !== "ENOENT") throw error; }
        }
        if (!data.workItems?.length || data.rows?.some(row => row.status === "Unavailable")) {
            try {
                const backup = JSON.parse(await readFile(filePath(id) + ".metadata.json", "utf8"));
                for (const row of data.rows || []) {
                    if (row.status !== "Unavailable") continue;
                    const last = backup.rows?.find(item => item.url === row.url && (row.scope?.provider !== "github" || item.scope?.provider === "github" && item.scope.account?.toLowerCase() === row.scope.account?.toLowerCase()));
                    if (last) {
                        row.title = last.title;
                        if (!row.workItemIds?.length) row.workItemIds = last.workItemIds || [];
                        row.stale = true;
                    }
                }
                if (backup.workItems?.length) {
                    const sources = data.config?.projects || (data.config ? [data.config] : []);
                    const recovered = backup.workItems.filter(item => sources.some(source => {
                        if (source.provider === "github" || source.organization?.toLowerCase() !== item.scope?.organization?.toLowerCase()) return false;
                        const ids = [...(source.workItemIds || []), ...(data.rows || []).filter(row => row.scope?.organization?.toLowerCase() === source.organization?.toLowerCase()).flatMap(row => row.workItemIds || [])];
                        return ids.includes(item.id);
                    })).map(item => ({ ...item, stale: true, observedAt: item.observedAt || backup.updatedAt }));
                    if (!data.workItems?.length) data.workItems = recovered;
                    if (recovered.length) data.errors = [...new Set([...(data.errors || []), "Latest work-item read failed; showing clearly marked last-known metadata until Azure DevOps recovers."])];
                }
            } catch (error) { if (error.code !== "ENOENT") throw error; }
        }
        try {
            const cooldown = JSON.parse(await readFile(filePath(id) + ".cooldown.json", "utf8"));
            data.nextRefreshAt = Math.max(data.nextRefreshAt || 0, cooldown.until || 0);
            if (data.nextRefreshAt > Date.now()) for (const project of data.config?.projects || [data.config]) {
                if (project?.provider !== "github" && project?.organization) {
                    const key = project.organization.toLowerCase();
                    organizationBackoff.set(key, Math.max(organizationBackoff.get(key) || 0, data.nextRefreshAt));
                }
            }
        } catch (error) { if (error.code !== "ENOENT") throw error; }
        for (const row of data.rows || []) {
            if (row.checks?.build?.text) row.checks.build.text = row.checks.build.text.replace(/failed \/ canceled/g, "unsuccessful");
            const check = row.checks?.reviewers;
            if (!check) continue;
            const count = check.text?.match(/^(\d+) required approvals? remaining/);
            if (count || check.text === "Required approval count unavailable") check.color = reviewApprovalColor(count ? Number(count[1]) : null, check.blockingCount > 0 || /changes requested/.test(check.text));
        }
        try {
            const observations = JSON.parse(await readFile(filePath(id) + ".presence.json", "utf8"));
            for (const row of data.rows || []) {
                const observation = observations[row.url];
                if (!observation) continue;
                row.checks.presence = {
                    ...light(observation.status === "required" ? "red" : "green", observation.status === "required" ? "Required" : "Verified", "Observed in the signed-in Azure DevOps PR page at " + observation.observedAt + ". " + observation.text, row.url),
                    observedAt: observation.observedAt,
                    stale: Date.now() - Date.parse(observation.observedAt) > 600000,
                };
            }
        } catch (error) { if (error.code !== "ENOENT") throw error; }
        try {
            const preferences = JSON.parse(await readFile(filePath(id) + ".preferences.json", "utf8"));
            data.autoRefreshEnabled = preferences.autoRefreshEnabled !== false;
        } catch (error) { if (error.code !== "ENOENT") throw error; }
        try { data.githubActivity = JSON.parse(await readFile(filePath(id) + ".github-activity.json", "utf8")); }
        catch (error) { if (error.code !== "ENOENT") throw error; }
        return data;
    }
    catch (error) {
        if (error.code === "ENOENT") return { config: null, rows: [], workItems: [], errors: [], updatedAt: null };
        throw error;
    }
}

async function save(id, data) {
    const path = filePath(id);
    await mkdir(join(session.workspacePath, "radar-dashboards"), { recursive: true });
    const temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
    await writeFile(temporary, JSON.stringify(data, null, 2), "utf8");
    await rename(temporary, path);
    if (data.rows?.some(row => !row.stale && row.status !== "Unavailable")) {
        const backup = path + ".last-known.json", tempBackup = backup + "." + randomBytes(6).toString("hex") + ".tmp";
        let last = { rows: [] };
        try { last = JSON.parse(await readFile(backup, "utf8")); }
        catch (error) { if (error.code !== "ENOENT") throw error; }
        const rows = new Map((last.rows || []).map(row => [row.url, row]));
        for (const row of data.rows) if (!row.stale && row.status !== "Unavailable") rows.set(row.url, row);
        await writeFile(tempBackup, JSON.stringify({ rows: [...rows.values()], updatedAt: data.updatedAt }), "utf8");
        await rename(tempBackup, backup);
    }
    if (data.workItems?.length) {
        const backup = path + ".metadata.json", tempBackup = backup + "." + randomBytes(6).toString("hex") + ".tmp";
        await writeFile(tempBackup, JSON.stringify({ workItems: data.workItems, rows: data.rows, updatedAt: data.updatedAt }), "utf8");
        await rename(tempBackup, backup);
    }
    if (data.nextRefreshAt > Date.now()) {
        const cooldown = path + ".cooldown.json", temporaryCooldown = cooldown + "." + randomBytes(6).toString("hex") + ".tmp";
        await writeFile(temporaryCooldown, JSON.stringify({ until: data.nextRefreshAt }), "utf8");
        await rename(temporaryCooldown, cooldown);
    }
}

async function call(toolName, args) {
    const invoke = () => remoteRequests.run(args.orgName, async () => {
        let result;
        try { result = await session.rpc.mcp.callTool({ serverName: dependencies.azureDevops.serverName, toolName, arguments: args }); }
        catch (error) {
            remoteRequests.observe(args.orgName, { isError: true, headers: error?.headers || error?._meta?.headers, content: [{ type: "text", text: error?.message || String(error) }] });
            throw error;
        }
        remoteRequests.observe(args.orgName, result);
        return parseResult(result);
    });
    const readOnly = toolName === "repo_pull_request" && args.action === "get"
        || toolName === "repo_pull_request_thread" && args.action === "list"
        || toolName === "pipelines_build" && args.action === "list"
        || toolName === "wit_work_item" && ["get_batch", "get_type"].includes(args.action);
    return readOnly ? retryInterruptedRead(invoke, error => session.log(`Retrying interrupted Azure DevOps read ${toolName}: ${error.message}`, { level: "warning" })) : invoke();
}

async function readActivity() {
    if (activityPending) return activityPending;
    if (activityCache && Date.now() - Date.parse(activityCache.observedAt) < 1500) return activityCache;
    activityPending = (async () => {
        const status = parseNativeValue(await session.rpc.tools.execute({ name: "get_sessions_status", arguments: {} }));
        if (!Array.isArray(status.sessions)) throw new Error("Copilot returned an unexpected activity response.");
        activityCache = { observedAt: new Date().toISOString(), sessions: status.sessions.filter(x => x.id !== session.sessionId).map(entry => ({ id: entry.id, ...chatActivity(entry) })) };
        return activityCache;
    })();
    try { return await activityPending; } finally { activityPending = undefined; }
}

async function githubActivity(id) {
    if (githubPending) return githubPending;
    githubPending = (async () => {
        const path = filePath(id) + ".github-activity.json";
        const previous = (await load(id)).githubActivity;
        if (previous && Date.now() - Date.parse(previous.observedAt) < 3600000) return previous;
        const current = await readGithubActivity();
        const temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
        await mkdir(join(session.workspacePath, "radar-dashboards"), { recursive: true });
        await writeFile(temporary, JSON.stringify(current), "utf8");
        await rename(temporary, path);
        return current;
    })();
    try { return await githubPending; }
    finally { githubPending = undefined; }
}

async function fetchWorkItems(config, ids, previous, errors) {
    let workItems = [];
    if (ids.length) {
        try {
            const result = await call("wit_work_item", { orgName: config.organization, action: "get_batch", ids, fields: ["System.Id", "System.Title", "System.State", "System.WorkItemType", "System.TeamProject", "System.AssignedTo", "System.AreaPath", "System.IterationPath", "System.ChangedDate", "Microsoft.VSTS.Common.Priority", "Microsoft.VSTS.Common.Severity", "Microsoft.VSTS.Scheduling.RemainingWork", "Microsoft.VSTS.Scheduling.CompletedWork", "Microsoft.VSTS.Scheduling.OriginalEstimate"] });
            if (!Array.isArray(result)) throw new Error("Unexpected work item response.");
            workItems = result.map(x => ({ ...workItemRecord(x, config.organization), observedAt: new Date().toISOString(), stale: false }));
            for (const item of workItems) if (item.remainingWorkState === "invalid estimate") errors.push(`Work item #${item.id}: invalid Remaining Work value; excluded from totals.`);
            const attemptedTypes = new Set();
            for (const item of workItems) {
                const record = result.find(x => x.id === item.id);
                const project = record.fields["System.TeamProject"];
                const key = `${config.organization}/${project}/${item.type}`;
                const last = previous.workItems?.find(x => x.url === item.url && x.type === item.type);
                if (!typeIcons.has(key) && last?.iconUrl) typeIcons.set(key, { url: last.iconUrl, color: last.typeColor });
                if (!typeIcons.has(key) && !attemptedTypes.has(key)) {
                    attemptedTypes.add(key);
                    try {
                        const type = await call("wit_work_item", { orgName: config.organization, project, action: "get_type", workItemType: item.type });
                        if (!type.icon?.url) throw new Error("Work item type returned no icon URL.");
                        typeIcons.set(key, { url: type.icon.url, color: type.color });
                    } catch (error) {
                        errors.push(`${item.type} icon: ${error.message}`);
                    }
                }
                const icon = typeIcons.get(key);
                item.iconUrl = icon?.url || last?.iconUrl;
                item.typeColor = icon?.color || last?.typeColor;
            }
            const missing = ids.filter(id => !workItems.some(x => x.id === id));
            if (missing.length) errors.push(`Work items not returned: ${missing.join(", ")}.`);
        } catch (error) { errors.push(`Work items: ${error.message}`); }
    }
    const oldItems = (previous.workItems || []).filter(item => item.scope?.organization?.toLowerCase() === config.organization?.toLowerCase());
    return retainWorkItems(workItems, oldItems, ids, previous.updatedAt);
}

async function fetchProject(config, previous, selection) {
        const common = { orgName: config.organization, project: config.project };
        const errors = [];
        const rows = [];
        const configuredUrls = new Set(config.prs.map(options => prUrl(config, options.id)));
        const knownIds = [...new Set([...config.workItemIds, ...(previous.rows || []).filter(row => configuredUrls.has(row.url)).flatMap(row => row.workItemIds || [])])];
        const workItems = selection.refreshWorkItems ? await fetchWorkItems(config, knownIds, previous, errors) : (previous.workItems || []).filter(item => knownIds.includes(item.id) && item.scope?.organization?.toLowerCase() === config.organization.toLowerCase() && item.scope?.project?.toLowerCase() === config.project.toLowerCase());
        // Bound connector concurrency; every invocation still uses runtime permission checks.
        for (let offset = 0; offset < config.prs.length; offset += 3) {
            const batch = await Promise.all(config.prs.slice(offset, offset + 3).map(async options => {
                const url = prUrl(config, options.id);
                const last = previous.rows?.find(x => x.url === url);
                if (!selection.urls.has(url)) return last ? { ...last, sessions: options.sessions || [] } : {
                    id: options.id, url, title: "Awaiting first PR read", status: "Unavailable", sessions: options.sessions || [], workItemIds: [],
                    checks: Object.fromEntries(columns.map(([key]) => [key, light("gray", "Unknown", "This PR is waiting for its scheduled first read.")])),
                };
                const lastAttemptedAt = new Date().toISOString();
                try {
                    const pr = await call("repo_pull_request", { ...common, action: "get", repositoryId: config.repository, pullRequestId: options.id, includeWorkItemRefs: true });
                    if (pr.pullRequestId !== options.id) throw new Error("Connector returned an unexpected PR.");
                    const [threadResult, buildResult] = await Promise.allSettled([
                        (async () => {
                            const all = [];
                            for (let skip = 0; ; skip += 100) {
                                const page = await call("repo_pull_request_thread", { ...common, action: "list", repositoryId: config.repository, pullRequestId: options.id, skip, top: 100 });
                                if (!Array.isArray(page)) throw new Error("Unexpected thread response.");
                                all.push(...page);
                                if (page.length < 100) return all;
                                if (skip >= 1900) throw new Error("Comment results exceed the dashboard's pagination limit.");
                            }
                        })(),
                        call("pipelines_build", { ...common, action: "list", branchName: `refs/pull/${options.id}/merge`, top: 100, queryOrder: "QueueTimeDescending" }),
                    ]);
                    for (const [name, result] of [["Comments", threadResult], ["Builds", buildResult]]) {
                        if (result.status === "rejected") errors.push(`PR #${options.id} ${name}: ${result.reason.message}`);
                    }
                    let checks = classify(pr, threadResult.status === "fulfilled" ? threadResult.value : null, buildResult.status === "fulfilled" ? buildResult.value : null, options, url);
                    const failedKeys = [...(threadResult.status === "rejected" ? ["comments"] : []), ...(buildResult.status === "rejected" ? ["build"] : [])];
                    checks = retainChecks(checks, last?.checks, failedKeys, last?.observedAt || previous.updatedAt, last?.head);
                    const threads = threadResult.status === "fulfilled" ? threadResult.value : null;
                    const builds = buildResult.status === "fulfilled" ? buildResult.value : null;
                    const evidence = evidenceDetails(pr, threads, builds, config, url);
                    evidence.events = [...new Map([...(last?.evidence?.events || []), ...evidence.events].map(event => [event.id, event])).values()];
                    if (threads === null && last?.evidence?.threads) evidence.threads = last.evidence.threads;
                    if (builds === null && last?.evidence) {
                        evidence.builds = last.evidence.builds;
                        evidence.mergeRevision = last.evidence.mergeRevision;
                    }
                    return { id: options.id, title: pr.title, url, status: pr.isDraft ? "Draft" : pr.status, mergeStatus: pr.mergeStatus, head: pr.lastMergeSourceCommit?.commitId, lastAttemptedAt, observedAt: new Date().toISOString(), workItemIds: (pr.workItemRefs || []).map(x => Number(x.id)), sessions: options.sessions || [], reviewers: reviewParticipants(pr), commentAuthors: threads === null ? last?.commentAuthors : commentAuthors(pr, threads), evidence, checks };
                } catch (error) {
                    errors.push(`PR #${options.id}: ${error.message}`);
                    const unknown = Object.fromEntries(columns.map(([key]) => [key, light("gray", "Unknown", error.message)]));
                    return { ...last, id: options.id, title: last?.title || "Unable to read PR", url, lastAttemptedAt, status: last?.status || "Unavailable", stale: true, refreshError: error.message, workItemIds: last?.workItemIds || [], sessions: options.sessions || [], evidence: last?.evidence ? { ...last.evidence, activityPartial: true } : undefined, checks: retainChecks(unknown, last?.checks, columns.map(([key]) => key), last?.observedAt || previous.updatedAt, last?.head) };
                }
            }));
            rows.push(...batch);
        }
        const ids = [...new Set([...config.workItemIds, ...rows.flatMap(x => x.workItemIds)])];
        const newIds = ids.filter(id => !knownIds.includes(id));
        if (newIds.length) workItems.push(...await fetchWorkItems(config, newIds, previous, errors));
        const scope = { organization: config.organization, project: config.project, repository: config.repository };
        return { rows: rows.map(row => ({ ...row, scope })), workItems: workItems.filter(item => ids.includes(item.id)).map(item => ({ ...item, scope })), errors };
}

async function discoverProjectData() {
    const metadata = await session.rpc.tools.getCurrentMetadata();
    if (!metadata.tools?.some(x => x.name === "list_sessions_and_chats")) throw new Error("This Copilot host does not expose session discovery. Configure chat links explicitly.");
    const result = await session.rpc.tools.execute({ name: "list_sessions_and_chats", arguments: {} });
    const items = parseNativeResult(result);
    const groups = groupSessions(items, session.sessionId);
    if (metadata.tools.some(x => x.name === "get_sessions_status")) {
        const status = await readActivity();
        for (const group of groups) for (const chat of group.chats) {
            const entry = status.sessions.find(x => x.id === chat.id);
            Object.assign(chat, entry || chatActivity(null));
        }
    }
    return { groups, items };
}

async function fetchGithubProject(config, previous, selection, cooldowns, clients) {
    const errors = [], rows = [];
    const account = config.account.toLowerCase();
    let reader, failure;
    for (const options of config.prs) {
        const url = prUrl(config, options.id);
        const last = previous.rows?.find(row => row.url.toLowerCase() === url.toLowerCase() && row.scope?.provider === "github" && row.scope?.account?.toLowerCase() === account);
        if (!selection.urls.has(url)) {
            const waiting = githubPendingRow(config, options, "Awaiting first PR read");
            rows.push(last ? { ...last, sessions: options.sessions } : waiting);
            continue;
        }
        try {
            if (cooldowns[account] > Date.now()) throw new Error(`GitHub cooldown for selected account ${config.account} until ${new Date(cooldowns[account]).toISOString()}.`);
            if (failure) throw failure;
            if (!reader) reader = await createGithubReader(config, { clients, call: (toolName, args) => session.rpc.mcp.callTool({ serverName: dependencies.github.serverName, toolName, arguments: args }), onCooldown: until => { cooldowns[account] = Math.max(cooldowns[account] || 0, until); } });
            if (cooldowns[account] > Date.now()) throw new Error(`GitHub cooldown for selected account ${config.account} until ${new Date(cooldowns[account]).toISOString()}.`);
            const pr = await reader(options.id);
            rows.push({ ...githubPrRow(config, options, pr), lastAttemptedAt: new Date().toISOString() });
        } catch (error) {
            if (!reader || error.retryAt) failure = error;
            if (error.retryAt) cooldowns[account] = Math.max(cooldowns[account] || 0, error.retryAt);
            errors.push(`GitHub PR #${options.id}: ${error.message}`);
            const unknown = githubPendingRow(config, options, "Unable to read PR");
            rows.push({ ...(last || unknown), sessions: options.sessions, status: last?.status || "Unavailable", stale: true, refreshError: error.message, lastAttemptedAt: new Date().toISOString(), checks: Object.fromEntries(columns.map(([key]) => [key, { ...(last?.checks?.[key] || unknown.checks[key]), stale: true }])) });
        }
    }
    return { rows, workItems: [], errors };
}

async function refresh(id, manual = false) {
    if (pending.has(id)) return pending.get(id);
    if (mutatingDashboards.has(id)) return load(id);
    const job = (async () => {
        const old = await load(id);
        const config = validateConfig(old.config || { title: "Radar", prs: [], workItemIds: [] });
        if (old.nextRefreshAt > Date.now()) {
            for (const project of config.projects || [config]) if (project.provider !== "github" && project.organization) organizationBackoff.set(project.organization.toLowerCase(), old.nextRefreshAt);
            return { ...old, errors: [...new Set([...(old.errors || []), "Azure DevOps requested a cooldown; cached records remain visible until " + new Date(old.nextRefreshAt).toLocaleTimeString() + "."])] };
        }
        if (!manual && old.autoRefreshEnabled === false) return old;
        const cacheInterval = manual ? 60000 : refreshInterval;
        if (old.updatedAt && Date.now() - Date.parse(old.updatedAt) < cacheInterval) return old;
        const startedAt = new Date().toISOString();
        const rows = [], workItems = [], errors = [];
        let groups = old.groups || [], items;
        try { ({ groups, items } = await discoverProjectData()); }
        catch (error) { errors.push(`Copilot group discovery: ${error.message}`); }
        const cooldowns = { ...(old.githubCooldowns || {}) }, clients = new Map();
        const projects = (config.projects || [config]).map(project => {
            if (project.provider !== "github") return project;
            if (!items) {
                const prs = (old.rows || []).filter(row => row.scope?.provider === "github" && row.scope.account?.toLowerCase() === project.account.toLowerCase() && row.scope.organization?.toLowerCase() === project.organization.toLowerCase() && row.scope.repository?.toLowerCase() === project.repository.toLowerCase()).map(row => ({ id: row.id, sessions: row.sessions || [] }));
                return { ...project, prs, discoveryFailed: true };
            }
            const prs = githubSessionPrs(project, items, session.sessionId);
            if (prs.length > 30) {
                errors.push(`GitHub ${project.organization}/${project.repository}: more than 30 linked PRs; narrow the selected scope.`);
                return { ...project, prs: [] };
            }
            return { ...project, prs };
        });
        const selection = refreshSelection({ projects }, old, manual);
        for (const project of projects) {
            const data = project.provider === "github"
                ? project.discoveryFailed
                    ? { rows: (old.rows || []).filter(row => row.scope?.provider === "github" && row.scope.account?.toLowerCase() === project.account.toLowerCase() && project.prs.some(pr => prUrl(project, pr.id) === row.url)).map(row => ({ ...row, stale: true, refreshError: "Copilot discovery failed; associations are last-known." })), workItems: [], errors: [] }
                    : await fetchGithubProject(project, old, selection, cooldowns, clients)
                : await fetchProject(project, old, selection);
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
        const nextRefreshAt = Math.max(0, ...projects.filter(project => project.provider !== "github").map(project => organizationBackoff.get(project.organization?.toLowerCase()) || 0));
        const workItemsAttemptedAt = selection.refreshWorkItems ? startedAt : old.workItemsAttemptedAt || old.updatedAt || startedAt;
        const data = { config, groups, rows: uniqueRows, workItems: uniqueItems, errors, startedAt, updatedAt: new Date().toISOString(), nextRefreshAt, githubCooldowns: cooldowns, workItemsAttemptedAt };
        await save(id, data);
        return load(id);
    })();
    pending.set(id, job);
    try { return await job; } finally { pending.delete(id); }
}

async function setAutocomplete(dashboardId, input) {
    if (!input || typeof input.url !== "string" || typeof input.enabled !== "boolean" || typeof input.expectedEnabled !== "boolean" || typeof input.expectedHead !== "string") throw new Error("Invalid auto-complete request.");
    if (mutations.has(input.url)) throw new Error("An auto-complete update is already pending for this PR. Do not retry until its result is known.");
    if (mutatingDashboards.has(dashboardId)) throw new Error("Another PR setting is being updated. Wait for its result.");
    mutations.add(input.url);
    mutatingDashboards.add(dashboardId);
    try {
        if (pending.has(dashboardId)) await pending.get(dashboardId);
        const snapshot = await load(dashboardId);
        const row = snapshot.rows.find(x => x.url === input.url);
        if (!row?.scope) throw new Error("This PR is not part of the configured dashboard.");
        if (row.scope.provider === "github") throw new Error("Change GitHub auto-merge on GitHub.");
        const scope = row.scope;
        const read = () => call("repo_pull_request", { action: "get", orgName: scope.organization, project: scope.project, repositoryId: scope.repository, pullRequestId: row.id });
        const verified = await changeAutocomplete(row, input, read, args => call("repo_pull_request_write", args));
        // Reload after the write so a simultaneous read refresh cannot be overwritten by an old snapshot.
        if (pending.has(dashboardId)) await pending.get(dashboardId);
        const latest = await load(dashboardId);
        const saved = latest.rows.find(x => x.url === row.url);
        if (saved) {
            saved.checks.autocomplete = classify(verified, null, null, {}, row.url).autocomplete;
            if (saved.evidence) saved.evidence.autoCompleteBy = verified.autoCompleteSetBy?.displayName || null;
            await save(dashboardId, latest);
        }
        return { enabled: !!verified.autoCompleteSetBy, verified: true };
    } finally { mutations.delete(input.url); mutatingDashboards.delete(dashboardId); }
}

async function requestEstimates(dashboardId, input) {
    if (!input || typeof input.chatUrl !== "string" || typeof input.requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.requestId)) throw new Error("Invalid estimate request.");
    if (estimateAttempts.has(input.requestId)) throw new Error("This request was already attempted. Check the target chat before sending another request.");
    if (estimateChatsPending.has(input.chatUrl)) throw new Error("An estimate request is already being submitted to this chat.");
    estimateChatsPending.add(input.chatUrl);
    try {
        const metadata = await session.rpc.tools.getCurrentMetadata();
        if (!metadata.tools?.some(tool => tool.name === "send_session_message")) throw new Error("This Copilot host does not expose chat messaging.");
        const snapshot = await load(dashboardId);
        snapshot.groups = await discoverProjects();
        const request = prepareEstimateRequest(snapshot, input.chatUrl, input.expectedItems);
        estimateAttempts.add(input.requestId);
        return await deliverEstimateRequest(request, args => session.rpc.tools.execute({ name: "send_session_message", arguments: args }));
    } finally { estimateChatsPending.delete(input.chatUrl); }
}

async function requestFix(dashboardId, input) {
    if (!input || typeof input.chatUrl !== "string" || typeof input.requestId !== "string" || !/^[0-9a-f-]{36}$/i.test(input.requestId)) throw new Error("Invalid fix request.");
    if (fixAttempts.has(input.requestId)) throw new Error("This request was already attempted. Check the target chat before sending another request.");
    if (fixChatsPending.has(input.chatUrl)) throw new Error("A fix request is already being submitted to this chat.");
    fixChatsPending.add(input.chatUrl);
    try {
        const metadata = await session.rpc.tools.getCurrentMetadata();
        if (!metadata.tools?.some(tool => tool.name === "send_session_message")) throw new Error("This Copilot host does not expose chat messaging.");
        const snapshot = await load(dashboardId);
        snapshot.groups = await discoverProjects();
        const request = prepareFixRequest(snapshot, input);
        fixAttempts.add(input.requestId);
        return await deliverChatRequest(request, args => session.rpc.tools.execute({ name: "send_session_message", arguments: args }));
    } finally { fixChatsPending.delete(input.chatUrl); }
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
                let body = "";
                for await (const chunk of req) {
                    body += chunk;
                    if (Buffer.byteLength(body) > 1024) throw new Error("Request body is too large.");
                }
                const preferences = JSON.parse(body);
                if (typeof preferences.autoRefreshEnabled !== "boolean" || Object.keys(preferences).length !== 1) throw new Error("Invalid refresh preference.");
                const path = filePath(dashboardId) + ".preferences.json", temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
                await mkdir(join(session.workspacePath, "radar-dashboards"), { recursive: true });
                await writeFile(temporary, JSON.stringify(preferences), "utf8");
                await rename(temporary, path);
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
                let body = "";
                for await (const chunk of req) {
                    body += chunk;
                    if (Buffer.byteLength(body) > 4096) throw new Error("Request body is too large.");
                }
                data = await setAutocomplete(dashboardId, JSON.parse(body));
                res.setHeader("Content-Type", "application/json; charset=utf-8");
                res.end(JSON.stringify(data));
                return;
            }
            else if (req.method === "POST" && ["/estimates", "/request-fix"].includes(path)) {
                let body = "";
                for await (const chunk of req) {
                    body += chunk;
                    if (Buffer.byteLength(body) > 65536) throw new Error("Request body is too large.");
                }
                data = await (path === "/estimates" ? requestEstimates : requestFix)(dashboardId, JSON.parse(body));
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
                    name: "get_dependencies",
                    description: "List the MCP servers and tools needed for selected providers. These must be installed, connected, and authorized by the user; this action does not check or install them.",
                    handler: async () => dependencies,
                },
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
                        const temporary = path + "." + randomBytes(6).toString("hex") + ".tmp";
                        await writeFile(temporary, JSON.stringify(observations), "utf8");
                        await rename(temporary, path);
                        return { recorded: true, ...observations[ctx.input.url] };
                    },
                },
                {
                    name: "discover_projects",
                    description: "Discover this user's Copilot coordination groups and chats using native app relationships, not repository IDs.",
                    handler: async () => (await discoverProjectData()).groups,
                },
                {
                    name: "configure",
                    description: "Replace this dashboard's configuration. Read get_snapshot first and preserve existing selections unless the user asks to replace them. Azure DevOps source: {title, organization, project, repository, prs:[{id, sessions:[{id, name, url}]}], workItemIds:[]}. GitHub source: {title, provider:'github', account, organization, repository, prs:[], workItemIds:[]}; account is an explicitly user-selected GitHub MCP login. GitHub associations use only PR identities exposed by Copilot. Use {title, projects:[...]} for multiple sources. Then call refresh.",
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
