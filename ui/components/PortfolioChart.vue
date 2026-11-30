<script setup lang="ts">
import { computed } from "vue";
import { visibleColumns } from "../../.github/extensions/scheduling-work/model.mjs";
import { colors } from "../presentation";
import type { Color, Column, Row, Signal, Tooltip } from "../contracts";
import { vTooltip } from "../tooltip";
const props = defineProps<{ rows: Row[]; columns: Column[] }>();
const emit = defineEmits<{ filter: [value: { key: Signal; color: Color }] }>();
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
      return { key, label, counts };
    }),
);
function tip(label: string, count: number, color: Color): Tooltip {
  return {
    source: "Signal distribution",
    title: label,
    fields: [
      ["Selected PRs", props.rows.length],
      ["Count", count, color],
    ],
    note: "Counts, not estimated progress. Select to filter chat cards.",
  };
}
</script>
<template>
  <figure class="viz reveal visible" aria-labelledby="portfolioTitle">
    <h2 id="portfolioTitle">{{ bars.length }} signals. Every selected PR.</h2>
    <div
      class="portfolio-chart"
      role="group"
      aria-label="Signal distribution by distinct pull request"
    >
      <div v-for="bar in bars" :key="bar.key" class="portfolio-row">
        <span>{{ bar.label }}</span>
        <div class="portfolio-segments">
          <template v-for="color in colors" :key="color">
            <button
              v-if="bar.counts[color]"
              v-tooltip="tip(bar.label, bar.counts[color], color)"
              type="button"
              :class="color"
              :style="{
                width:
                  (bar.counts[color] / Math.max(1, rows.length)) * 100 + '%',
              }"
              :aria-label="`${bar.label}: ${bar.counts[color]} ${color}. Filter chats.`"
              @click="emit('filter', { key: bar.key, color })"
            ></button>
          </template>
        </div>
        <small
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
