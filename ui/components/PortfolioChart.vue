<template>
  <figure class="portfolio-chart__body" :aria-labelledby="titleId">
    <h2 :id="titleId">{{ bars.length }} signals. Every selected PR.</h2>
    <div
      class="portfolio-chart__body"
      role="group"
      aria-label="Signal distribution by distinct pull request"
    >
      <div v-for="bar in bars" :key="bar.key" class="portfolio-chart__row">
        <span>{{ bar.label }}</span>
        <svg class="portfolio-chart__segments" aria-hidden="true">
          <rect
            v-for="segment in bar.segments"
            :key="segment.color"
            class="portfolio-chart__segment"
            :class="statusClass(segment.color)"
            :x="segment.x"
            y="0"
            :width="segment.width"
            height="100%"
          />
        </svg>
        <div
          class="portfolio-chart__note"
          role="group"
          :aria-label="bar.label + ' filters'"
        >
          <button
            v-for="segment in bar.filters"
            :key="segment.color"
            v-tooltip="tip(bar.label, segment.count, segment.color)"
            class="portfolio-chart__button"
            type="button"
            :disabled="!segment.count"
            :aria-label="`${bar.label}: ${segment.count} ${segment.color}. Filter chats.`"
            @click="emit('filter', { key: bar.key, color: segment.color })"
          >
            {{ segment.count }} {{ segment.label }}
          </button>
        </div>
      </div>
    </div>
    <figcaption>
      Each strip counts up to {{ rows.length }} distinct PRs. Inapplicable
      screenshot comparisons are omitted. Segment lengths encode counts, never
      estimated progress. Use the status buttons below each strip to filter
      cards; hover or focus for exact counts.
    </figcaption>
  </figure>
</template>
<script setup lang="ts">
import { computed, useId } from "vue";
import { visibleColumns } from "../../provider/model.mjs";
import { colors, statusClass } from "../presentation";
import type {
  Color,
  Column,
  ReadinessFilter,
  Row,
  Tooltip,
} from "../contracts";
import { vTooltip } from "../tooltip";
const props = defineProps<{
  /** Distinct verified pull request records in the selected scope. */
  rows: Row[];
  /** Supported readiness signal order and display labels. */
  columns: Column[];
}>();
const emit = defineEmits<{
  /** Emitted with the signal and semantic status to filter conversations. */
  filter: [value: ReadinessFilter];
}>();
const titleId = useId();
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
      const labels = {
        green: "pass",
        amber: "pending",
        red: "action",
        gray: "unknown / N/A",
      };
      const filters = colors.map((color) => ({
        color,
        count: counts[color],
        label: labels[color],
      }));
      return { key, label, segments, filters };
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
<style scoped>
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
.portfolio-chart__note {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-1);
}
.portfolio-chart__button {
  padding: var(--space-1) var(--space-2);
  font-size: 0.75rem;
}
.portfolio-chart__button:hover:enabled {
  background: var(--surface);
}
.portfolio-chart__button:disabled {
  cursor: default;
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
.portfolio-chart__segment {
  fill: var(--status);
}
</style>
