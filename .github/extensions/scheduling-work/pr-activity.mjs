import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execute = promisify(execFile);

export function activityRepository(value) {
    if (typeof value !== "string" || value.length > 1024) throw new Error("Enter a GitHub or Azure DevOps repository URL.");
    const text = value.trim();
    const url = new URL(/^[\w.-]+\/[\w.-]+$/.test(text) ? "https://github.com/" + text : text);
    if (url.protocol !== "https:" || url.username || url.password || url.port || url.search || url.hash) throw new Error("Use an HTTPS repository URL without credentials, query or fragment.");
    const parts = url.pathname.replace(/\/$/, "").split("/").slice(1).map(decodeURIComponent);
    if (parts.some(part => !part || /[/\\?#\u0000-\u001f]/.test(part) || part === "." || part === "..")) throw new Error("Invalid repository path.");
    if (url.hostname === "github.com" && parts.length === 2 && parts.every(part => /^[\w.-]+$/.test(part))) {
        return { provider: "github", repository: parts.join("/"), url: "https://github.com/" + parts.map(encodeURIComponent).join("/") };
    }
    if (url.hostname === "dev.azure.com" && parts.length === 4 && parts[2] === "_git") {
        return { provider: "ado", organization: parts[0], project: parts[1], repository: parts[3], url: "https://dev.azure.com/" + parts.map(encodeURIComponent).join("/") };
    }
    if (/^[\w-]+\.visualstudio\.com$/.test(url.hostname) && parts.length === 3 && parts[1] === "_git") {
        return activityRepository("https://dev.azure.com/" + url.hostname.split(".")[0] + "/" + parts.map(encodeURIComponent).join("/"));
    }
    throw new Error("Use github.com/owner/repository or dev.azure.com/organization/project/_git/repository.");
}

export function activitySelection(input, now = new Date()) {
    if (!input || !["mine", "all"].includes(input.audience) || ![3, 6, 12].includes(input.months)) throw new Error("Select Mine or All and a 3, 6 or 12 month interval.");
    const repository = activityRepository(input.repository);
    const end = now.toISOString().slice(0, 10);
    const start = new Date(end + "T00:00:00Z");
    // Clamp month-end dates rather than letting Date overflow into the next month.
    const day = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - input.months);
    const last = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0)).getUTCDate();
    start.setUTCDate(Math.min(day, last));
    return { ...repository, audience: input.audience, months: input.months, start: start.toISOString().slice(0, 10), end };
}

async function github(args) {
    const { stdout } = await execute("gh", args, { timeout: 60000, maxBuffer: 8388608, windowsHide: true, env: { ...process.env, GH_HOST: "github.com" } });
    return JSON.parse(stdout);
}

export function repositorySearchSelection(input) {
    if (!input || !["github", "ado"].includes(input.provider) || typeof input.query !== "string" || input.query.length > 200) throw new Error("Select a provider and a repository name of up to 200 characters.");
    const cursor = input.cursor ?? { page: 1, skip: 0 };
    if (!Number.isSafeInteger(cursor.page) || cursor.page < 1 || cursor.page > 100000 || !Number.isSafeInteger(cursor.skip) || cursor.skip < 0 || cursor.skip > 1000000 || input.provider === "github" && cursor.skip !== 0) throw new Error("Invalid repository search page.");
    return { provider: input.provider, query: input.query.trim(), cursor: { page: cursor.page, skip: cursor.skip } };
}

const repositoryList = (value, label) => {
    const list = Array.isArray(value) ? value : value?.value;
    if (!Array.isArray(list)) throw new Error(label + " did not return a repository discovery list.");
    return list;
};

