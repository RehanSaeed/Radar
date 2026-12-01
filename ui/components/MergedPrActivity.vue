<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import type { z } from "zod";
import type { Day } from "../contracts";
import { errorMessage, request } from "../client";
import { prActivitySchema } from "../schemas";
import ActivityCalendar from "./ActivityCalendar.vue";
import SafeLink from "./SafeLink.vue";
import RepositoryPicker from "./RepositoryPicker.vue";

const props = defineProps<{
  /** Repository URLs from configured project rows, offered before account discovery. */
  repositories: string[];
}>();
const id = useId();
const titleId = id + "-title";
const audienceId = id + "-audience";
const intervalId = id + "-interval";
const repository = ref("");
const audience = ref("mine");
const months = ref(3);
const loading = ref(false);
const error = ref("");
const result = ref<z.infer<typeof prActivitySchema>>();
const resultKey = ref("");
const selectionKey = computed(() =>
  JSON.stringify([repository.value.trim(), audience.value, months.value]),
);
const current = computed(() =>
  resultKey.value === selectionKey.value ? result.value : undefined,
);
const selected = ref<string | null>(null);
watch(selectionKey, () => {
  selected.value = null;
  error.value = "";
});
const days = computed<Day[]>(() => {
  if (!current.value) return [];
  const counts = new Map<string, NonNullable<Day["events"]>>();
  for (const pr of current.value.prs) {
    const date = pr.mergedAt.slice(0, 10);
    const events = counts.get(date) || [];
    events.push({
      id: pr.url,
      date,
      kind: "#" + String(pr.id) + " " + pr.title,
      source: pr.url,
    });
    counts.set(date, events);
  }
  const result: Day[] = [];
  for (
    const date = new Date(current.value.start + "T00:00:00Z");
    date.toISOString().slice(0, 10) <= current.value.end;
    date.setUTCDate(date.getUTCDate() + 1)
  ) {
    const key = date.toISOString().slice(0, 10);
    const events = counts.get(key) || [];
    result.push({ date: key, count: events.length, events });
  }
  return result;
});
const visiblePrs = computed(() => {
  const prs = current.value?.prs || [];
  return selected.value
    ? prs.filter((pr) => pr.mergedAt.slice(0, 10) === selected.value)
    : prs.slice(0, 5);
});
const summary = computed(() => {
  if (!current.value) return "";
  const prefix = current.value.partial ? "At least " : "";
  return `${prefix}${String(current.value.prs.length)} merged PRs · ${current.value.start} to ${current.value.end} (UTC)`;
});
const listTitle = computed(() =>
  selected.value ? "Merged on " + selected.value + " (UTC)" : "Latest merged",
);
const load = async () => {
  if (loading.value) return;
  const key = selectionKey.value;
  if (!repository.value) {
    error.value = "Select a repository before loading activity.";
    return;
  }
  loading.value = true;
  error.value = "";
  result.value = undefined;
  try {
    const next = await request("/pr-activity", prActivitySchema, "POST", {
      repository: repository.value.trim(),
      audience: audience.value,
      months: months.value,
    });
    if (key === selectionKey.value) {
      result.value = next;
      resultKey.value = key;
      selected.value = null;
    }
  } catch (failure) {
    if (key === selectionKey.value)
      error.value = "Merged PR activity unavailable: " + errorMessage(failure);
  } finally {
    loading.value = false;
  }
};
const buttonLabel = computed(() =>
  loading.value ? "Loading..." : "Load activity",
);
</script>
<template>
  <section class="merged-activity" :aria-labelledby="titleId">
    <h2 :id="titleId">Merged pull requests</h2>
    <RepositoryPicker v-model="repository" :repositories="props.repositories" />
    <form class="merged-activity__filters" @submit.prevent="load">
      <label class="merged-activity__field" :for="audienceId"
        >Whose PRs
        <select :id="audienceId" v-model="audience">
          <option value="mine">Mine</option>
          <option value="all">All</option>
        </select>
      </label>
      <label class="merged-activity__field" :for="intervalId"
        >Time interval
        <select :id="intervalId" v-model="months">
          <option :value="3">Last 3 months</option>
          <option :value="6">Last 6 months</option>
          <option :value="12">Last 12 months</option>
        </select>
      </label>
      <button type="submit" :disabled="loading">
        {{ buttonLabel }}
      </button>
    </form>
    <p class="u-muted">
      Mine uses the selected provider's signed-in account. Change filters, then
      load activity. Results are cached for up to 5 minutes.
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="current" aria-live="polite">
      <p>{{ summary }}</p>
      <p v-if="current.partial" role="status">
        Partial history: the 2,000-PR read limit was reached. Counts are lower
        bounds, not complete totals.
      </p>
      <div
        class="merged-activity__heatmap"
        aria-label="Merged pull request calendar"
      >
        <ActivityCalendar
          :days="days"
          :prefix="id + '-merged'"
          unit="merged PRs"
          :selected="selected"
          selectable
          @select="selected = $event.date"
        />
      </div>
      <h3>{{ listTitle }}</h3>
      <button v-if="selected" type="button" @click="selected = null">
        Show latest merged
      </button>
      <ul>
        <li v-for="pr in visiblePrs" :key="pr.url">
          <SafeLink :href="pr.url">#{{ pr.id }} {{ pr.title }}</SafeLink>
          · {{ pr.mergedAt }}
        </li>
      </ul>
      <p v-if="!visiblePrs.length">
        No merged PRs returned for this selection.
      </p>
      <p class="u-muted">
        Observed {{ current.observedAt }}. UTC dates, not local dates.
      </p>
    </div>
    <p v-else-if="!loading && !error" class="u-muted">
      Load a repository to see merged PR history.
    </p>
    <p v-if="loading" role="status">Loading merged PR history...</p>
  </section>
</template>
<style scoped>
.merged-activity__filters {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  align-items: end;
}
.merged-activity__field {
  display: grid;
  gap: var(--space-2);
  min-inline-size: 0;
}
.merged-activity {
  min-inline-size: 0;
  margin-block: var(--space-4) var(--space-5);
}
.merged-activity__heatmap {
  overflow-x: auto;
  padding-block: var(--space-3);
}
</style>
