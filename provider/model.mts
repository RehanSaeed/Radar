export { columns, readinessArcs, visibleColumns } from "./pr-status.mjs";
export {
    refreshInterval,
    workItemRefreshInterval,
    refreshSelection,
    refreshProjectSelection,
    prUrl,
} from "./requests.mjs";
export {
    isRemovedWorkItem,
    prPresentation,
    reviewApprovalColor,
    reviewApprovalText,
} from "./pr-status.mjs";
export { dashboardGroups, selectedGroupRows, groupChatPrs } from "./groups.mjs";
export { activityCalendar, githubCalendar } from "./calendar.mjs";
export {
    chatActivity,
    groupSessions,
    parseResult,
    parseNativeValue,
    parseNativeResult,
} from "./discovery.mjs";
export { autocompleteArguments, changeAutocomplete } from "./autocomplete.mjs";
export { validateConfig } from "./config.mjs";
export {
    light,
    commentAuthors,
    missingCommentAvatarReferences,
    reviewParticipants,
    classify,
    evidenceDetails,
} from "./evidence.mjs";
export { workItemRecord } from "./work-record.mjs";
export {
    remainingWorkTotal,
    storyTaskGroups,
    workProgress,
    workGrid,
    workMosaic,
    workTypePresentation,
    groupWorkItems,
    retainWorkItems,
} from "./work.mjs";

export function connectionInterrupted(error: unknown): boolean {
    let message: unknown = error;
    if (typeof error !== "string") {
        message =
            error !== null && typeof error === "object" && "message" in error
                ? error.message
                : "";
    }
    return /pending response rejected since connection got disposed|connection (?:got |was )?disposed|connection (?:closed|lost)|not connected/i.test(
        typeof message === "string" ? message : "",
    );
}

export async function retryInterruptedRead<T>(
    read: () => Promise<T>,
    report: (error: unknown) => void | Promise<void>,
    pause: (milliseconds: number) => Promise<void> = (milliseconds) =>
        new Promise((resolve) => setTimeout(resolve, milliseconds)),
): Promise<T> {
    try {
        return await read();
    } catch (error) {
        if (!connectionInterrupted(error)) throw error;
        await report(error);
        await pause(1000);
        return read();
    }
}

type RetainedCheck = {
    color?: string;
    text?: string;
    detail?: string;
    observedAt?: string;
    revision?: string;
    stale?: boolean;
    refreshError?: string;
};

export function retainChecks<T extends RetainedCheck>(
    checks: Partial<Record<string, T>>,
    previous: Partial<Record<string, T>> | null | undefined,
    keys: string[],
    observedAt?: string,
    revision?: string,
) {
    const retained: Partial<Record<string, T & RetainedCheck>> = { ...checks };
    for (const key of keys) {
        if (!previous?.[key]) continue;
        retained[key] = {
            ...previous[key],
            stale: true,
            observedAt: previous[key].observedAt || observedAt,
            revision: previous[key].revision || revision,
            refreshError: checks[key]?.detail,
        };
    }
    return retained;
}
