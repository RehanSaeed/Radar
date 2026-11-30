import { readFile } from "node:fs/promises";
import * as z from "zod/mini";
import { writeJsonAtomically } from "./persistence.mjs";

const requestSchema = z.looseObject({
    url: z.string(),
    status: z.enum(["required", "verified"]),
    text: z.string().check(z.minLength(1), z.maxLength(500)),
});
const observationSchema = z.looseObject({
    status: z.string(),
    text: z.string(),
    observedAt: z.string(),
});
const snapshotSchema = z.looseObject({
    rows: z.array(z.looseObject({ url: z.string() })),
});

export function createPresenceRecorder(
    filePath: (id: string) => string,
    load: (id: string) => Promise<unknown>,
    unknownPr: () => Error,
) {
    return async function recordPresence(dashboardId: string, input: unknown) {
        const request = z.parse(requestSchema, input);
        const snapshot = z.parse(snapshotSchema, await load(dashboardId));
        if (!snapshot.rows.some((row) => row.url === request.url))
            throw unknownPr();
        const path = filePath(dashboardId) + ".presence.json";
        let observations: Record<
            string,
            z.infer<typeof observationSchema>
        > = {};
        try {
            observations = z.parse(
                z.record(z.string(), observationSchema),
                JSON.parse(await readFile(path, "utf8")) as unknown,
            );
        } catch (error) {
            if (!(
                error !== null &&
                typeof error === "object" &&
                "code" in error &&
                error.code === "ENOENT"
            ))
                throw error;
        }
        const observation = {
            status: request.status,
            text: request.text,
            observedAt: new Date().toISOString(),
        };
        observations[request.url] = observation;
        await writeJsonAtomically(path, observations);
        return { recorded: true, ...observation };
    };
}
