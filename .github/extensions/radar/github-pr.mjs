import { columns, light, parseResult, prUrl } from "./model.mjs";
import { parseGithubPullRequest, parseGithubViewer } from "./github-pr-schema.mjs";

export function githubSessionPrs(source, items, excludedId) {
    const repository = `${source.organization}/${source.repository}`.toLowerCase();
    const prs = new Map();
    for (const item of items) {
        if (item.type !== "session" || item.id === excludedId || item.is_my_copilot ||
            typeof item.app_url !== "string" || typeof item.id !== "string" ||
            typeof item.created_pr_repo !== "string" || item.created_pr_repo.toLowerCase() !== repository ||
            !Number.isSafeInteger(item.created_pr_number) || item.created_pr_number <= 0) continue;
        const id = item.created_pr_number;
        if (!prs.has(id)) prs.set(id, { id, sessions: [] });
        prs.get(id).sessions.push({ id: item.id, name: item.name || item.title || "Untitled chat", url: item.app_url });
    }
    return [...prs.values()];
}

async function createGithubClient(source, { call, now = Date.now, onCooldown = () => {} }) {
    const api = async (toolName, args) => {
        let result;
        try { result = await call(toolName, args); }
        catch (error) { result = { isError: true, content: [{ type: "text", text: `GitHub MCP ${toolName}: ${error.message}` }] }; }
        const headers = result?._meta?.headers || result?.headers || {};
        const text = result?.isError ? (result.content || []).filter(item => item.type === "text").map(item => item.text).join("\n") : "";
        const retry = headers["retry-after"] || headers["Retry-After"], reset = headers["x-ratelimit-reset"];
        const limited = /\b429\b|rate.limit|throttl/i.test(text) || headers["x-ratelimit-remaining"] === "0";
        if (limited) {
            const duration = /retry after\s+((?:\d+(?:\.\d+)?(?:h|m|s))+)/i.exec(text)?.[1] || "";
            const units = [...duration.matchAll(/(\d+(?:\.\d+)?)(h|m|s)/gi)].reduce((total, match) => total + Number(match[1]) * ({ h: 3600, m: 60, s: 1 })[match[2].toLowerCase()], 0);
            const retrySeconds = Number(retry), retryDate = retry ? Date.parse(retry) : NaN, resetSeconds = Number(reset);
            const until = Math.max(now() + 60000, now() + units * 1000, retry && Number.isFinite(retrySeconds) ? now() + retrySeconds * 1000 : 0, Number.isFinite(retryDate) ? retryDate : 0, reset && Number.isFinite(resetSeconds) ? resetSeconds * 1000 : 0);
            onCooldown(until);
            if (result?.isError) {
                const error = new Error(`GitHub MCP requested a cooldown for selected account ${source.account}: ${text}`);
                error.retryAt = until;
                throw error;
            }
        }
        return parseResult(result);
    };
    let viewer;
    try { viewer = parseGithubViewer(await api("get_me", {})); }
    catch (error) { if (error.name === "ZodError") throw new Error("GitHub returned invalid account data."); throw error; }
    if (viewer.login.toLowerCase() !== source.account.toLowerCase()) throw new Error("GitHub MCP is signed in to a different account than the selected account.");
    return api;
}

export async function createGithubReader(source, options = {}) {
    const clients = options.clients || new Map();
    const key = source.account.toLowerCase();
    if (!clients.has(key)) clients.set(key, createGithubClient(source, options));
    const api = await clients.get(key);
    return async id => {
        let pr;
        try { pr = parseGithubPullRequest(await api("pull_request_read", { method: "get", owner: source.organization, repo: source.repository, pullNumber: id })); }
        catch (error) { if (error.name === "ZodError") throw new Error("GitHub returned invalid pull request data."); throw error; }
        const expectedUrl = prUrl(source, id);
        if (pr.number !== id || pr.html_url.toLowerCase() !== expectedUrl.toLowerCase() ||
            pr.base.repo.full_name.toLowerCase() !== `${source.organization}/${source.repository}`.toLowerCase()) throw new Error("GitHub returned unexpected pull request data.");
        return pr;
    };
}

export function githubPrRow(source, options, pr) {
    const url = prUrl(source, options.id);
    const checks = Object.fromEntries(columns.map(([key]) => [key, light("gray", "Not read", "GitHub PR metadata was read, but this check has not been evaluated.", url)]));
    return {
        id: options.id, url, title: pr.title,
        status: pr.draft ? "Draft" : pr.merged ? "Completed" : pr.state === "closed" ? "Abandoned" : "Active",
        mergeStatus: pr.mergeable_state === "dirty" ? "Conflicts" : "Unknown",
        head: pr.head.sha, sessions: options.sessions, workItemIds: [], checks,
        scope: { provider: "github", organization: source.organization, project: source.repository, repository: source.repository, account: source.account },
        observedAt: new Date().toISOString(),
    };
}

export function githubPendingRow(source, options, title) {
    const row = githubPrRow(source, options, { title, draft: false, merged: false, state: "open", head: { sha: "" } });
    delete row.head;
    delete row.observedAt;
    row.status = "Unavailable";
    row.checks = Object.fromEntries(columns.map(([key]) => [key, light("gray", "Not read", "GitHub PR metadata and checks have not been read.", row.url)]));
    return row;
}
