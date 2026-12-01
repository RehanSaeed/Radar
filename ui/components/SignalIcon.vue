<script setup lang="ts">
import { computed } from "vue";
const props = defineProps<{
  /** Supported control, icon or issue kind selecting its behavior. */
  kind: string;
}>();
const circle = computed(() =>
  props.kind === "person" ? { cx: 13, cy: 7, r: 4 } : { cx: 9, cy: 6, r: 3 },
);
const paths: Record<string, string[]> = {
  copy: ["M8 8h13v13H8z", "M16 8V3H3v13h5"],
  bug: [
    "M8 9h8v7a4 4 0 0 1-8 0z",
    "M9 9V7a3 3 0 0 1 6 0v2M12 9v11",
    "M9 5 7 3M15 5l2-2M8 11 4 9M8 14H3M8 17l-4 3M16 11l4-2M16 14h5M16 17l4 3",
  ],
  build: ["M14 4l6 6-3 3-2-2-7 9-4-4 9-7-2-2z"],
  reviewers: [
    "M16 20v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2",
    "M17 4a4 4 0 0 1 0 8",
    "M22 20v-2a4 4 0 0 0-3-3.87",
  ],
  comments: [
    "M21 11a8 8 0 0 1-8 8H7l-5 3V10a8 8 0 0 1 8-8h3a8 8 0 0 1 8 9z",
    "M7 8h9M7 12h6",
  ],
  presence: ["M12 2l8 3v6c0 5-4 8-8 11-4-3-8-6-8-11V5z", "M8 11l3 3 5-6"],
  diff: [
    "M3 3h18v18H3z",
    "M12 3v18M6 8h3M7.5 6.5v3M15 8h3M5 18l4-5 3 3M14 18l3-4 3 4",
  ],
  autocomplete: [
    "M6 3v11a5 5 0 0 0 5 5h7",
    "M15 15l4 4-4 4",
    "M6 8h10a3 3 0 0 0 3-3V3",
  ],
  screenshots: ["M3 4h18v16H3z", "M3 16l5-6 5 5 3-4 5 6"],
  requested: ["M3 10v5h4l12 5V4L7 10z", "M7 15l2 7h3l-2-6"],
  person: ["M20 21v-2a7 7 0 0 0-14 0v2"],
  power: ["M12 2v10", "M5.6 5.6a9 9 0 1 0 12.8 0"],
  fix: [
    "M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.77 3.77z",
  ],
  estimates: [
    "M8 3H4v18h16V3h-4",
    "M8 2h8v4H8z",
    "M8 11h8M8 15h5",
    "M16 14l3 3-3 3M19 17h-6",
  ],
  refresh: [
    "M20 7v5h-5",
    "M4 17v-5h5",
    "M6.1 7a7 7 0 0 1 11.6-2L20 8M4 16l2.3 3A7 7 0 0 0 17.9 17",
  ],
  pause: ["M8 4v16M16 4v16"],
};
</script>
<template>
  <svg
    class="signal-icon"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path v-for="d in paths[kind] || paths.person" :key="d" :d="d" />
    <circle v-if="kind === 'person' || kind === 'reviewers'" v-bind="circle" />
  </svg>
</template>
<style scoped>
.signal-icon {
  flex: none;
}
.signal-icon {
  inline-size: var(--signal-icon-size, 1.25rem);
  block-size: var(--signal-icon-size, 1.25rem);
}
</style>
