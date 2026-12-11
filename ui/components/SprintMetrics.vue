<template>
  <div v-if="current.length" class="sprint-metrics">
    <section
      v-for="(sprint, index) in current"
      :key="sprint.key"
      :aria-labelledby="'sprint-title-' + index"
      class="sprint-metrics__sprint"
    >
      <h3 :id="'sprint-title-' + index" class="sprint-metrics__title">
        {{ sprint.name }} · {{ sprint.team }}
      </h3>
      <FreshnessLabel source="Sprint" :records="observations" :now="now" />
      <p class="sprint-metrics__days">
        <strong>{{ sprint.remaining }}/{{ sprint.workingDates.length }}</strong>
        working days remaining
      </p>
      <p class="sprint-metrics__note">
        Team days off are not available through the Azure DevOps MCP.
      </p>
      <div v-if="sprint.capacity" class="sprint-metrics__capacity">
        <p class="sprint-metrics__person">
          <PersonAvatar :person="sprint.capacity.person" />
          <strong>{{ sprint.capacity.person.name }}</strong>
        </p>
        <svg
          class="sprint-metrics__bar"
          :class="{ 'sprint-metrics__bar--over': sprint.over }"
          viewBox="0 0 100 12"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <rect class="sprint-metrics__fill" :width="sprint.fill" height="12" />
          <line
            class="sprint-metrics__marker"
            :x1="sprint.marker"
            :x2="sprint.marker"
            y1="0"
            y2="12"
            vector-effect="non-scaling-stroke"
          />
        </svg>
        <p class="sprint-metrics__hours">
          <span class="u-visually-hidden"
            >Assigned work and personal capacity:
          </span>
          {{ hours.format(sprint.capacity.assigned) }} of
          {{ hours.format(sprint.capacity.total) }} h
          <strong v-if="sprint.over"> · Over capacity</strong>
        </p>
      </div>
      <p v-else class="sprint-metrics__hours">Personal capacity unavailable</p>
    </section>
  </div>
</template>
<script setup lang="ts">
import { computed } from "vue";
import type { Sprint } from "../../provider/sprint.mjs";

const props = defineProps<{
  /** Current Azure Boards sprints and, where available, personal capacity. */
  sprints?: Sprint[];
  /** Live clock in milliseconds; used to count today in the user's calendar. */
  now: number;
  /** Successful sprint read, absent when returned summaries are incomplete. */
  observedAt?: string | null;
}>();
const observations = computed(() => [{ observedAt: props.observedAt }]);
const hours = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
const calendar = new Intl.DateTimeFormat("sv-SE", {
  calendar: "iso8601",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const current = computed(() => {
  const today = calendar.format(props.now);
  return (props.sprints ?? [])
    .filter(({ finish }) => finish >= today)
    .map((sprint) => {
      const { assigned, total } = sprint.capacity ?? { assigned: 0, total: 0 };
      const max = Math.max(assigned, total);
      return {
        ...sprint,
        remaining: sprint.workingDates.filter((day) => day >= today).length,
        over: assigned > total,
        fill: max ? (100 * assigned) / max : 0,
        marker: max ? Math.min(99, Math.max(1, (100 * total) / max)) : 1,
      };
    });
});
</script>
<style scoped>
.sprint-metrics {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-block-end: var(--space-4);
}
.sprint-metrics__sprint {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
  align-items: center;
  gap: var(--space-2) var(--space-4);
  flex: 1 1 25rem;
  min-inline-size: 0;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--line);
  border-radius: 0.5rem;
  background: var(--canvas-background);
}
.sprint-metrics__title {
  grid-column: 1 / -1;
  margin: 0;
  font-size: 0.875rem;
  overflow-wrap: anywhere;
}
.sprint-metrics__days,
.sprint-metrics__note,
.sprint-metrics__person,
.sprint-metrics__hours {
  margin: 0;
}
.sprint-metrics__note {
  color: var(--gray);
  font-size: 0.8125rem;
}
.sprint-metrics__days strong {
  display: block;
  font-size: 1.5rem;
  font-variant-numeric: tabular-nums;
}
.sprint-metrics__capacity {
  display: grid;
  gap: var(--space-2);
  max-inline-size: 16rem;
}
.sprint-metrics__person {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  overflow-wrap: anywhere;
}
.sprint-metrics__bar {
  display: block;
  inline-size: 100%;
  block-size: 0.75rem;
  border-radius: 0.125rem;
  background: var(--surface);
  color: var(--green);
}
.sprint-metrics__bar--over {
  color: var(--red);
}
.sprint-metrics__fill {
  fill: currentColor;
}
.sprint-metrics__marker {
  stroke: var(--canvas-text);
  stroke-width: 2px;
}
.sprint-metrics__hours {
  font-size: 0.875rem;
}
@media (forced-colors: active) {
  .sprint-metrics__bar {
    forced-color-adjust: none;
    border: 1px solid CanvasText;
    color: Highlight;
    background: Canvas;
  }
  .sprint-metrics__marker {
    stroke: CanvasText;
  }
}
</style>
