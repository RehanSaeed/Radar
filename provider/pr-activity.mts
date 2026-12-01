import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { z } from "zod";
import { resolveRepositoryScope } from "./repository-scope.mjs";

const execute = promisify(execFile);
const callType = z.enum(["github", "ado"]);
const cursorSchema = z.object({
    page: z.number().int().min(1).max(100000),
    skip: z.number().int().min(0).max(1000000),
});
const searchSchema = z.object({
    provider: callType,
    query: z.string().max(200),
    cursor: cursorSchema.optional(),
});
const selectionSchema = z.object({
    repository: z.string().max(1024),
    audience: z.enum(["mine", "all"]),
    months: z.union([z.literal(3), z.literal(6), z.literal(12)]),
});
type Call = (tool: string, args: Record<string, unknown>) => Promise<unknown>;
type Github = (args: string[]) => Promise<unknown>;
type Repository =
    | { provider: "github"; repository: string; url: string }
    | {
          provider: "ado";
          organization: string;
          project: string;
          repository: string;
          url: string;
      };

export function activityRepository(value: string): Repository {
    const text = value.trim();
    const url = new URL(
        /^[\w.-]+\/[\w.-]+$/.test(text) ? "https://github.com/" + text : text,
    );
    if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.port ||
        url.search ||
        url.hash
    )
        throw new Error(
            "Use an HTTPS repository URL without credentials, query or fragment.",
        );
    const parts = url.pathname
        .replace(/\/$/, "")
        .split("/")
        .slice(1)
        .map(decodeURIComponent);
    if (
        parts.some(
            (part) =>
                !part ||
                /[/\\?#\p{Cc}]/u.test(part) ||
                part === "." ||
                part === "..",
        )
    )
        throw new Error("Invalid repository path.");
    if (
        url.hostname === "github.com" &&
        parts.length === 2 &&
        parts.every((part) => /^[\w.-]+$/.test(part))
    )
        return {
            provider: "github" as const,
            repository: parts.join("/"),
            url:
                "https://github.com/" + parts.map(encodeURIComponent).join("/"),
        };
    if (
        url.hostname === "dev.azure.com" &&
        parts.length === 4 &&
        parts[0] &&
        parts[1] &&
        parts[2] === "_git" &&
        parts[3]
    )
        return {
            provider: "ado",
            organization: parts[0],
            project: parts[1],
            repository: parts[3],
            url:
                "https://dev.azure.com/" +
                parts.map(encodeURIComponent).join("/"),
        };
    if (
        /^[\w-]+\.visualstudio\.com$/.test(url.hostname) &&
        parts.length === 3 &&
        parts[1] === "_git"
    )
        return activityRepository(
            "https://dev.azure.com/" +
                url.hostname.split(".")[0] +
                "/" +
                parts.map(encodeURIComponent).join("/"),
        );
    throw new Error(
        "Use github.com/owner/repository or dev.azure.com/organization/project/_git/repository.",
    );
}

export function activitySelection(input: unknown, now = new Date()) {
    const parsed = selectionSchema.safeParse(input);
    if (!parsed.success)
        throw new Error(
            "Select a repository, Mine or All and a 3, 6 or 12 month interval.",
        );
    const end = now.toISOString().slice(0, 10);
    const start = new Date(end + "T00:00:00Z");
    const day = start.getUTCDate();
    start.setUTCDate(1);
    start.setUTCMonth(start.getUTCMonth() - parsed.data.months);
    const last = new Date(
        Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0),
    ).getUTCDate();
    start.setUTCDate(Math.min(day, last));
    return {
        ...activityRepository(parsed.data.repository),
        audience: parsed.data.audience,
        months: parsed.data.months,
        start: start.toISOString().slice(0, 10),
        end,
    };
}
type Selection = ReturnType<typeof activitySelection>;

export function repositorySearchSelection(input: unknown) {
    const parsed = searchSchema.safeParse(input);
    if (!parsed.success)
        throw new Error("Invalid repository search selection.");
    const cursor = parsed.data.cursor || { page: 1, skip: 0 };
    if (parsed.data.provider === "github" && cursor.skip !== 0)
        throw new Error("Invalid repository search page.");
    return {
        provider: parsed.data.provider,
        query: parsed.data.query.trim(),
        cursor,
    };
}
type Search = ReturnType<typeof repositorySearchSelection>;

const github: Github = async (args) => {
    const { stdout } = await execute("gh", args, {
        timeout: 60000,
        maxBuffer: 8388608,
        windowsHide: true,
        env: { ...process.env, GH_HOST: "github.com" },
    });
    return JSON.parse(stdout) as unknown;
};
const list = (value: unknown) =>
    z
        .union([
            z.array(z.unknown()),
            z.object({ value: z.array(z.unknown()) }),
        ])
        .parse(value);
const unwrapList = (value: unknown) => {
    const parsed = list(value);
    return Array.isArray(parsed) ? parsed : parsed.value;
};

