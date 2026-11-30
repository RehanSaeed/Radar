<script setup lang="ts">
import { computed } from "vue";
import { workProgress } from "../../.github/extensions/scheduling-work/model.mjs";
import type { WorkItem } from "../contracts";
const props = defineProps<{ items: WorkItem[] }>();
const percent = computed(() => workProgress(props.items));
</script>
<template>
  <span
    class="badge-progress"
    :class="{ unknown: percent === null }"
    role="progressbar"
    :aria-label="
      percent === null
        ? 'Work progress unavailable: completed or remaining estimates are missing'
        : percent + '% of estimated work completed'
    "
    :aria-valuemin="percent === null ? undefined : 0"
    :aria-valuemax="percent === null ? undefined : 100"
    :aria-valuenow="percent ?? undefined"
    :aria-valuetext="
      percent === null ? 'Unknown; missing estimates are not zero' : undefined
    "
  >
    <span v-if="percent !== null" :style="{ width: percent + '%' }"></span>
  </span>
</template>
