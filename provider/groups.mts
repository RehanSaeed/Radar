import type { Group, Row, Snapshot } from "../ui/contracts";
import { isTerminalPrStatus } from "./pr-status.mjs";

type ChatIdentity = { id?: string | null; url?: string | null };
type GroupIdentity<C extends ChatIdentity> = {
    id: string;
    name?: string;
    kind?: string;
    url?: string | null;
    chats: C[];
};
type RowIdentity = {
    url?: string;
    status?: string | null;
    sessions?: ChatIdentity[];
};
type GroupSnapshot<C extends ChatIdentity> = {
    groups?: GroupIdentity<C>[];
    rows?: { sessions?: C[] }[];
    config?: {
        projectSession?: { name?: string; url?: string | null } | null;
    } | null;
};

export function dashboardGroups(
    snapshot: Omit<Snapshot, "rows"> & { rows?: Row[] },
): Group[];
export function dashboardGroups<C extends ChatIdentity>(
    snapshot: GroupSnapshot<C>,
): GroupIdentity<C>[];
export function dashboardGroups<C extends ChatIdentity>(
    snapshot: GroupSnapshot<C>,
): GroupIdentity<C>[] {
    let groups: GroupIdentity<C>[] = snapshot.groups || [];
    if (!groups.length) {
        const chats = [
            ...new Map(
                (snapshot.rows || [])
                    .flatMap((row) => row.sessions || [])
                    .map((chat) => [chat.url, chat]),
            ).values(),
        ];
        groups = chats.length
            ? [
                  {
                      id: "configured",
                      name:
                          snapshot.config?.projectSession?.name ||
                          "Configured group",
                      url: snapshot.config?.projectSession?.url,
                      kind: "Explicit configuration; native discovery unavailable",
                      chats,
                  },
              ]
            : [];
    }
    return groups.map((group) => ({
        ...group,
        chats: group.chats.filter(
            (chat) =>
                chat.id !== group.id && (!group.url || chat.url !== group.url),
        ),
    }));
}

export function selectedGroupRows<R extends RowIdentity>(
    groups: GroupIdentity<ChatIdentity>[],
    rows: R[],
): R[] {
    const urls = new Set(
        groups
            .flatMap((group) => [
                group.url,
                ...group.chats.map((chat) => chat.url),
            ])
            .filter(Boolean),
    );
    const ids = new Set(
        groups
            .flatMap((group) => [
                group.id,
                ...group.chats.map((chat) => chat.id),
            ])
            .filter(Boolean),
    );
    return rows.filter((row) =>
        row.sessions?.some(
            (chat) => urls.has(chat.url) || (chat.id && ids.has(chat.id)),
        ),
    );
}

export function groupChatPrs<C extends ChatIdentity, R extends RowIdentity>(
    groups: GroupIdentity<C>[],
    rows: R[],
) {
    type Entry = { chat: C; groupId: string; prs: R[] };
    type Card = Entry & { chats: C[] };
    const indexed = new Map<string | C, Entry>();
    for (const group of groups)
        for (const chat of group.chats) {
            const key = chat.id || chat.url || chat,
                previous = indexed.get(key);
            const prs = rows.filter((row) =>
                row.sessions?.some(
                    (session) =>
                        (chat.url && session.url === chat.url) ||
                        (chat.id && session.id === chat.id),
                ),
            );
            if (previous)
                previous.prs = [
                    ...new Map(
                        [...previous.prs, ...prs].map((row) => [
                            row.url || row,
                            row,
                        ]),
                    ).values(),
                ];
            else
                indexed.set(key, {
                    chat,
                    groupId: group.id,
                    prs: [
                        ...new Map(
                            prs.map((row) => [row.url || row, row]),
                        ).values(),
                    ],
                });
        }
    const cards: Card[] = [];
    for (const entry of indexed.values()) {
        const shared = cards.filter((card) =>
            card.prs.some(
                (pr) => pr.url && entry.prs.some((row) => row.url === pr.url),
            ),
        );
        if (!shared.length) {
            cards.push({ ...entry, chats: [entry.chat] });
            continue;
        }
        const target = shared[0];
        target.chats = [
            ...new Map(
                [...shared.flatMap((card) => card.chats), entry.chat].map(
                    (chat) => [chat.id || chat.url || chat, chat],
                ),
            ).values(),
        ];
        target.prs = [
            ...new Map(
                [...shared.flatMap((card) => card.prs), ...entry.prs].map(
                    (pr) => [pr.url || pr, pr],
                ),
            ).values(),
        ];
        for (const card of shared.slice(1))
            cards.splice(cards.indexOf(card), 1);
    }
    return cards.map((card) => ({
        ...card,
        prs: card.prs.filter((row) => !isTerminalPrStatus(row.status)),
    }));
}
