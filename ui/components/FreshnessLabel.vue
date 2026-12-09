<template>
  <button
    v-tooltip="tip"
    type="button"
    class="freshness-label"
    :class="{ 'freshness-label--warning': warning }"
    :aria-label="accessibleLabel"
  >
    <time v-if="observed" :datetime="observed">{{ label }}</time>
    <span v-else>{{ label }}</span>
  </button>
</template>
<script setup lang="ts">
import { computed } from "vue";
import type { Tooltip } from "../contracts";
import { vTooltip } from "../tooltip";
const props = withDefaults(
  defineProps<{
    /** Data source described by this observation, not its modification time. */
    source: string;
    /** Successful observations; missing entries make an aggregate incomplete. */
    records: {
      /** Time the source was successfully read. */
      observedAt?: string | null;
      /** Whether the provider retained last-known data. */
      stale?: boolean;
    }[];
    /** Shared dashboard clock in epoch milliseconds. */
    now: number;
    /** Age at which an observation becomes stale, in milliseconds. */
    maxAge?: number;
    /** Source-specific read errors, coverage or attempted-read diagnostics. */
    detail?: string;
  }>(),
  { maxAge: 600_000, detail: "" },
);
const times = computed(() =>
  props.records
    .map((record) => Date.parse(record.observedAt || ""))
    .filter((time) => Number.isFinite(time) && time <= props.now),
);
const oldest = computed(() =>
  times.value.length ? Math.min(...times.value) : undefined,
);
const observed = computed(() =>
  oldest.value === undefined ? undefined : new Date(oldest.value).toISOString(),
);
const incomplete = computed(() => times.value.length < props.records.length);
const cached = computed(
  () => times.value.length > 0 && props.records.some((record) => record.stale),
);
const expired = computed(
  () => oldest.value !== undefined && props.now - oldest.value >= props.maxAge,
);
const warning = computed(
  () => cached.value || expired.value || incomplete.value,
);
const age = computed(() => {
  if (oldest.value === undefined) return "Not yet observed";
  const seconds = Math.floor((props.now - oldest.value) / 1000);
  if (seconds < 10) return "Updated just now";
  if (seconds < 60) return `Updated ${String(seconds)} secs ago`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60)
    return `Updated ${String(minutes)} ${minutes === 1 ? "min" : "mins"} ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24)
    return `Updated ${String(hours)} ${hours === 1 ? "hour" : "hours"} ago`;
  const days = Math.floor(hours / 24);
  return `Updated ${String(days)} ${days === 1 ? "day" : "days"} ago`;
});
const label = computed(
  () =>
    (cached.value ? "Cached · " : expired.value ? "Stale · " : "") +
    age.value +
    (incomplete.value && times.value.length ? " · Partly unknown" : ""),
);
const accessibleLabel = computed(() => props.source + ": " + label.value);
const tip = computed<Tooltip>(() => ({
  role: "tooltip",
  source: "Data freshness",
  title: props.source,
  accent: warning.value ? "amber" : "gray",
  fields: [
    ["Freshness", label.value],
    [
      props.records.length > 1 ? "Oldest successful observation" : "Observed",
      oldest.value === undefined
        ? "No valid successful observation recorded."
        : new Date(oldest.value).toLocaleString(),
    ],
    ...(props.detail
      ? [["Read details", props.detail] as [string, string]]
      : []),
  ],
  note:
    "Time since Radar observed this source, not when the underlying work changed." +
    (cached.value ? " Last-known data was retained by the provider." : "") +
    (incomplete.value
      ? " Some records have no valid observation; the displayed age covers only known observations."
      : ""),
}));
</script>
<style scoped>
.freshness-label {
  display: inline-flex;
  align-items: center;
  min-block-size: var(--target-size-min);
  max-inline-size: 100%;
  padding: var(--space-1) var(--space-2);
  margin-block: var(--space-1);
  border: 1px solid var(--line);
  border-radius: 0.375rem;
  color: var(--gray);
  background: var(--surface);
  font-size: 0.75rem;
  font-weight: 600;
  line-height: 1.5;
  text-align: start;
  overflow-wrap: anywhere;
}
.freshness-label--warning {
  color: var(--amber);
  border-color: currentColor;
}
@media (forced-colors: active) {
  .freshness-label--warning {
    color: CanvasText;
    border-style: dashed;
  }
}
</style>
