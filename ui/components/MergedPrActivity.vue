<script setup lang="ts">
import { computed, ref, useId, watch } from "vue";
import type { z } from "zod";
import type { Day } from "../contracts";
import { errorMessage, request } from "../client";
import { prActivitySchema } from "../schemas";
import ActivityCalendar from "./ActivityCalendar.vue";
import SafeLink from "./SafeLink.vue";
import RepositoryPicker from "./RepositoryPicker.vue";
import SignalIcon from "./SignalIcon.vue";

const props = defineProps<{
  /** Repository URLs from configured project rows, offered before account discovery. */
  repositories: string[];
}>();
const id = useId();
const titleId = id + "-title";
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
  const count = current.value.prs.length;
  const unit = count === 1 ? "PR" : "PRs";
  return `${prefix}${String(count)} merged ${unit}`;
});
const observedLabel = computed(() =>
  current.value ? "Observed " + current.value.observedAt + ". UTC dates." : "",
);
const listTitle = computed(() =>
  selected.value ? "Merged on " + selected.value + " (UTC)" : "Latest merged",
);
let latestRequest = 0;
const load = async () => {
  const key = selectionKey.value;
  if (!repository.value.trim()) return;
  const requestId = ++latestRequest;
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
    if (requestId === latestRequest) loading.value = false;
  }
};
watch(selectionKey, () => void load());
const buttonLabel = computed(() =>
  loading.value ? "Loading..." : "Reload activity",
);
</script>
<template>
  <section class="merged-activity" :aria-labelledby="titleId">
    <h2 :id="titleId">Merged pull requests</h2>
    <div class="merged-activity__toolbar">
      <RepositoryPicker
        v-model="repository"
        :repositories="props.repositories"
      />
      <form class="merged-activity__filters" @submit.prevent="load">
        <select
          v-model="audience"
          class="merged-activity__control"
          aria-label="Whose PRs"
          title="PR authors"
        >
          <option value="mine">Mine</option>
          <option value="all">All</option>
        </select>
        <select
          v-model="months"
          class="merged-activity__control"
          aria-label="Time interval"
          title="Time interval"
        >
          <option :value="3">3 months</option>
          <option :value="6">6 months</option>
          <option :value="12">12 months</option>
        </select>
        <button
          class="merged-activity__control merged-activity__load"
          type="submit"
          :disabled="loading"
          :aria-label="buttonLabel"
          :title="buttonLabel"
        >
          <SignalIcon
            kind="refresh"
            :class="{ 'merged-activity__spin': loading }"
          />
        </button>
      </form>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="current" aria-live="polite">
      <p class="merged-activity__summary" :title="observedLabel">
        {{ summary }}
      </p>
      <p v-if="current.partial" role="status">
        Partial history: 2,000-PR limit reached. Counts are minimums.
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
    </div>
    <p v-if="loading" class="u-visually-hidden" role="status">
      Loading merged PR history...
    </p>
  </section>
</template>
<style scoped>
.merged-activity__toolbar,
.merged-activity__filters {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
}
.merged-activity__toolbar {
  margin-block: var(--space-2);
}
.merged-activity__control {
  min-block-size: 2rem;
  padding: var(--space-1) var(--space-2);
  font-size: 0.8125rem;
}
.merged-activity__load {
  display: grid;
  place-items: center;
  min-inline-size: 2rem;
  --signal-icon-size: 1rem;
}
.merged-activity__spin {
  animation: merged-activity-spin 1.2s linear infinite;
}
@keyframes merged-activity-spin {
  to {
    transform: rotate(360deg);
  }
}
@media (prefers-reduced-motion: reduce) {
  .merged-activity__spin {
    animation: none;
  }
}
.merged-activity__summary {
  font-size: 0.8125rem;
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
