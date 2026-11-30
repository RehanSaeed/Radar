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
                          ? seconds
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
