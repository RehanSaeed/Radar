import * as z from "zod/mini";

const sessionSchema = z.looseObject({
    id: z.string().check(z.minLength(1)),
    is_my_copilot: z.nullish(z.boolean()),
    coordinating_creator_session_id: z.nullish(z.string()),
    parent_session_id: z.nullish(z.string()),
    creator_session_id: z.nullish(z.string()),
    name: z.nullish(z.string()),
    title: z.nullish(z.string()),
    app_url: z.nullish(z.string()),
    project_name: z.nullish(z.string()),
});
const activitySchema = z.nullish(
    z.looseObject({
        activity: z.nullish(
            z.looseObject({
                status: z.nullish(z.string()),
                busy_for_seconds: z.nullish(z.number()),
            }),
        ),
        mode: z.nullish(z.string()),
        awaiting_user_input: z.optional(z.unknown()),
        awaiting_plan_approval: z.optional(z.unknown()),
    }),
);
const connectorResultSchema = z.looseObject({
    isError: z.optional(z.boolean()),
    structuredContent: z.optional(z.unknown()),
    content: z.optional(
        z.array(
            z.looseObject({
                type: z.string(),
                text: z.optional(z.string()),
            }),
        ),
    ),
});
const nativeResultSchema = z.looseObject({
    resultType: z.string(),
    textResultForLlm: z.optional(z.string()),
    error: z.optional(z.string()),
});
type Session = z.infer<typeof sessionSchema>;
type DiscoveredGroup = {
    id: string;
    name: string;
    url: string | null;
    kind: string;
    chats: {
        id: string;
        name: string;
        url: string | null | undefined;
        containerName: string | null;
    }[];
};

export function parseResult(input: unknown): unknown {
    if (!input) throw new Error("The connector returned an error.");
    const result = z.parse(connectorResultSchema, input);
    if (result.isError) {
        throw new Error(
            result.content
                ?.filter((item) => item.type === "text")
                .map((item) => item.text)
                .join("\n") || "The connector returned an error.",
        );
    }
    if (result.structuredContent) return result.structuredContent;
    const blocks = (result.content || [])
        .filter((item) => item.type === "text")
        .map((item) => {
            if (item.text === undefined)
                throw new Error(
                    "The connector returned a text block without text.",
                );
            return item.text.trim();
        });
    const text = blocks.find(
        (item) => item.startsWith("{") || item.startsWith("["),
    );
    if (!text) throw new Error("The connector returned no JSON data.");
    return JSON.parse(text) as unknown;
}

export function parseNativeValue(input: unknown): unknown {
    const result =
        typeof input === "string" ? input : z.parse(nativeResultSchema, input);
    if (typeof result !== "string" && result.resultType !== "success")
        throw new Error(
            result.error ||
                result.textResultForLlm ||
                "Copilot discovery was denied or failed.",
        );
    const text = typeof result === "string" ? result : result.textResultForLlm;
    if (text === undefined)
        throw new Error("Copilot discovery returned no text.");
    const trimmed = text.trim();
    const json =
        trimmed.startsWith("[") || trimmed.startsWith("{")
            ? trimmed
            : trimmed.slice(trimmed.indexOf("\n[") + 1);
    return JSON.parse(json) as unknown;
}

export function parseNativeResult(input: unknown): unknown[] {
    const data = parseNativeValue(input);
    if (!Array.isArray(data))
        throw new Error("Expected Copilot's session list.");
    return data as unknown[];
}

export function chatActivity(input: unknown) {
    const entry = z.parse(activitySchema, input);
    const status = entry?.activity?.status;
    const seconds = entry?.activity?.busy_for_seconds;
    return {
        activity: status === "busy" || status === "idle" ? status : "unknown",
        busySeconds:
            typeof seconds === "number" &&
            Number.isFinite(seconds) &&
            seconds >= 0
                ? seconds
                : null,
        mode: entry?.mode || null,
        needsInput: !!(
            entry?.awaiting_user_input || entry?.awaiting_plan_approval
        ),
    };
}

export function groupSessions(input: unknown, excludedId: string) {
    const items = z
        .parse(z.array(sessionSchema), input)
        .filter((item) => !item.is_my_copilot);
    const entries = items.filter((item) => item.id !== excludedId);
    const byId = new Map(items.map((item) => [item.id, item]));
    const parent = (item: Session) =>
        item.coordinating_creator_session_id ||
        item.parent_session_id ||
        item.creator_session_id;
    const rootsWithChildren = new Set(entries.map(parent).filter(Boolean));
    const groups = new Map<string, DiscoveredGroup>();
    for (const item of entries) {
        let current = item;
        const seen = new Set([item.id]);
        let rootId = rootsWithChildren.has(item.id) ? item.id : null;
        for (;;) {
            const id = parent(current);
            if (!id) break;
            if (seen.has(id)) {
                rootId = null;
                break;
            }
            seen.add(id);
            rootId = id;
            const ancestor = byId.get(id);
            if (!ancestor) break;
            current = ancestor;
        }
        const root = rootId ? byId.get(rootId) : null;
        const groupId = rootId || "ungrouped";
        let group = groups.get(groupId);
        if (!group) {
            group = {
                id: groupId,
                name:
                    root?.name ||
                    root?.title ||
                    (rootId ? "Coordinator not listed" : "Ungrouped chats"),
                url: root?.app_url || null,
                kind: rootId
                    ? "Copilot coordination group"
                    : "No exposed project association",
                chats: [],
            };
            groups.set(groupId, group);
        }
        if (item.id === rootId) continue;
        group.chats.push({
            id: item.id,
            name: item.name || item.title || "Untitled chat",
            url: item.app_url,
            containerName: item.project_name || null,
        });
    }
    return [...groups.values()].sort((a, b) =>
        a.id === "ungrouped"
            ? 1
            : b.id === "ungrouped"
              ? -1
              : a.name.localeCompare(b.name),
    );
}

export function unresolvedPrAssociations(
    groups: {
        name: string;
        chats: { id?: string | null; url?: string | null }[];
    }[],
    rows: { sessions?: { id?: string | null; url?: string | null }[] }[],
): string[] {
    const sessions = rows.flatMap((row) => row.sessions || []);
    const ids = new Set(sessions.map((chat) => chat.id).filter(Boolean));
    const urls = new Set(sessions.map((chat) => chat.url).filter(Boolean));
    return groups.flatMap((group) => {
        const unresolved = group.chats.filter(
            (chat) =>
                !(chat.id && ids.has(chat.id)) &&
                !(chat.url && urls.has(chat.url)),
        ).length;
        return unresolved
            ? [
                  `PR discovery incomplete for "${group.name}": ${String(unresolved)} chat(s) have no exposed or configured PR association. This does not mean they have no PRs or that MCP authentication failed. Automatic discovery needs forge-aware PR identities from Copilot; chat titles, repository names and branch matches are not proof of association.`,
              ]
            : [];
    });
}
