<template>
  <div class="refresh-controls" role="group" aria-label="Refresh controls">
    <button
      v-tooltip="automaticTip"
      class="refresh-controls__toggle"
      type="button"
      role="switch"
      aria-label="Automatic refresh"
      :aria-checked="enabled"
      :aria-disabled="toggleUnavailable"
      :aria-busy="saving"
      @click="toggle"
    >
      <span class="refresh-controls__track" aria-hidden="true">
        <span class="refresh-controls__thumb"></span>
      </span>
      <span>Auto-refresh</span>
      <span class="refresh-controls__state" aria-live="polite">{{
        toggleLabel
      }}</span>
    </button>
    <button
      v-tooltip="manualTip"
      class="refresh-controls__manual"
      type="button"
      :aria-disabled="manualUnavailable"
      :aria-busy="refreshing"
      @click="refresh"
    >
      <span
        class="refresh-controls__icon"
        :class="{ 'refresh-controls__icon--busy': refreshing }"
        aria-hidden="true"
        ><SignalIcon kind="refresh"
      /></span>
      <span aria-live="polite">{{ manualLabel }}</span>
    </button>
  </div>
</template>
<script setup lang="ts">
import { computed } from "vue";
import type { Tooltip } from "../contracts";
import { vTooltip } from "../tooltip";
const props = defineProps<{
  /** Whether the saved dashboard has loaded and preferences can be changed. */
  loaded: boolean;
  /** Persisted automatic polling preference. */
  enabled: boolean;
  /** Whether a manual or scheduled snapshot request is running. */
  refreshing: boolean;
  /** Whether the polling preference is being saved. */
  saving: boolean;
  /** Current snapshot freshness, cache and cooldown information. */
  timestamp: string;
  /** Current live chat activity observation or failure. */
  activityFreshness: string;
}>();
const emit = defineEmits<{
  /** Requests persisting the opposite automatic polling preference. */
  toggle: [];
  /** Requests the existing manual refresh action. */
  refresh: [];
}>();
const toggleUnavailable = computed(() => !props.loaded || props.saving);
const manualUnavailable = computed(() => !props.loaded || props.refreshing);
const stateLabel = computed(() => (props.enabled ? "On" : "Off"));
const toggleLabel = computed(() =>
  props.saving ? "Saving..." : stateLabel.value,
);
const manualLabel = computed(() =>
  !props.loaded
    ? "Loading..."
    : props.refreshing
      ? "Refreshing..."
      : "Refresh now",
);
const automaticTip = computed<Tooltip>(() => ({
  role: "tooltip",
  source: "Refresh controls",
  title: "Automatic refresh",
  accent: props.enabled ? "green" : "gray",
  fields: [
    ["State", props.saving ? "Saving preference..." : stateLabel.value],
    [
      "PRs & work",
      "While visible, checks one PR per minute with up to 5s jitter; work items are checked every 10 minutes. Cooldowns and error backoff can extend these intervals.",
    ],
    [
      "Chat activity",
      "Checks every 2s while visible; failures back off. Permission or sign-in failures pause polling until you use Refresh now.",
    ],
    ["Snapshot", props.timestamp],
    ["Live activity", props.activityFreshness],
  ],
  note: "Switching off stops scheduled refreshes, not an in-flight request. Refresh now still works. GitHub contribution reads use a one-hour cache.",
}));
const manualTip = computed<Tooltip>(() => ({
  role: "tooltip",
  source: "Refresh controls",
  title: "Refresh now",
  accent: "gray",
  fields: [
    [
      "Action",
      "Requests all selected PRs and work items, Copilot discovery, live chat activity and GitHub contributions, even with auto-refresh off.",
    ],
    [
      "Availability",
      !props.loaded
        ? "Loading saved snapshot..."
        : props.refreshing
          ? "A snapshot refresh is in progress."
          : "Ready to request a refresh.",
    ],
    ["Snapshot", props.timestamp],
    ["Live activity", props.activityFreshness],
  ],
  note: "Refresh respects provider cooldowns. Snapshot refresh is blocked while a confirmation is open. Requests within one minute reuse the saved snapshot; GitHub contributions use a one-hour cache.",
}));
const toggle = () => {
  if (!toggleUnavailable.value) emit("toggle");
};
const refresh = () => {
  if (!manualUnavailable.value) emit("refresh");
};
</script>
<style scoped>
.refresh-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  --signal-icon-size: 1rem;
}
.refresh-controls__toggle,
.refresh-controls__manual {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-block-size: 2.75rem;
  padding: var(--space-2) var(--space-3);
  font-weight: 600;
}
.refresh-controls__toggle {
  background: var(--surface);
}
.refresh-controls__toggle[aria-checked="true"] {
  border-color: var(--green);
}
.refresh-controls__track {
  display: inline-flex;
  align-items: center;
  inline-size: 2rem;
  block-size: 1.125rem;
  padding: 0.125rem;
  border: 1px solid var(--gray);
  border-radius: 1rem;
  background: var(--gray);
}
.refresh-controls__thumb {
  inline-size: 0.75rem;
  block-size: 0.75rem;
  border-radius: 50%;
  background: var(--canvas-background);
}
.refresh-controls__toggle[aria-checked="true"] .refresh-controls__track {
  justify-content: end;
  background: var(--green);
  border-color: var(--green);
}
.refresh-controls__state {
  min-inline-size: 1.5rem;
  color: var(--gray);
  font-size: 0.6875rem;
}
.refresh-controls__toggle[aria-checked="true"] .refresh-controls__state {
  color: var(--green);
}
.refresh-controls__manual {
  border-color: var(--refresh-accent);
  color: var(--refresh-accent);
  background: color-mix(
    in srgb,
    var(--refresh-accent) 8%,
    var(--canvas-background)
  );
}
.refresh-controls__toggle:hover:not([aria-disabled="true"]),
.refresh-controls__manual:hover:not([aria-disabled="true"]) {
  border-color: currentColor;
  background: color-mix(in srgb, currentColor 12%, var(--canvas-background));
}
.refresh-controls__toggle[aria-disabled="true"],
.refresh-controls__manual[aria-disabled="true"] {
  opacity: 0.6;
  cursor: wait;
}
.refresh-controls__icon {
  display: inline-flex;
}
.refresh-controls__icon--busy {
  animation: refresh-controls-spin 1.2s linear infinite;
}
@keyframes refresh-controls-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .refresh-controls__icon--busy {
    animation: none;
  }
}
@media (forced-colors: active) {
  .refresh-controls__track {
    background: Canvas;
    border-color: ButtonText;
  }
  .refresh-controls__thumb {
    background: ButtonText;
  }
  .refresh-controls__toggle[aria-checked="true"] .refresh-controls__track {
    background: Highlight;
    border-color: Highlight;
  }
  .refresh-controls__toggle[aria-checked="true"] .refresh-controls__thumb {
    background: HighlightText;
  }
}
</style>
