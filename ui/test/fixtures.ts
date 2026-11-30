import { columns } from "../../.github/extensions/scheduling-work/model.mjs";
import type { Chat, Row, Snapshot } from "../contracts";
export const chat: Chat = {
  id: "owner",
  url: "ghapp://session/owner",
  name: "Synthetic chat",
};
export const other: Chat = {
  id: "other",
  url: "ghapp://session/other",
  name: "Related chat",
};
export const row = (overrides: Partial<Row> = {}): Row => {
  return {
    id: 1,
    title: "Synthetic PR",
    url: "https://example.test/pr/1",
    status: "Active",
    head: "revision",
    workItemIds: [1],
    sessions: [chat],
    checks: {
      build: {
        color: "red",
        text: "1 failed",
        detail: "Synthetic build evidence",
      },
      autocomplete: { color: "red", text: "Off" },
      reviewers: { color: "amber", text: "1 required approval remaining" },
      comments: { color: "green", text: "0 active comments" },
      presence: { color: "gray", text: "Unknown" },
      requested: { color: "green", text: "Assigned" },
      screenshots: { color: "gray", text: "Not applicable" },
      diff: { color: "gray", text: "Not applicable" },
    },
    ...overrides,
  };
};
export const snapshot = (overrides: Partial<Snapshot> = {}): Snapshot => {
  return {
    config: null,
    columns,
    rows: [row()],
    groups: [
      {
        id: "project",
        name: "Synthetic project",
        url: "ghapp://session/project",
        kind: "Coordinator",
        chats: [chat, other],
      },
    ],
    workItems: [
      {
        id: 1,
        title: "Synthetic work",
        url: "https://example.test/work/1",
        type: "Task",
        state: "Active",
        remainingWork: 2,
        originalEstimate: 4,
        completedWork: 2,
      },
    ],
    errors: [],
    updatedAt: new Date().toISOString(),
    autoRefreshEnabled: false,
    ...overrides,
  };
};
