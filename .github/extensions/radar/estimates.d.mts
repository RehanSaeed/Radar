import type { Snapshot, Row, WorkItem, Chat } from "../../../ui/contracts";
export function workItemIdentity(item: WorkItem): string;
export function linkedChatWorkItems(rows: Row[], items: WorkItem[]): WorkItem[];
export function prepareEstimateRequest(snapshot: Snapshot, chatUrl: string, expectedItems: string[]): { chat: Chat; items: WorkItem[]; message: string };
