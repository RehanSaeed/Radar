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
    const items = z.parse(z.array(sessionSchema), input);
    const entries = items.filter(
        (item) => item.id !== excludedId && !item.is_my_copilot,
    );
    const byId = new Map(entries.map((item) => [item.id, item]));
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