export async function readRepositories(selection, call, runGithub = github) {
    const { provider, query } = selection;
    let { page, skip } = selection.cursor;
    // Bound each search request. The cursor lets the user continue without a silent cap.
    for (let scan = 0; scan < 5; scan++) {
        let repositories, cursor;
        if (provider === "github") {
            const batch = repositoryList(await runGithub(["api", `user/repos?affiliation=owner,collaborator,organization_member&sort=full_name&direction=asc&per_page=100&page=${page}`]), "GitHub");
            repositories = batch.map(repo => {
                if (!repo || typeof repo.full_name !== "string") throw new Error("GitHub returned an invalid repository.");
                const parsed = activityRepository(repo.full_name);
                if (parsed.provider !== "github") throw new Error("GitHub returned an invalid repository.");
                return { provider, name: parsed.repository, url: parsed.url };
            }).filter(repo => repo.name.toLowerCase().includes(query.toLowerCase()));
            cursor = batch.length === 100 ? { page: page + 1, skip: 0 } : null;
        } else {
            const projects = repositoryList(await call("core_list_projects", { top: 1, skip: page - 1 }), "Azure DevOps");
            if (!projects.length) return { repositories: [], cursor: null };
            const project = projects[0];
            if (!project || typeof project.name !== "string" || !project.name) throw new Error("Azure DevOps returned an invalid project.");
            const batch = repositoryList(await call("repo_repository", { action: "list", project: project.name, repoNameFilter: query, top: 100, skip }), "Azure DevOps");
            repositories = batch.map(repo => {
                if (!repo || typeof repo.name !== "string" || !repo.name) throw new Error("Azure DevOps returned an invalid repository.");
                const parsed = activityRepository(repo.webUrl || repo.remoteUrl);
                if (parsed.provider !== "ado") throw new Error("Azure DevOps returned an invalid repository URL.");
                return { provider, name: [parsed.organization, parsed.project, parsed.repository].join("/"), url: parsed.url };
            });
            cursor = batch.length === 100 ? { page, skip: skip + 100 } : { page: page + 1, skip: 0 };
        }
        if (repositories.length || !cursor || scan === 4) return { repositories, cursor };
        ({ page, skip } = cursor);
    }
}

export async function readPrActivity(selection, call, runGithub = github) {
    const { provider, audience, start, end } = selection;
    const records = new Map();
    let partial = false;
    const add = (id, title, mergedAt, url) => {
        if (!Number.isSafeInteger(id) || id <= 0 || typeof title !== "string" || typeof mergedAt !== "string" || !Number.isFinite(Date.parse(mergedAt))) throw new Error("The provider returned an invalid merged pull request.");
        const date = new Date(mergedAt).toISOString().slice(0, 10);
        if (date >= start && date <= end) records.set(id, { id, title, mergedAt: new Date(mergedAt).toISOString(), url });
    };
    if (provider === "github") {
        // REST pull records include the real merge timestamp, unlike issue search's closed_at.
        const viewer = audience === "mine" ? await runGithub(["api", "user"]) : null;
        if (audience === "mine" && typeof viewer?.login !== "string") throw new Error("GitHub did not return the signed-in account.");
        for (let page = 1; page <= 20; page++) {
            const batch = await runGithub(["api", `repos/${selection.repository}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${page}`]);
            if (!Array.isArray(batch)) throw new Error("GitHub did not return a pull request list.");
            for (const pr of batch) {
                if (!pr || typeof pr !== "object" || typeof pr.updated_at !== "string" || !Number.isFinite(Date.parse(pr.updated_at))) throw new Error("GitHub returned invalid pull request history.");
                if (audience === "mine" && typeof pr.user?.login !== "string") throw new Error("GitHub returned a pull request without an author.");
                if (pr.merged_at && (audience === "all" || pr.user.login.toLowerCase() === viewer.login.toLowerCase())) add(pr.number, pr.title, pr.merged_at, selection.url + "/pull/" + pr.number);
            }
            if (batch.length < 100 || batch.every(pr => pr.updated_at.slice(0, 10) < start)) break;
            if (page === 20) partial = true;
        }
    } else {
        for (let skip = 0; skip < 2000; skip += 100) {
            const batch = await call("repo_pull_request", { action: "list", orgName: selection.organization, project: selection.project, repositoryId: selection.repository, status: "Completed", createdByMe: audience === "mine", top: 100, skip });
            if (!Array.isArray(batch)) throw new Error("Azure DevOps did not return a pull request list.");
            for (const pr of batch) {
                if (!pr || typeof pr !== "object" || String(pr.status).toLowerCase() !== "completed") throw new Error("Azure DevOps returned an invalid completed pull request.");
                add(pr.pullRequestId, pr.title, pr.closedDate, selection.url + "/pullrequest/" + pr.pullRequestId);
            }
            // ADO lists by creation time, so an old PR can merge in this interval.
            if (batch.length < 100) break;
            if (skip === 1900) partial = true;
        }
    }
    return { repository: selection.url, audience, months: selection.months, start, end, prs: [...records.values()].sort((a, b) => b.mergedAt.localeCompare(a.mergedAt)), partial, observedAt: new Date().toISOString() };
}
