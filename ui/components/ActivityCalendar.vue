<script setup lang="ts">
import { computed } from "vue";
import type { Day, GithubSource } from "../contracts";
import { calendarTooltip } from "../presentation";
import { vTooltip, showTooltip } from "../tooltip";
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  days: Day[];
  prefix: string;
  unit: string;
  selected?: string | null;
  selectable?: boolean;
  sources?: GithubSource[];
}>();
const emit = defineEmits<{ select: [day: Day] }>();
const max = computed(() =>
  Math.max(1, ...props.days.map((day) => day.count || 0)),
);
const months = computed(() => {
  let prior = "";
  return props.days
    .filter((_, index) => index % 7 === 0)
    .map((day) => {
      const month = new Intl.DateTimeFormat(undefined, {
        month: "short",
        timeZone: "UTC",
      }).format(new Date(day.date + "T00:00:00Z"));
      const label = month !== prior ? month : "";
      prior = month;
      return { date: day.date, label };
    });
});
function select(day: Day, event: MouseEvent) {
  if (props.selectable) emit("select", day);
  else if (event.currentTarget instanceof Element)
    showTooltip(
      event.currentTarget,
      calendarTooltip(day, props.unit, props.sources),
    );
}
</script>
<template>
  <div class="calendar-frame">
    <div class="calendar-months" aria-hidden="true">
      <span v-for="month in months" :key="month.date">{{ month.label }}</span>
    </div>
    <div class="calendar-body">
      <div class="calendar-weekdays" aria-hidden="true">
        <span
          v-for="(label, index) in ['', 'Mon', '', 'Wed', '', 'Fri', '']"
          :key="index"
          >{{ label }}</span
        >
      </div>
      <div class="heatmap-grid">
        <button
          v-for="day in days"
          :id="prefix + '-day-' + day.date"
          :key="day.date"
          v-tooltip="calendarTooltip(day, unit, sources)"
          class="heat-day"
          type="button"
          :data-level="
            day.count ? Math.min(4, Math.ceil((day.count / max) * 4)) : 0
          "
          :aria-label="`${day.date}: ${day.count === null ? 'not returned' : day.count + ' ' + unit} (UTC)`"
          :aria-pressed="selectable ? selected === day.date : undefined"
          @click="select(day, $event)"
        ></button>
      </div>
    </div>
    <div class="calendar-key" aria-hidden="true">
      <span>{{ days[0]?.date }} · Less</span
      ><span
        v-for="level in 5"
        :key="level"
        class="heat-day"
        :data-level="level - 1"
      ></span
      ><span>More · {{ days.at(-1)?.date }}</span>
    </div>
  </div>
</template>
