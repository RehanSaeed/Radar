interface ToolResult {
    headers?: Partial<Record<string, string>>;
    _meta?: { headers?: Partial<Record<string, string>> };
    content?: { type: string; text?: string }[];
    isError?: boolean;
    structuredContent?: unknown;
}

interface SchedulerOptions {
    now?: () => number;
    pause?: (milliseconds: number) => Promise<void>;
    spacing?: number;
}

interface RefreshProject {
    provider?: string;
    organization: string;
    project: string;
    repository: string;
    prs: { id: number }[];
}

interface RefreshSnapshot {
    rows?: {
        url: string;
        lastAttemptedAt?: string;
        observedAt?: string;
        stale?: boolean;
    }[];
    workItemsAttemptedAt?: string;
    updatedAt?: string;
}

export const refreshInterval = 60000;
export const workItemRefreshInterval = 600000;

export function prUrl(
    config: Pick<
        RefreshProject,
        "organization" | "project" | "repository" | "provider"
    >,
    id: number,
): string {
    if (config.provider === "github")
        return `https://github.com/${encodeURIComponent(config.organization)}/${encodeURIComponent(config.repository)}/pull/${String(id)}`;
    return `https://dev.azure.com/${encodeURIComponent(config.organization)}/${encodeURIComponent(config.project)}/_git/${encodeURIComponent(config.repository)}/pullrequest/${String(id)}`;
}

export function refreshSelection(
    config: RefreshProject & { projects?: RefreshProject[] },
    previous: RefreshSnapshot,
    manual = false,
    now = Date.now(),
) {
    return refreshProjectSelection(
        config.projects || [config],
        previous,
        manual,
        now,
    );
}

export function refreshProjectSelection(
    projects: RefreshProject[],
    previous: RefreshSnapshot,
    manual = false,
    now = Date.now(),
) {
    const urls = [
        ...new Set(
            projects.flatMap((project) =>
                project.prs.map((pr) => prUrl(project, pr.id)),
            ),
        ),
    ];
    const attempts = new Map(
        (previous.rows || []).map((row) => [
            row.url,
            Date.parse(row.lastAttemptedAt || row.observedAt || "") || 0,
        ]),
    );
    const recovery = new Set(
        urls.filter((url) => {
            const row = previous.rows?.find((item) => item.url === url);
            return (
                (!row?.observedAt || row.stale) &&
                now - (attempts.get(url) || 0) >= 5 * refreshInterval
            );
        }),
    );
    const selected =
        manual || !previous.rows?.length
            ? urls
            : urls
                  .sort(
                      (a, b) =>
                          Number(recovery.has(b)) - Number(recovery.has(a)) ||
                          (attempts.get(a) || 0) - (attempts.get(b) || 0),
                  )
                  .slice(0, 1);
    const workItemsAttempted = Date.parse(
        previous.workItemsAttemptedAt || previous.updatedAt || "",
    );
    return {
        urls: new Set(selected),
        refreshWorkItems:
            manual ||
            !Number.isFinite(workItemsAttempted) ||
            now - workItemsAttempted >= workItemRefreshInterval,
    };
}

export function createRequestScheduler(
    backoff: Map<string, number>,
    {
        now = Date.now,
        pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
        spacing = 2000,
    }: SchedulerOptions = {},
) {
    const queues = new Map<string, Promise<unknown>>();
    const next = new Map<string, number>();
    function check(key: string) {
        const remaining = (backoff.get(key) || 0) - now();
        if (remaining > 0)
            throw new Error(
                `Azure DevOps requested a cooldown. Retry after ${String(Math.ceil(remaining / 1000))} seconds.`,
            );
    }
    return {
        async run<T>(
            organization: string | undefined,
            invoke: () => T | Promise<T>,
        ) {
            const key = organization?.toLowerCase() || "azure-devops";
            const dispatch = async () => {
                check(key);
                const wait = (next.get(key) || 0) - now();
                if (wait > 0) await pause(wait);
                check(key);
                next.set(key, now() + spacing);
                return invoke();
            };
            const job = (queues.get(key) || Promise.resolve()).then(
                dispatch,
                dispatch,
            );
            queues.set(key, job);
            try {
                return await job;
            } finally {
                if (queues.get(key) === job) queues.delete(key);
            }
        },
        observe(organization: string | undefined, result: ToolResult) {
            const headers = result.headers || result._meta?.headers || {};
            const retryHeader =
                headers["retry-after"] || headers["Retry-After"];
            const text = (result.content || [])
                .filter(
                    (item) =>
                        item.type === "text" &&
                        (result.isError ||
                            (!result.structuredContent &&
                                !/^\s*[[{]/.test(item.text || ""))),
                )
                .map((item) => item.text)
                .join("\n");
            const match =
                /(?:retry[- ]after|try again in)(?:\s*[:=]\s*|\s+)(?:about\s+)?(\d+(?:\.\d+)?)\s*(?:seconds?|s\b)/i.exec(
                    text,
                );
            const seconds =
                retryHeader !== undefined
                    ? Number.isFinite(Number(retryHeader))
                        ? Number(retryHeader)
                        : (Date.parse(retryHeader) - now()) / 1000
                    : match
                      ? Number(match[1])
                      : null;
            const rateLimited = /\b429\b|TF400733|throttl|rate.limit/i.test(
                text,
            );
            const delay =
                seconds !== null && Number.isFinite(seconds) && seconds > 0
                    ? (retryHeader !== undefined
                          ? seconds + Math.min(30, Math.max(1, seconds * 0.1))
                          : Math.max(300, seconds)) * 1000
                    : rateLimited
                      ? 300000
                      : 0;
            if (delay > 0) {
                const key = organization?.toLowerCase() || "azure-devops";
                backoff.set(
                    key,
                    Math.max(backoff.get(key) || 0, now() + delay),
                );
            }
        },
    };
}
