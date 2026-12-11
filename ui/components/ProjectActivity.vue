<template>
  <figure class="project-activity" :aria-labelledby="titleId">
    <h2 :id="titleId" class="project-activity__heading">Contributions</h2>
    <div class="project-activity__freshness">
      <div v-if="adoEnabled">
        <span>Azure DevOps </span>
        <FreshnessLabel
          source="Azure DevOps contributions"
          :records="adoObservations"
          :now="now"
          :max-age="3_600_000"
          :detail="adoError"
        />
      </div>
      <div v-if="githubEnabled">
        <span>GitHub </span>
        <FreshnessLabel
          source="GitHub contributions"
          :records="githubObservations"
          :now="now"
          :max-age="3_600_000"
          :detail="githubError"
        />
      </div>
    </div>
    <fieldset class="project-activity__sources">
      <legend class="u-visually-hidden">Contribution sources</legend>
      <label :for="id + '-ado'" class="project-activity__source">
        <input :id="id + '-ado'" v-model="adoEnabled" type="checkbox" />
        Azure DevOps
      </label>
      <label :for="id + '-github'" class="project-activity__source">
        <input :id="id + '-github'" v-model="githubEnabled" type="checkbox" />
        GitHub
      </label>
    </fieldset>
    <p class="u-muted">{{ scopeNotice }}</p>
    <div
      v-if="anyEnabled"
      class="project-activity__calendar"
      aria-label="Combined contributions calendar"
    >
      <ActivityCalendar
        :days="combinedDays"
        :prefix="id + '-activity'"
        unit="contributions"
        :sources="selectedSources"
        :selected="selectedDate"
        selectable
        @select="selectedDate = $event.date"
      />
    </div>
    <p v-else role="status">Select a source to show contributions.</p>
    <div v-if="anyEnabled" class="project-activity__details" aria-live="polite">
      <template v-if="selected">
        <strong>{{ selected.date }} · {{ selectedCount }}</strong>
        <ul class="project-activity__events">
          <li v-for="event in entries" :key="event.url + event.label">
            <SafeLink :href="event.url">{{ event.label }}</SafeLink>
          </li>
        </ul>
        <p v-if="selected.count === 0">
          No events returned for this day. This does not establish that no work
          occurred.
        </p>
      </template>
    </div>
    <p v-if="notice" class="u-muted" role="status">{{ notice }}</p>
  </figure>
</template>
<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { githubCalendar } from "../../provider/model.mjs";
import type { Day, GithubActivity } from "../contracts";
import type { AdoActivity } from "../../provider/calendar.mjs";
import { calendarTooltip } from "../presentation";
const props = defineProps<{
  /** Full displayed UTC date range, independent of conversation filters. */
  days: Day[];
  /** Signed-in user's historical Azure DevOps activity in configured repositories. */
  adoActivity?: AdoActivity;
  /** Explicit failure from loading Azure DevOps history, if any. */
  adoError?: string;
  /** Optional validated GitHub contribution history and its provenance. */
  githubActivity?: GithubActivity;
  /** Explicit failure from loading GitHub activity, if any. */
  githubError?: string;
  /** Shared dashboard clock used to age each independent contribution source. */
  now: number;
}>();
const adoObservations = computed(() => [props.adoActivity || {}]);
const githubObservations = computed(() => [props.githubActivity || {}]);
const id = useId();
const titleId = id + "-title";
const adoEnabled = ref(true);
const githubEnabled = ref(true);
const anyEnabled = computed(() => adoEnabled.value || githubEnabled.value);
const selectedDate = ref<string | null>(null);
const selected = computed(() =>
  combinedDays.value.find((day) => day.date === selectedDate.value),
);
const selectedCount = computed(() =>
  selected.value?.count === null
    ? "total unavailable"
    : String(selected.value?.count) + " contributions",
);
const entries = computed(() =>
  selected.value
    ? calendarTooltip(selected.value, "contributions", selectedSources.value)
        .entries
    : [],
);
const github = computed(() => githubCalendar(props.githubActivity, props.days));
const selectedSources = computed(() =>
  githubEnabled.value ? github.value?.sources : undefined,
);
const combinedDays = computed(() =>
  props.days.map((day, index) => {
    const adoDay = props.adoActivity?.days.find(
      (item) => item.date === day.date,
    );
    const adoCount = adoEnabled.value
      ? props.adoActivity?.partial || props.adoActivity?.stale
        ? null
        : (adoDay?.count ?? null)
      : 0;
    const githubCount = githubEnabled.value
      ? (github.value?.days[index]?.count ?? null)
      : 0;
    return {
      date: day.date,
      count:
        adoCount === null || githubCount === null
          ? null
          : adoCount + githubCount,
      events: adoEnabled.value ? adoDay?.events : [],
    };
  }),
);
const scopeNotice = computed(() => {
  const sources: string[] = [];
  if (adoEnabled.value)
    sources.push(
      "Your Azure DevOps PRs, requested builds and comments on PRs you created or review in configured repositories",
    );
  if (githubEnabled.value)
    sources.push(
      "GitHub account contributions across all accessible repositories",
    );
  return (
    sources.join(" + ") +
    (sources.length
      ? ". Dates are UTC; unavailable totals are not zero. Available records only; service retention and permissions can limit history."
      : "")
  );
});
const githubNotice = computed(() =>
  githubEnabled.value
    ? props.githubError ||
      (!github.value
        ? "GitHub contribution history has not been loaded."
        : github.value.partial
          ? "GitHub history is partial or last-known; some private activity may be unavailable."
          : "")
    : "",
);
const notice = computed(() => {
  const messages = [githubNotice.value];
  if (adoEnabled.value) {
    if (props.adoError) messages.push(props.adoError);
    if (!props.adoActivity)
      messages.push(
        "Azure DevOps history has not been loaded. The first read scans historical PR comments and may take some time.",
      );
    else if (props.adoActivity.partial || props.adoActivity.stale)
      messages.push(
        "Azure DevOps history is incomplete or last-known; totals are unavailable, not zero. Known events are listed when selecting a day.",
        ...props.adoActivity.errors,
      );
  }
  return messages.filter(Boolean).join(" ");
});
</script>
<style scoped>
.project-activity {
  margin: var(--space-6) 0 0;
}
.project-activity__heading {
  margin-block-end: var(--space-4);
}
.project-activity__sources {
  display: flex;
  gap: var(--space-4);
  flex-wrap: wrap;
  border: 0;
  padding: 0;
  margin: 0 0 var(--space-3);
}
.project-activity__freshness {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-4);
  margin-block-end: var(--space-3);
  font-size: 0.75rem;
}
.project-activity__source {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-block-size: var(--target-size-min);
  cursor: pointer;
}
.project-activity__source input {
  flex: none;
  min-inline-size: 0;
  inline-size: var(--target-size-min);
  block-size: var(--target-size-min);
  margin: 0;
}
.project-activity__calendar {
  margin-block: var(--space-4);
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
