<script setup lang="ts">
import { computed, useId } from "vue";
import { readinessArcs } from "../../.github/extensions/scheduling-work/model.mjs";
import type { Color, Tooltip } from "../contracts";
import { vTooltip } from "../tooltip";
const props = defineProps<{
  /** Recorded checks grouped by semantic status. */
  counts: Record<Color, number>;
}>();
const id = useId();
const arcs = computed(() => readinessArcs(props.counts));
const tip = computed<Tooltip>(() => ({
  source: "PR readiness",
  title: String(props.counts.red) + " checks need action",
  fields: [
    ["Passing", props.counts.green, "green"],
    ["Pending", props.counts.amber, "amber"],
    ["Need action", props.counts.red, "red"],
    ["Unknown / N/A", props.counts.gray, "gray"],
  ],
  note: "The center counts red checks, not builds, work items, or percentage complete.",
}));
const mask = computed(() =>
  arcs.value.length > 1 ? `url(#${id})` : undefined,
);
</script>
<template>
  <svg
    v-tooltip="tip"
    class="readiness-ring"
    viewBox="0 0 72 72"
    role="img"
    tabindex="0"
    :aria-label="`${counts.green} pass, ${counts.amber} pending, ${counts.red} need action, ${counts.gray} unknown or not applicable`"
  >
    <defs v-if="arcs.length > 1">
      <mask
        :id="id"
        maskUnits="userSpaceOnUse"
        x="0"
        y="0"
        width="72"
        height="72"
      >
        <rect width="72" height="72" fill="white" />
        <path
          v-for="arc in arcs"
          :key="arc.color"
          :d="arc.separator || undefined"
          stroke="black"
          stroke-width="2"
        />
      </mask>
    </defs>
    <g :mask="mask">
      <path
        v-for="arc in arcs"
        :key="arc.color"
        :d="arc.d"
        :fill="`var(--${arc.color})`"
        fill-rule="evenodd"
      />
    </g>
    <text class="readiness-ring__svg-text" x="36" y="35" text-anchor="middle">
      {{ counts.red }}
    </text>
    <text
      x="36"
      y="45"
      text-anchor="middle"
      class="readiness-ring__caption readiness-ring__svg-text"
    >
      <tspan x="36">need</tspan>
      <tspan x="36" dy="9">action</tspan>
    </text>
  </svg>
</template>
<style scoped>
.readiness-ring {
  inline-size: 5.75rem;
  block-size: 5.75rem;
  flex: none;
}
.readiness-ring .readiness-ring__svg-text {
  fill: var(--canvas-text);
  font: 600 1.1875rem var(--font-sans, system-ui);
}
.readiness-ring .readiness-ring__svg-text.readiness-ring__caption {
  font-size: 0.35625rem;
  font-weight: 500;
  fill: var(--gray);
}
.readiness-ring:focus-visible {
  outline: 2px solid var(--color-focus-outline, #0969da);
  outline-offset: 0.1875rem;
  border-radius: 50%;
}
</style>
