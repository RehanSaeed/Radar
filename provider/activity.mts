import * as z from "zod/mini";
import {
    chatActivity,
    groupSessions,
    parseNativeResult,
    parseNativeValue,
} from "./discovery.mjs";

const sessionSchema = z.looseObject({
    id: z.string(),
    type: z.nullish(z.string()),
    session_type: z.nullish(z.string()),
    is_my_copilot: z.nullish(z.boolean()),
    coordinating_creator_session_id: z.nullish(z.string()),
    parent_session_id: z.nullish(z.string()),
    creator_session_id: z.nullish(z.string()),
});
const statusSchema = z.looseObject({
    scope: z.nullish(z.string()),
    sessions: z.array(sessionSchema),
});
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
            scope: status.scope,
            sessions: status.sessions
                .filter((entry) => entry.id !== sessionId())
                .map((entry) => ({ id: entry.id, ...chatActivity(entry) })),
        };
    }

    return async function readActivity() {
        if (pending) return pending;
        if (cache && Date.now() - Date.parse(cache.observedAt) < 1500)
            return cache;
        let timer: ReturnType<typeof setTimeout> | undefined;
        pending = Promise.race([
            execute("get_sessions_status", {}),
            new Promise<never>((_, reject) => {
                timer = setTimeout(
                    () =>
                        reject(
                            new Error(
                                "Copilot host get_sessions_status timed out after 30 seconds. This is separate from GitHub/Azure DevOps MCP connections.",
                            ),
                        ),
                    30000,
                );
            }),
        ]).then(summarizeStatus);
        try {
            cache = await pending;
            return cache;
        } finally {
            clearTimeout(timer);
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
                "The Copilot host has not made list_sessions_and_chats available to Radar. Automatic groups and GitHub PR associations cannot be refreshed. Explicit Azure DevOps PR/chat selections can still refresh. This is a native host capability, separate from MCP connectors.",
            );
        const result = await execute("list_sessions_and_chats", {});
        const items = z.parse(
            z.array(sessionSchema),
            parseNativeResult(result),
        );
        if (available.tools.some((tool) => tool.name === "get_session")) {
            for (const item of items) {
                if (
                    item.type !== "chat" ||
                    item.session_type ||
                    item.is_my_copilot ||
                    item.coordinating_creator_session_id ||
                    item.parent_session_id ||
                    item.creator_session_id
                )
                    continue;
                const detail = z.parse(
                    sessionSchema,
                    parseNativeValue(
                        await execute("get_session", {
                            project_session_id: item.id,
                        }),
                    ),
                );
                if (detail.id !== item.id)
                    throw new Error(
                        "Copilot session detail returned a different identity.",
                    );
                item.session_type = detail.session_type;
            }
        }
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
