import { computed, onMounted, onUnmounted, ref } from "vue";
import { connectionInterrupted, refreshInterval } from "../provider/model.mjs";
import { errorMessage, request, retryFailedAvatars } from "./client";
import type { Activity, Snapshot } from "./contracts";
import {
  activitySchema,
  adoActivitySchema,
  githubActivitySchema,
  preferencesSchema,
  snapshotSchema,
} from "./schemas";
export const permissionError = (message: string) => {
  return /permission|\bdenied\b|user rejected|approval required|authentication|sign.in|unauthorized|forbidden/i.test(
    message,
  );
};
export const useDashboard = () => {
  const state = ref<Snapshot>();
  const activity = ref<Activity>();
  const autoRefreshEnabled = ref(true);
  const refreshing = ref(false);
  const savingPreference = ref(false);
  const refreshError = ref("");
  const githubError = ref("");
  const adoError = ref("");
  let adoInFlight = false;
  const activityFreshness = ref("Checking live chat activity...");
  const failures = ref(0);
  const stopped = ref(false);
  const clock = ref(Date.now());
  const mutationOpen = ref(false);
  let disposed = false,
    activityInFlight = false,
    githubInFlight = false;
  const isDisposed = () => disposed;
  let activityFailures = 0,
    activityPaused = false;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let activityTimer: ReturnType<typeof setTimeout> | undefined;
  let clockTimer: ReturnType<typeof setInterval> | undefined;
  const errors = computed(() => [
    ...(state.value?.errors || []),
    ...(refreshError.value ? [refreshError.value] : []),
  ]);
  const timestamp = computed(() => {
    const snapshot = state.value;
    if (!snapshot) return refreshError.value || "Loading saved snapshot...";
    const stale = [
      ...snapshot.rows,
      ...snapshot.workItems,
      ...snapshot.rows.flatMap((row) => Object.values(row.checks)),
    ].filter((record) => record.stale);
    const observed = stale
      .map((record) => Date.parse(record.observedAt || ""))
      .filter(Number.isFinite);
    const oldest = observed.length ? Math.min(...observed) : null;
    const cached =
      stale.length ||
      clock.value - Date.parse(snapshot.updatedAt || "") > 600000 ||
      failures.value ||
      snapshot.errors.length;
    const prefix = !autoRefreshEnabled.value
      ? "Automatic refresh off. "
      : (snapshot.nextRefreshAt || 0) > clock.value
        ? "Azure DevOps cooldown until " +
          new Date(snapshot.nextRefreshAt || 0).toLocaleTimeString() +
          ". "
        : stopped.value
          ? "Polling paused: permission or sign-in needed. "
          : errors.value.some(connectionInterrupted)
            ? "Azure DevOps connection interrupted; retrying read-only refreshes with backoff. "
            : failures.value
              ? "Refresh failed; retrying with backoff. "
              : "ADO auto-refresh: one PR per minute; work items every 10 minutes while visible. ";
    return (
      prefix +
      (cached
        ? "Some displayed values are cached" +
          (oldest
            ? "; oldest observation " + new Date(oldest).toLocaleString()
            : "") +
          ". "
        : "") +
      "Last dashboard refresh: " +
      (snapshot.updatedAt
        ? new Date(snapshot.updatedAt).toLocaleString()
        : "not yet refreshed")
    );
  });
  const schedule = () => {
    clearTimeout(pollTimer);
    if (
      !disposed &&
      autoRefreshEnabled.value &&
      !document.hidden &&
      !stopped.value
    ) {
      const delay =
        Math.min(3600000, refreshInterval * 2 ** failures.value) +
        Math.floor(Math.random() * 5000);
      pollTimer = setTimeout(
        () => void update(),
        Math.max(delay, (state.value?.nextRefreshAt || 0) - Date.now()),
      );
    }
  };
  const scheduleActivity = () => {
    clearTimeout(activityTimer);
    if (
      !disposed &&
      autoRefreshEnabled.value &&
      !document.hidden &&
      !activityPaused
    ) {
      activityTimer = setTimeout(
        () => void pollActivity(),
        Math.min(300000, 2000 * 2 ** activityFailures),
      );
    }
  };
  const pollActivity = async (manual = false) => {
    if (
      disposed ||
      activityInFlight ||
      activityPaused ||
      (!autoRefreshEnabled.value && !manual)
    )
      return;
    if (document.hidden && !manual) {
      activityFreshness.value =
        "Chat activity pauses while this page is hidden.";
      return;
    }
    activityInFlight = true;
    try {
      const next = await request("/activity", activitySchema);
      if (isDisposed()) return;
      clock.value = Date.now();
      activity.value = next;
      activityFailures = 0;
      activityFreshness.value =
        "Chat activity: checked every 2s · last observed " +
        new Date(next.observedAt).toLocaleTimeString() +
        (next.scope === "coordinated_sessions"
          ? ". The host reports only this project's coordinated sessions; other chats may have no live status."
          : ".") +
        " Animated dots indicate working, not percentage complete.";
    } catch (error) {
      if (isDisposed()) return;
      activity.value = undefined;
      activityFailures++;
      activityPaused = permissionError(errorMessage(error));
      activityFreshness.value =
        "Live chat activity unavailable: " +
        errorMessage(error) +
        (activityPaused
          ? " Use Refresh now after permission/sign-in is restored."
          : " Retrying with backoff; working animations are paused.");
    } finally {
      activityInFlight = false;
      scheduleActivity();
    }
  };
  const updateAdo = async (manual = false) => {
    if (
      disposed ||
      !state.value ||
      adoInFlight ||
      (!autoRefreshEnabled.value && !manual)
    )
      return;
    adoInFlight = true;
    try {
      const next = await request("/ado-activity", adoActivitySchema, "POST");
      if (!isDisposed()) {
        clock.value = Date.now();
        state.value.adoActivity = next;
        adoError.value = "";
      }
    } catch (error) {
      if (!isDisposed()) {
        if (state.value.adoActivity) state.value.adoActivity.stale = true;
        adoError.value =
          "Azure DevOps contribution history unavailable: " +
          errorMessage(error);
      }
    } finally {
      adoInFlight = false;
    }
  };
  const updateGithub = async (manual = false) => {
    void updateAdo(manual);
    if (
      disposed ||
      !state.value ||
      githubInFlight ||
      (!autoRefreshEnabled.value && !manual)
    )
      return;
    githubInFlight = true;
    try {
      const next = await request(
        "/github-activity",
        githubActivitySchema,
        "POST",
      );
      if (!isDisposed()) {
        clock.value = Date.now();
        state.value.githubActivity = next;
        githubError.value = "";
      }
    } catch (error) {
      if (!isDisposed()) {
        if (state.value.githubActivity) state.value.githubActivity.stale = true;
        githubError.value =
          "GitHub activity unavailable: " +
          errorMessage(error) +
          (state.value.githubActivity
            ? " Showing last-known contributions."
            : "");
      }
    } finally {
      githubInFlight = false;
    }
  };
  const load = async () => {
    try {
      const next = await request("/state", snapshotSchema);
      if (isDisposed()) return;
      clock.value = Date.now();
      state.value = next;
      autoRefreshEnabled.value = next.autoRefreshEnabled !== false;
      if (autoRefreshEnabled.value) {
        if (
          !next.updatedAt ||
          Date.now() - Date.parse(next.updatedAt) > refreshInterval
        )
          void update();
        else {
          schedule();
          void updateGithub();
        }
        void pollActivity();
      } else
        activityFreshness.value = "Automatic chat-activity refresh is off.";
    } catch (error) {
      if (!disposed) {
        refreshError.value = errorMessage(error);
        failures.value++;
        stopped.value = permissionError(refreshError.value);
        schedule();
      }
    }
  };
  const update = async (manual = false) => {
    if (disposed || (!autoRefreshEnabled.value && !manual)) return;
    if (!state.value) {
      await load();
      return;
    }
    void updateGithub(manual);
    if (mutationOpen.value || (state.value.nextRefreshAt || 0) > Date.now()) {
      schedule();
      return;
    }
    if (
      refreshing.value ||
      (document.hidden && !manual) ||
      (stopped.value && !manual)
    )
      return;
    refreshing.value = true;
    try {
      const next = await request(
        "/refresh" + (manual ? "?manual=true" : ""),
        snapshotSchema,
        "POST",
      );
      if (isDisposed()) return;
      clock.value = Date.now();
      // A parallel contribution read must not be overwritten by an older PR snapshot.
      if (
        state.value.githubActivity &&
        (!next.githubActivity ||
          Date.parse(state.value.githubActivity.observedAt || "") >
            Date.parse(next.githubActivity.observedAt || ""))
      )
        next.githubActivity = state.value.githubActivity;
      if (
        state.value.adoActivity &&
        (!next.adoActivity ||
          Date.parse(state.value.adoActivity.observedAt) >
            Date.parse(next.adoActivity.observedAt))
      )
        next.adoActivity = state.value.adoActivity;
      state.value = next;
      refreshError.value = "";
      failures.value = next.errors.length ? failures.value + 1 : 0;
      stopped.value = next.errors.some(permissionError);
    } catch (error) {
      if (isDisposed()) return;
      failures.value++;
      refreshError.value = "Refresh failed: " + errorMessage(error);
      stopped.value = permissionError(errorMessage(error));
    } finally {
      refreshing.value = false;
      schedule();
    }
  };
  const refreshNow = () => {
    stopped.value = false;
    activityPaused = false;
    retryFailedAvatars();
    void pollActivity(true);
    void update(true);
  };
  const toggleRefresh = async () => {
    if (savingPreference.value) return;
    savingPreference.value = true;
    const previous = autoRefreshEnabled.value;
    autoRefreshEnabled.value = !previous;
    clearTimeout(pollTimer);
    clearTimeout(activityTimer);
    try {
      await request("/preferences", preferencesSchema, "POST", {
        autoRefreshEnabled: autoRefreshEnabled.value,
      });
      if (!autoRefreshEnabled.value)
        activityFreshness.value = "Automatic chat-activity refresh is off.";
      else {
        void update();
        void pollActivity();
      }
    } catch (error) {
      autoRefreshEnabled.value = previous;
      refreshError.value =
        "Could not save refresh preference: " + errorMessage(error);
    } finally {
      savingPreference.value = false;
      schedule();
      scheduleActivity();
    }
  };
  const visibility = () => {
    clearTimeout(pollTimer);
    clearTimeout(activityTimer);
    if (document.hidden) {
      activity.value = undefined;
      activityFreshness.value =
        "Chat activity pauses while this page is hidden.";
    } else {
      if (!stopped.value) void update();
      void pollActivity();
    }
  };
  onMounted(() => {
    void load();
    clockTimer = setInterval(() => {
      clock.value = Date.now();
    }, 10000);
    document.addEventListener("visibilitychange", visibility);
  });
  onUnmounted(() => {
    disposed = true;
    clearTimeout(pollTimer);
    clearTimeout(activityTimer);
    clearInterval(clockTimer);
    document.removeEventListener("visibilitychange", visibility);
  });
  return {
    state,
    activity,
    autoRefreshEnabled,
    refreshing,
    savingPreference,
    refreshError,
    errors,
    githubError,
    adoError,
    activityFreshness,
    timestamp,
    clock,
    mutationOpen,
    refreshNow,
    toggleRefresh,
  };
};
