import type { Snapshot, Row, FixKind, FixInput, Chat } from "../../../ui/contracts";
export function fixAvailable(row: Row, kind: FixKind): boolean;
export function prepareFixRequest(snapshot: Snapshot, input: FixInput): { chat: Chat; message: string };
