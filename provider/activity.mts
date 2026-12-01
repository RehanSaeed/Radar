import * as z from "zod/mini";
import {
    chatActivity,
    groupSessions,
    parseNativeResult,
    parseNativeValue,
} from "./discovery.mjs";

const sessionSchema = z.looseObject({ id: z.string() });
const statusSchema = z.looseObject({ sessions: z.array(sessionSchema) });
const metadataSchema = z.looseObject({
    tools: z.nullish(z.array(z.looseObject({ name: z.string() }))),
});
type Execute = (
    name: string,
    args: Record<string, unknown>,
) => Promise<unknown>;

export function createActivityReader(
    execute: Execute,
    sessionId: () => string,
) {
    let pending: Promise<ReturnType<typeof summarizeStatus>> | undefined;
    let cache: ReturnType<typeof summarizeStatus> | undefined;

    function summarizeStatus(input: unknown) {
        const status = z.parse(statusSchema, parseNativeValue(input));
        return {
            observedAt: new Date().toISOString(),
            sessions: status.sessions
                .filter((entry) => entry.id !== sessionId())
                .map((entry) => ({ id: entry.id, ...chatActivity(entry) })),
        };
    }

    return async function readActivity() {
        if (pending) return pending;
        if (cache && Date.now() - Date.parse(cache.observedAt) < 1500)
            return cache;
        pending = execute("get_sessions_status", {}).then(summarizeStatus);
        try {
            cache = await pending;
            return cache;
        } finally {
            pending = undefined;
        }
    };
}

export function createProjectDiscoverer(
    metadata: () => Promise<unknown>,
    execute: Execute,
    sessionId: () => string,
    readActivity: ReturnType<typeof createActivityReader>,
) {
    const discoverData = async () => {
        const available = z.parse(metadataSchema, await metadata());
        if (
            !available.tools?.some(
                (tool) => tool.name === "list_sessions_and_chats",
            )
        )
            throw new Error(
                "This Copilot host does not expose session discovery. Configure chat links explicitly.",
            );
        const result = await execute("list_sessions_and_chats", {});
        const items = parseNativeResult(result);
        const groups = groupSessions(items, sessionId());
        if (
            available.tools.some((tool) => tool.name === "get_sessions_status")
        ) {
            const status = await readActivity();
            for (const group of groups)
                for (const chat of group.chats) {
                    const entry = status.sessions.find(
                        (item) => item.id === chat.id,
                    );
                    Object.assign(chat, entry || chatActivity(null));
                }
        }
        return { groups, items };
    };
    const discoverProjects = async () => (await discoverData()).groups;
    discoverProjects.data = discoverData;
    return discoverProjects;
}
