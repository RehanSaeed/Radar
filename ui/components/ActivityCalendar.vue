<template>
  <div class="activity-calendar">
    <div class="activity-calendar__months">
      <div
        v-for="month in months"
        :key="month.key"
        class="activity-calendar__month"
      >
        <div class="activity-calendar__month-label">{{ month.label }}</div>
        <div class="activity-calendar__weekdays" aria-hidden="true">
          <span v-for="label in weekdays" :key="label">{{ label }}</span>
        </div>
        <div class="activity-calendar__grid">
          <span
            v-for="offset in month.offset"
            :key="'offset-' + offset"
            aria-hidden="true"
          ></span>
          <button
            v-for="cell in month.cells"
            :id="prefix + '-day-' + cell.day.date"
            :key="cell.day.date"
            v-tooltip="calendarTooltip(cell.day, unit, sources)"
            class="activity-calendar__day"
            type="button"
            :data-level="cell.level"
            :data-missing="cell.day.count === null || undefined"
            :aria-label="cell.label"
            :aria-pressed="cell.pressed"
            @click="select(cell.day, $event)"
          ></button>
        </div>
      </div>
    </div>
    <div class="activity-calendar__calendar-key" aria-hidden="true">
      <span>{{ days[0]?.date }} · Less</span
      ><span
        v-for="level in 5"
        :key="level"
        class="activity-calendar__day"
        :data-level="level - 1"
      ></span
      ><span>More · {{ days.at(-1)?.date }}</span>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed } from "vue";
import type { Day, GithubSource } from "../contracts";
import { calendarTooltip } from "../presentation";
import { vTooltip, showTooltip } from "../tooltip";
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  /** UTC daily observations, preserving missing counts. */
  days: Day[];
  /** Instance-unique prefix for calendar control IDs. */
  prefix: string;
  /** Human-readable recorded activity units. */
  unit: string;
  /** Currently selected UTC date. */
  selected?: string | null;
  /** Whether activating a day selects it rather than only showing evidence. */
  selectable?: boolean;
  /** Returned GitHub organization calendars, including missing counts. */
  sources?: GithubSource[];
}>();
const emit = defineEmits<{
  /** Emitted with the recorded UTC day selected by the user. */
  select: [day: Day];
}>();
const max = computed(() =>
  Math.max(1, ...props.days.map((day) => day.count || 0)),
);
const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const months = computed(() => {
  const grouped = new Map<string, typeof cells.value>();
  for (const cell of cells.value) {
    const key = cell.day.date.slice(0, 7);
    const days = grouped.get(key) || [];
    days.push(cell);
    grouped.set(key, days);
  }
  return [...grouped].map(([key, days]) => {
    const first = days[0];
    const date = new Date(first.day.date + "T00:00:00Z");
    return {
      key,
      label: new Intl.DateTimeFormat(undefined, {
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      }).format(date),
      offset: date.getUTCDay(),
      cells: days,
    };
  });
});
const cells = computed(() =>
  props.days.map((day) => ({
    day,
    level: day.count ? Math.min(4, Math.ceil((day.count / max.value) * 4)) : 0,
    label: `${day.date}: ${day.count === null ? "not returned" : String(day.count) + " " + props.unit} (UTC)`,
    pressed: props.selectable ? props.selected === day.date : undefined,
  })),
);
const select = (day: Day, event: MouseEvent) => {
  if (props.selectable) emit("select", day);
  else if (event.currentTarget instanceof Element)
    showTooltip(
      event.currentTarget,
      calendarTooltip(day, props.unit, props.sources),
    );
};
</script>
<style scoped>
.activity-calendar__grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(var(--target-size-min), 1fr));
  grid-auto-rows: var(--target-size-min);
  gap: var(--space-1);
}
.activity-calendar__day {
  display: grid;
  place-items: center;
  padding: 0;
  inline-size: 100%;
  block-size: var(--target-size-min);
  border: 0;
  background: transparent;
}
.activity-calendar__day::before {
  content: "";
  box-sizing: border-box;
  border-radius: 0.1875rem;
  inline-size: 0.875rem;
  block-size: 0.875rem;
  border: 1px solid #1f23281a;
  background: var(--surface);
}
.activity-calendar__day[data-level="1"]::before {
  background: #aceebb;
}
.activity-calendar__day[data-level="2"]::before {
  background: #4ac26b;
}
.activity-calendar__day[data-level="3"]::before {
  background: #2da44e;
}
.activity-calendar__day[data-level="4"]::before {
  background: #116329;
}
.activity-calendar__day[aria-pressed="true"] {
  outline: 2px solid var(--color-focus-outline, #0969da);
  outline-offset: 2px;
}
.activity-calendar__calendar-key {
  display: flex;
  gap: 0.3125rem;
  align-items: center;
  flex-wrap: wrap;
  margin-block-start: 0.625rem;
  font-size: 0.6875rem;
  color: var(--gray);
}
.activity-calendar__calendar-key .activity-calendar__day {
  inline-size: 0.875rem;
  block-size: 0.875rem;
}
.activity-calendar {
  border: 1px solid var(--line);
  border-radius: 0.375rem;
  padding: var(--space-4);
  min-inline-size: 0;
}
.activity-calendar__months {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
  gap: var(--space-5);
}
.activity-calendar__month-label {
  margin-block-end: var(--space-2);
  font-size: 0.75rem;
  font-weight: 600;
}
.activity-calendar__weekdays {
  display: grid;
  grid-template-columns: repeat(7, minmax(var(--target-size-min), 1fr));
  gap: var(--space-1);
  font-size: 0.625rem;
  text-align: center;
  color: var(--gray);
  margin-block-end: var(--space-1);
}
.activity-calendar__day[data-missing]::before {
  background: var(--surface);
  border-style: dashed;
}
@media (forced-colors: active) {
  .activity-calendar__day::before {
    border-color: CanvasText;
  }
  .activity-calendar__day:not([data-level="0"])::before {
    background: Highlight;
    forced-color-adjust: none;
  }
}
</style>
