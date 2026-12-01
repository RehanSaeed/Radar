import type { createRequestScheduler } from "./requests.mjs";

export function createAvatarRequest(
    scheduler: ReturnType<typeof createRequestScheduler>,
) {
    return function avatarRequest<T>(
        source: string,
        job: (organization?: string) => T | Promise<T>,
    ): T | Promise<T> {
        const url = new URL(source);
        if (url.hostname === "avatars.githubusercontent.com") return job();
        const organization =
            url.hostname === "dev.azure.com"
                ? decodeURIComponent(url.pathname.split("/")[1])
                : url.hostname.split(".")[0];
        return scheduler.run(organization, () => job(organization));
    };
}
