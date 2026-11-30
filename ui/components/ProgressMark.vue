<script setup lang="ts">
import { computed } from "vue";
import { workProgress } from "../../.github/extensions/scheduling-work/model.mjs";
import type { WorkItem } from "../contracts";
const props = defineProps<{
  /** Completed and remaining estimates; missing values keep progress unknown. */
  items: WorkItem[];
  /** Whether to render in a work-summary row instead of overlaying a badge. */
  inline?: boolean;
}>();
const percent = computed(() => workProgress(props.items));
const label = computed(
  () => String(percent.value) + "% of estimated work completed",
);
</script>
<template>
  <progress
    v-if="percent !== null"
    class="progress-mark"
    :class="{ 'progress-mark--inline': inline }"
    :value="percent"
    max="100"
    :aria-label="label"
  >
    {{ percent }}%
  </progress>
  <span
    v-else
    class="progress-mark progress-mark--unknown"
    role="img"
    aria-label="Work progress unavailable: missing estimates are not zero"
  ></span>
</template>
<style scoped>
.progress-mark {
  position: absolute;
  inset-inline-start: 0.3125rem;
  inset-inline-end: 0.3125rem;
  inset-block-end: 2px;
  block-size: 0.1875rem;
  border-radius: 2px;
  background: var(--line);
  overflow: hidden;
}
.progress-mark.progress-mark--unknown {
  display: none;
}
.progress-mark {
  appearance: none;
  border: 0;
  color: var(--green);
}
.progress-mark::-webkit-progress-bar {
  background: var(--line);
}
.progress-mark::-webkit-progress-value {
  background: var(--green);
}
.progress-mark::-moz-progress-bar {
  background: var(--green);
}
.progress-mark--inline {
  position: relative;
  inset: auto;
  inline-size: 2.5rem;
  min-inline-size: 0;
  flex: 0 1 2.5rem;
}
</style>