export async function readRepositories(
    selection: Search,
    call: Call,
    runGithub: Github = github,
) {
    const { provider, query } = selection;
    let { page, skip } = selection.cursor;
    for (let scan = 0; scan < 5; scan++) {
        let repositories: {
            provider: "github" | "ado";
            name: string;
            url: string;
        }[];
        let cursor: { page: number; skip: number } | null;
        if (provider === "github") {
            const batch = z
                .array(z.object({ full_name: z.string() }))
                .parse(
                    unwrapList(
                        await runGithub([
                            "api",
                            `user/repos?affiliation=owner,collaborator,organization_member&sort=full_name&direction=asc&per_page=100&page=${String(page)}`,
                        ]),
                    ),
                );
            repositories = batch
                .map((repo) => {
                    const parsed = activityRepository(repo.full_name);
                    if (parsed.provider !== "github")
                        throw new Error(
                            "GitHub returned an invalid repository.",
                        );
                    return {
                        provider,
                        name: parsed.repository,
                        url: parsed.url,
                    };
                })
                .filter((repo) =>
                    repo.name.toLowerCase().includes(query.toLowerCase()),
                );
            cursor = batch.length === 100 ? { page: page + 1, skip: 0 } : null;
        } else {
            const projects = z
                .array(z.object({ name: z.string().min(1) }))
                .parse(
                    unwrapList(
                        await call("core_list_projects", {
                            top: 1,
                            skip: page - 1,
                        }),
                    ),
                );
            const project = projects.at(0);
            if (!project) return { repositories: [], cursor: null };
            const batch = z
                .array(
                    z.object({
                        name: z.string().min(1),
                        webUrl: z.string().optional(),
                        remoteUrl: z.string().optional(),
                    }),
                )
                .parse(
                    unwrapList(
                        await call("repo_repository", {
                            action: "list",
                            project: project.name,
                            repoNameFilter: query,
                            top: 100,
                            skip,
                        }),
                    ),
                );
            repositories = batch.map((repo) => {
                const parsed = activityRepository(
                    repo.webUrl || repo.remoteUrl || "",
                );
                if (parsed.provider !== "ado")
                    throw new Error(
                        "Azure DevOps returned an invalid repository URL.",
                    );
                return {
                    provider,
                    name: [
                        parsed.organization,
                        parsed.project,
                        parsed.repository,
                    ].join("/"),
                    url: parsed.url,
                };
            });
            cursor =
                batch.length === 100
                    ? { page, skip: skip + 100 }
                    : { page: page + 1, skip: 0 };
        }
        if (repositories.length || !cursor || scan === 4)
            return { repositories, cursor };
        ({ page, skip } = cursor);
    }
    throw new Error("Repository search did not return a continuation.");
}

const githubPrSchema = z.object({
    number: z.number().int().positive(),
    title: z.string(),
    updated_at: z.iso.datetime({ offset: true }),
    merged_at: z.iso.datetime({ offset: true }).nullable(),
    user: z.object({ login: z.string() }).nullable(),
});
const adoPrSchema = z.object({
    pullRequestId: z.number().int().positive(),
    title: z.string(),
    status: z.string(),
    closedDate: z.iso.datetime({ offset: true }),
});
export async function readPrActivity(
    selection: Selection,
    call: Call,
    runGithub: Github = github,
) {
    const { provider, audience, start, end } = selection;
    const records = new Map<
        number,
        { id: number; title: string; mergedAt: string; url: string }
    >();
    let partial = false;
    const add = (id: number, title: string, mergedAt: string, url: string) => {
        const time = new Date(mergedAt).toISOString();
        const date = time.slice(0, 10);
        if (date >= start && date <= end)
            records.set(id, { id, title, mergedAt: time, url });
    };
    if (provider === "github") {
        const viewer =
            audience === "mine"
                ? z
                      .object({ login: z.string().min(1) })
                      .parse(await runGithub(["api", "user"]))
                : undefined;
        for (let page = 1; page <= 20; page++) {
            const batch = z
                .array(githubPrSchema)
                .parse(
                    await runGithub([
                        "api",
                        `repos/${selection.repository}/pulls?state=closed&sort=updated&direction=desc&per_page=100&page=${String(page)}`,
                    ]),
                );
            for (const pr of batch) {
                if (audience === "mine" && !pr.user)
                    throw new Error(
                        "GitHub returned a pull request without an author.",
                    );
                if (
                    pr.merged_at &&
                    (audience === "all" ||
                        pr.user?.login.toLowerCase() ===
                            viewer?.login.toLowerCase())
                )
                    add(
                        pr.number,
                        pr.title,
                        pr.merged_at,
                        selection.url + "/pull/" + String(pr.number),
                    );
            }
            if (
                batch.length < 100 ||
                batch.every((pr) => pr.updated_at.slice(0, 10) < start)
            )
                break;
            if (page === 20) partial = true;
        }
    } else {
        const scope = await resolveRepositoryScope(call, selection);
        for (let skip = 0; skip < 2000; skip += 100) {
            const batch = z.array(adoPrSchema).parse(
                await call("repo_pull_request", {
                    action: "list",
                    ...scope,
                    status: "Completed",
                    createdByMe: audience === "mine",
                    top: 100,
                    skip,
                }),
            );
            for (const pr of batch) {
                if (pr.status.toLowerCase() !== "completed")
                    throw new Error(
                        "Azure DevOps returned an invalid completed pull request.",
                    );
                add(
                    pr.pullRequestId,
                    pr.title,
                    pr.closedDate,
                    selection.url + "/pullrequest/" + String(pr.pullRequestId),
                );
            }
            if (batch.length < 100) break;
            if (skip === 1900) partial = true;
        }
    }
    return {
        repository: selection.url,
        audience,
        months: selection.months,
        start,
        end,
        prs: [...records.values()].sort((a, b) =>
            b.mergedAt.localeCompare(a.mergedAt),
        ),
        partial,
        observedAt: new Date().toISOString(),
    };
}
