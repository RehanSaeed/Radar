<template>
  <svg
    class="value-bar"
    :viewBox="viewBox"
    preserveAspectRatio="none"
    aria-hidden="true"
  >
    <rect
      v-for="(segment, index) in segments"
      :key="index"
      :x="segment.offset"
      y="0"
      :width="segment.count"
      height="1"
      :fill="tint(segment.color)"
    />
  </svg>
</template>
<script setup lang="ts">
import { computed } from "vue";
import type { Color } from "../contracts";
import { tint } from "../presentation";
const props = defineProps<{
  /** Recorded counts, rendered proportionally without inline CSS. */
  parts: {
    /** Semantic recorded status; unknown is distinct from passing. */
    color: Color;
    /** Recorded count, not an estimated completion percentage. */
    count: number;
  }[];
  /** Optional fixed scale, including unfilled capacity. */
  maximum?: number;
}>();
const segments = computed(() => {
  let offset = 0;
  return props.parts.map((part) => {
    const segment = { ...part, offset };
    offset += part.count;
    return segment;
  });
});
const extent = computed(() =>
  Math.max(
    1,
    props.maximum ?? props.parts.reduce((sum, part) => sum + part.count, 0),
  ),
);
const viewBox = computed(() => `0 0 ${String(extent.value)} 1`);
</script>
<style scoped>
.value-bar {
  display: block;
  inline-size: 100%;
  block-size: 0.625rem;
  background: var(--surface);
}
</style>
