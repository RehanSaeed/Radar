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
const offset = computed(() => {
  const first = props.days.at(0);
  return first ? new Date(first.date + "T00:00:00Z").getUTCDay() : 0;
});
const months = computed(() => {
  let prior = "";
  const weeks = Array.from(
    { length: Math.ceil((props.days.length + offset.value) / 7) },
    (_, index) => {
      const day = props.days.at(Math.max(0, index * 7 - offset.value));
      if (!day) return { date: String(index), label: "" };
      const month = new Intl.DateTimeFormat(undefined, {
        month: "short",
        timeZone: "UTC",
      }).format(new Date(day.date + "T00:00:00Z"));
      const label = month !== prior ? month : "";
      prior = month;
      return { date: day.date, label };
    },
  );
  let nextLabel = Number.POSITIVE_INFINITY;
  for (let index = weeks.length - 1; index >= 0; index--) {
    const week = weeks[index];
    if (!week.label) continue;
    if (nextLabel - index < 3) week.label = "";
    else nextLabel = index;
  }
  return weeks;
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
<template>
  <div class="activity-calendar">
    <div class="activity-calendar__calendar-months" aria-hidden="true">
      <span v-for="month in months" :key="month.date">{{ month.label }}</span>
    </div>
    <div class="activity-calendar__calendar-body">
      <div class="activity-calendar__calendar-weekdays" aria-hidden="true">
        <span
          v-for="(label, index) in ['', 'Mon', '', 'Wed', '', 'Fri', '']"
          :key="index"
          >{{ label }}</span
        >
      </div>
      <div class="activity-calendar__grid">
        <span
          v-for="blank in offset"
          :key="'blank-' + blank"
          class="activity-calendar__blank"
          aria-hidden="true"
        ></span>
        <button
          v-for="cell in cells"
          :id="prefix + '-day-' + cell.day.date"
          :key="cell.day.date"
          v-tooltip="calendarTooltip(cell.day, unit, sources)"
          class="activity-calendar__day"
          type="button"
          :data-level="cell.level"
          :aria-label="cell.label"
          :aria-pressed="cell.pressed"
          @click="select(cell.day, $event)"
        ></button>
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
<style scoped>
.activity-calendar__grid {
  display: grid;
  grid-auto-flow: column;
  grid-template-rows: repeat(7, var(--calendar-cell-size));
  grid-auto-columns: var(--calendar-cell-size);
  gap: var(--space-1);
  inline-size: max-content;
}
.activity-calendar__day {
  padding: 0;
  border-radius: 0.1875rem;
  inline-size: var(--calendar-cell-size);
  block-size: var(--calendar-cell-size);
  border: 1px solid #1f23281a;
  background: var(--surface);
}
.activity-calendar__day[data-level="1"] {
  background: #aceebb;
}
.activity-calendar__day[data-level="2"] {
  background: #4ac26b;
}
.activity-calendar__day[data-level="3"] {
  background: #2da44e;
}
.activity-calendar__day[data-level="4"] {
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
  margin-block-start: 0.625rem;
  font-size: 0.6875rem;
  color: var(--gray);
}
.activity-calendar {
  --calendar-cell-size: 0.875rem;
  --calendar-week-size: calc(var(--calendar-cell-size) + var(--space-1));
  border: 1px solid var(--line);
  border-radius: 0.375rem;
  padding: var(--space-4);
  inline-size: max-content;
}
.activity-calendar__calendar-months {
  display: grid;
  grid-auto-flow: column;
  grid-auto-columns: var(--calendar-week-size);
  block-size: 1.5rem;
  padding-inline-start: 1.875rem;
  font-size: 0.6875rem;
  color: var(--gray);
}
.activity-calendar__calendar-body {
  display: flex;
  gap: var(--space-2);
}
.activity-calendar__calendar-weekdays {
  display: grid;
  grid-template-rows: repeat(7, var(--calendar-cell-size));
  gap: var(--space-1);
  font-size: 0.625rem;
  color: var(--gray);
  inline-size: 1.375rem;
}
</style>
