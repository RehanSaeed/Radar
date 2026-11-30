import { computed, onMounted, onUnmounted, ref } from "vue";
import {
  connectionInterrupted,
  refreshInterval,
} from "../.github/extensions/scheduling-work/model.mjs";
import { errorMessage, request } from "./client";
import type { Activity, GithubActivity, Snapshot } from "./contracts";

export function permissionError(message: string) {
  return /permission|\bdenied\b|user rejected|approval required|authentication|sign.in|unauthorized|forbidden/i.test(
    message,
  );
}

export function useDashboard() {
  const state = ref<Snapshot>();
  const activity = ref<Activity>();
  const autoRefreshEnabled = ref(true);
  const refreshing = ref(false);
  const savingPreference = ref(false);
  const refreshError = ref("");
  const githubError = ref("");
  const activityFreshness = ref("Checking live chat activity...");
  const failures = ref(0);
  const stopped = ref(false);
  const clock = ref(Date.now());
  const mutationOpen = ref(false);
  let disposed = false,
    activityInFlight = false,
    githubInFlight = false;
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
      snapshot.errors?.length;
    const prefix = !autoRefreshEnabled.value
      ? "Automatic refresh off. "
      : (snapshot.nextRefreshAt || 0) > clock.value
        ? "Azure DevOps cooldown until " +
          new Date(snapshot.nextRefreshAt!).toLocaleTimeString() +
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
      "Last refresh: " +
      (snapshot.updatedAt
        ? new Date(snapshot.updatedAt).toLocaleString()
        : "not yet refreshed")
    );
  });
  function schedule() {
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
  }
  function scheduleActivity() {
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
  }
  async function pollActivity(manual = false) {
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
      const next = await request<Activity>("/activity");
      if (disposed) return;
      activity.value = next;
      activityFailures = 0;
      activityFreshness.value =
        "Chat activity: checked every 2s · last observed " +
        new Date(next.observedAt).toLocaleTimeString() +
        ". Animated dots indicate working, not percentage complete.";
    } catch (error) {
      if (disposed) return;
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
  }
  async function updateGithub(manual = false) {
    if (
      disposed ||
      !state.value ||
      githubInFlight ||
      (!autoRefreshEnabled.value && !manual)
    )
      return;
    githubInFlight = true;
    try {
      const next = await request<GithubActivity>("/github-activity", "POST");
      if (!disposed && state.value) {
        state.value.githubActivity = next;
        githubError.value = "";
      }
    } catch (error) {
      if (!disposed) {
        if (state.value?.githubActivity)
          state.value.githubActivity.stale = true;
        githubError.value =
          "GitHub activity unavailable: " +
          errorMessage(error) +
          (state.value?.githubActivity
            ? " Showing last-known contributions."
            : "");
      }
    } finally {
      githubInFlight = false;
    }
  }
  async function load() {
    try {
      const next = await request<Snapshot>("/state");
      if (disposed) return;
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
  }
  async function update(manual = false) {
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
      const next = await request<Snapshot>(
        "/refresh" + (manual ? "?manual=true" : ""),
        "POST",
      );
      if (disposed) return;
      // A parallel contribution read must not be overwritten by an older PR snapshot.
      if (
        state.value.githubActivity &&
        (!next.githubActivity ||
          Date.parse(state.value.githubActivity.observedAt || "") >
            Date.parse(next.githubActivity.observedAt || ""))
      )
        next.githubActivity = state.value.githubActivity;
      state.value = next;
      refreshError.value = "";
      failures.value = next.errors?.length ? failures.value + 1 : 0;
      stopped.value = next.errors?.some(permissionError) || false;
    } catch (error) {
      if (disposed) return;
      failures.value++;
      refreshError.value = "Refresh failed: " + errorMessage(error);
      stopped.value = permissionError(errorMessage(error));
    } finally {
      refreshing.value = false;
      schedule();
    }
  }
  function refreshNow() {
    stopped.value = false;
    activityPaused = false;
    void pollActivity(true);
    void update(true);
  }
  async function toggleRefresh() {
    if (savingPreference.value) return;
    savingPreference.value = true;
    const previous = autoRefreshEnabled.value;
    autoRefreshEnabled.value = !previous;
    clearTimeout(pollTimer);
    clearTimeout(activityTimer);
    try {
      await request("/preferences", "POST", {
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
  }
  function visibility() {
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
  }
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
    activityFreshness,
    timestamp,
    clock,
    mutationOpen,
    refreshNow,
    toggleRefresh,
  };
}
