<script setup lang="ts">
import { computed } from "vue";
import { visibleColumns } from "../../.github/extensions/scheduling-work/model.mjs";
import { colors, statusClass } from "../presentation";
import type { Color, Column, Row, Signal, Tooltip } from "../contracts";
import { vTooltip } from "../tooltip";
const props = defineProps<{
  /** Distinct verified pull request records in the selected scope. */
  rows: Row[];
  /** Supported readiness signal order and display labels. */
  columns: Column[];
}>();
const emit = defineEmits<{
  /** Emitted with the signal and semantic status to filter conversations. */
  filter: [
    value: {
      /** Readiness signal key selecting the recorded observation. */
      key: Signal;
      /** Semantic recorded status; unknown is distinct from passing. */
      color: Color;
    },
  ];
}>();
const bars = computed(() =>
  props.columns
    .filter(([key, label]) =>
      props.rows.some(
        (row) => visibleColumns(row.checks, [[key, label]]).length,
      ),
    )
    .map(([key, label]) => {
      const counts = { green: 0, amber: 0, red: 0, gray: 0 };
      for (const row of props.rows)
        if (visibleColumns(row.checks, [[key, label]]).length)
          counts[row.checks[key].color]++;
      let offset = 0;
      const segments = colors.flatMap((color) => {
        const count = counts[color];
        const x = String((offset / Math.max(1, props.rows.length)) * 100) + "%";
        offset += count;
        return count
          ? [
              {
                color,
                count,
                x,
                width:
                  String((count / Math.max(1, props.rows.length)) * 100) + "%",
              },
            ]
          : [];
      });
      return { key, label, counts, segments };
    }),
);
const tip = (label: string, count: number, color: Color): Tooltip => {
  return {
    source: "Signal distribution",
    title: label,
    fields: [
      ["Selected PRs", props.rows.length],
      ["Count", count, color],
    ],
    note: "Counts, not estimated progress. Select to filter chat cards.",
  };
};
</script>
<template>
  <figure class="portfolio-chart__body" aria-labelledby="portfolioTitle">
    <h2 id="portfolioTitle">{{ bars.length }} signals. Every selected PR.</h2>
    <div
      class="portfolio-chart__body"
      role="group"
      aria-label="Signal distribution by distinct pull request"
    >
      <div v-for="bar in bars" :key="bar.key" class="portfolio-chart__row">
        <span>{{ bar.label }}</span>
        <svg
          class="portfolio-chart__segments"
          role="group"
          :aria-label="bar.label"
        >
          <foreignObject
            v-for="segment in bar.segments"
            :key="segment.color"
            :x="segment.x"
            y="0"
            :width="segment.width"
            height="100%"
          >
            <button
              v-tooltip="tip(bar.label, segment.count, segment.color)"
              class="portfolio-chart__button"
              type="button"
              :class="statusClass(segment.color)"
              :aria-label="`${bar.label}: ${segment.count} ${segment.color}. Filter chats.`"
              @click="emit('filter', { key: bar.key, color: segment.color })"
            ></button>
          </foreignObject>
        </svg>
        <small class="portfolio-chart__note"
          >{{ bar.counts.green }} pass · {{ bar.counts.amber }} pending ·
          {{ bar.counts.red }} action · {{ bar.counts.gray }} unknown /
          N/A</small
        >
      </div>
    </div>
    <figcaption>
      Each strip counts up to {{ rows.length }} distinct PRs. Inapplicable
      screenshot comparisons are omitted. Segment lengths encode counts, never
      estimated progress. Select a segment to filter cards; hover or focus for
      exact counts.
    </figcaption>
  </figure>
</template>
<style>
.portfolio-chart {
  padding: var(--space-5) 0;
}
.portfolio-chart__body {
  margin-block-start: var(--space-5);
  display: grid;
  gap: 1.125rem;
}
.portfolio-chart__row {
  display: grid;
  grid-template-columns: 11.875rem minmax(0, 1fr);
  gap: var(--space-2) 0.9375rem;
}
.portfolio-chart__row > .portfolio-chart__note {
  grid-column: 2;
}
.portfolio-chart__segments {
  display: flex;
  align-items: center;
  gap: 2px;
}
.portfolio-chart__segments .portfolio-chart__button {
  padding: 0;
  block-size: 1.125rem;
  min-inline-size: 0.1875rem;
  border: 0;
  border-radius: 2px;
  background: var(--status);
}
@media (max-width: 600px) {
  .portfolio-chart__row {
    grid-template-columns: 6.875rem minmax(0, 1fr);
  }
}
.portfolio-chart__segments {
  display: block;
  inline-size: 100%;
  block-size: 1.125rem;
}
.portfolio-chart__segments .portfolio-chart__button {
  inline-size: 100%;
  block-size: 100%;
  border-inline-end: 2px solid var(--canvas-background);
}
</style>
