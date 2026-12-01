import { columns, readinessArcs, visibleColumns } from "./pr-status.mjs";
import {
  refreshInterval,
  workItemRefreshInterval,
  refreshSelection,
  refreshProjectSelection,
  prUrl
} from "./requests.mjs";
import {
  isRemovedWorkItem,
  prPresentation,
  reviewApprovalColor,
  reviewApprovalText
} from "./pr-status.mjs";
import { dashboardGroups, selectedGroupRows, groupChatPrs } from "./groups.mjs";
import { activityCalendar, githubCalendar } from "./calendar.mjs";
import {
  chatActivity,
  groupSessions,
  parseResult,
  parseNativeValue,
  parseNativeResult
} from "./discovery.mjs";
import { autocompleteArguments, changeAutocomplete } from "./autocomplete.mjs";
import { validateConfig } from "./config.mjs";
import {
  light,
  commentAuthors,
  reviewParticipants,
  classify,
  evidenceDetails
} from "./evidence.mjs";
import { workItemRecord } from "./work-record.mjs";
import {
  remainingWorkTotal,
  workProgress,
  workGrid,
  workMosaic,
  workTypePresentation,
  groupWorkItems,
  retainWorkItems
} from "./work.mjs";
function connectionInterrupted(error) {
  let message = error;
  if (typeof error !== "string") {
    message = error !== null && typeof error === "object" && "message" in error ? error.message : "";
  }
  return /pending response rejected since connection got disposed|connection (?:got |was )?disposed|connection (?:closed|lost)|not connected/i.test(
    typeof message === "string" ? message : ""
  );
}
async function retryInterruptedRead(read, report, pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))) {
  try {
    return await read();
  } catch (error) {
    if (!connectionInterrupted(error)) throw error;
    await report(error);
    await pause(1e3);
    return read();
  }
}
function retainChecks(checks, previous, keys, observedAt, revision) {
  const retained = { ...checks };
  for (const key of keys) {
    if (!previous?.[key]) continue;
    retained[key] = {
      ...previous[key],
      stale: true,
      observedAt: previous[key].observedAt || observedAt,
      revision: previous[key].revision || revision,
      refreshError: checks[key]?.detail
    };
  }
  return retained;
}
export {
  activityCalendar,
  autocompleteArguments,
  changeAutocomplete,
  chatActivity,
  classify,
  columns,
  commentAuthors,
  connectionInterrupted,
  dashboardGroups,
  evidenceDetails,
  githubCalendar,
  groupChatPrs,
  groupSessions,
  groupWorkItems,
  isRemovedWorkItem,
  light,
  parseNativeResult,
  parseNativeValue,
  parseResult,
  prPresentation,
  prUrl,
  readinessArcs,
  refreshInterval,
  refreshProjectSelection,
  refreshSelection,
  remainingWorkTotal,
  retainChecks,
  retainWorkItems,
  retryInterruptedRead,
  reviewApprovalColor,
  reviewApprovalText,
  reviewParticipants,
  selectedGroupRows,
  validateConfig,
  visibleColumns,
  workGrid,
  workItemRecord,
  workItemRefreshInterval,
  workMosaic,
  workProgress,
  workTypePresentation
};
