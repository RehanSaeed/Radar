import { randomBytes } from "node:crypto";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import * as z from "zod/mini";

const snapshotSchema = z.looseObject({
    githubActivity: z.nullish(
        z.looseObject({
            observedAt: z.string(),
            scope: z.optional(z.string()),
        }),
    ),
});

export function createGithubActivityCache(
    filePath: (id: string) => string,
    workspacePath: () => string,
    load: (id: string) => Promise<unknown>,
    read: () => Promise<unknown>,
) {
    let pending: Promise<unknown> | undefined;
    return async function githubActivity(id: string) {
        if (pending) return pending;
        pending = (async () => {
            const path = filePath(id) + ".github-activity.json";
            const previous = z.parse(
                snapshotSchema,
                await load(id),
            ).githubActivity;
            if (
                previous &&
                previous.scope === "account" &&
                Date.now() - Date.parse(previous.observedAt) < 3600000
            )
                return previous;
            const current = await read();
            const temporary =
                path + "." + randomBytes(6).toString("hex") + ".tmp";
            await mkdir(join(workspacePath(), "radar-dashboards"), {
                recursive: true,
            });
            await writeFile(temporary, JSON.stringify(current), "utf8");
            await rename(temporary, path);
            return current;
        })();
        try {
            return await pending;
        } finally {
            pending = undefined;
        }
    };
}
