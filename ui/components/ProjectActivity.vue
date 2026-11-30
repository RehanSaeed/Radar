<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { githubCalendar } from "../../.github/extensions/scheduling-work/model.mjs";
import type { Day, GithubActivity } from "../contracts";
import { calendarTooltip } from "../presentation";
import ActivityCalendar from "./ActivityCalendar.vue";
import SafeLink from "./SafeLink.vue";
const props = defineProps<{
  /** Recorded UTC days for the currently selected PR scope. */
  days: Day[];
  /** Optional validated GitHub contribution history and its provenance. */
  githubActivity?: GithubActivity;
  /** Explicit failure from loading GitHub activity, if any. */
  githubError?: string;
}>();
const id = useId();
const titleId = id + "-title";
const selectedDate = ref<string | null>(null);
const selected = computed(() =>
  props.days.find((day) => day.date === selectedDate.value),
);
const entries = computed(() =>
  selected.value
    ? calendarTooltip(selected.value, "recorded events").entries
    : [],
);
const github = computed(() => githubCalendar(props.githubActivity, props.days));
const notice = computed(
  () =>
    props.githubError ||
    (github.value?.partial
      ? "GitHub history is partial or last-known; some private activity may be unavailable."
      : ""),
);
</script>
<template>
  <figure class="project-activity" :aria-labelledby="titleId">
    <div class="project-activity__heading">
      <h2 :id="titleId">Project activity</h2>
    </div>
    <h3>Azure DevOps</h3>
    <div
      class="project-activity__calendar"
      aria-label="Recorded PR activity calendar"
    >
      <ActivityCalendar
        :days="days"
        :prefix="id + '-activity'"
        unit="recorded events"
        :selected="selectedDate"
        selectable
        @select="selectedDate = $event.date"
      />
    </div>
    <div class="project-activity__details" aria-live="polite">
      <template v-if="selected">
        <strong
          >{{ selected.date }} · {{ selected.count }} recorded events</strong
        >
        <ul class="project-activity__events">
          <li v-for="event in entries" :key="event.url + event.label">
            <SafeLink :href="event.url">{{ event.label }}</SafeLink>
          </li>
        </ul>
        <p v-if="!selected.count">
          No events returned for this day. This does not establish that no work
          occurred.
        </p>
      </template>
    </div>
    <h3>GitHub · Microsoft organizations</h3>
    <div
      class="project-activity__calendar"
      aria-label="Microsoft GitHub contributions calendar"
    >
      <ActivityCalendar
        v-if="github"
        :days="github.days"
        :prefix="id + '-github'"
        unit="GitHub contributions"
        :sources="github.sources"
      />
      <p v-else class="u-muted">
        GitHub contribution history has not been loaded.
      </p>
    </div>
    <p class="u-muted" role="status">{{ notice }}</p>
  </figure>
</template>
<style scoped>
.project-activity__heading {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-4);
  flex-wrap: wrap;
}
.project-activity__calendar {
  overflow-x: auto;
  padding: var(--space-3) 0;
}
.project-activity__details {
  padding: var(--space-2) 0;
  font-size: 0.75rem;
}
.project-activity__details:empty {
  display: none;
}
.project-activity__events {
  padding-inline-start: 1.25rem;
  columns: 2 13.75rem;
}
</style>
