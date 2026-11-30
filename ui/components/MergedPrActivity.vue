<script setup lang="ts">
import { computed, ref, watch } from "vue";
import type { z } from "zod";
import type { Day } from "../contracts";
import { errorMessage, request } from "../client";
import { prActivitySchema } from "../schemas";
import ActivityCalendar from "./ActivityCalendar.vue";
import SafeLink from "./SafeLink.vue";

const props = defineProps<{
  /** Repository URLs from configured project rows, offered without account discovery. */
  repositories: string[];
}>();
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
watch(
  () => props.repositories,
  (repositories) => {
    if (!repository.value) repository.value = repositories[0] || "";
  },
  { immediate: true },
);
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
  <section class="merged-activity" aria-labelledby="mergedTitle">
    <h3 id="mergedTitle" class="radar__heading">Merged pull requests</h3>
    <form class="merged-activity__filters" @submit.prevent="load">
      <label
        class="merged-activity__field merged-activity__repository"
        for="mergedRepository"
      >
        Repository
        <input
          id="mergedRepository"
          v-model="repository"
          class="radar__input merged-activity__repository-input"
          list="mergedRepositories"
          placeholder="owner/repository or Azure DevOps repository URL"
          required
          maxlength="1024"
        />
      </label>
      <datalist id="mergedRepositories">
        <option v-for="url in repositories" :key="url" :value="url"></option>
      </datalist>
      <label class="merged-activity__field" for="mergedAudience"
        >Whose PRs
        <select id="mergedAudience" v-model="audience" class="radar__input">
          <option value="mine">Mine</option>
          <option value="all">All</option>
        </select>
      </label>
      <label class="merged-activity__field" for="mergedInterval"
        >Time interval
        <select id="mergedInterval" v-model="months" class="radar__input">
          <option :value="3">Last 3 months</option>
          <option :value="6">Last 6 months</option>
          <option :value="12">Last 12 months</option>
        </select>
      </label>
      <button class="radar__button" type="submit" :disabled="loading">
        {{ buttonLabel }}
      </button>
    </form>
    <p class="radar__muted radar__description">
      GitHub or Azure DevOps. Mine uses the selected provider's signed-in
      account. Change filters, then load activity. Results are cached for up to
      5 minutes.
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <div v-if="current" aria-live="polite">
      <p class="radar__description">{{ summary }}</p>
      <p v-if="current.partial" role="status">
        Partial history: the 2,000-PR read limit was reached. Counts are lower
        bounds, not complete totals.
      </p>
      <div class="radar__heatmap" aria-label="Merged pull request calendar">
        <ActivityCalendar
          :days="days"
          prefix="merged"
          unit="merged PRs"
          :selected="selected"
          selectable
          @select="selected = $event.date"
        />
      </div>
      <h4 class="radar__heading">{{ listTitle }}</h4>
      <button
        v-if="selected"
        class="radar__button"
        type="button"
        @click="selected = null"
      >
        Show latest merged
      </button>
      <ul class="radar__list">
        <li v-for="pr in visiblePrs" :key="pr.url">
          <SafeLink class="radar__link" :href="pr.url"
            >#{{ pr.id }} {{ pr.title }}</SafeLink
          >
          · {{ pr.mergedAt }}
        </li>
      </ul>
      <p v-if="!visiblePrs.length" class="radar__description">
        No merged PRs returned for this selection.
      </p>
      <p class="radar__muted radar__description">
        Observed {{ current.observedAt }}. UTC dates, not local dates.
      </p>
    </div>
    <p v-else-if="!loading && !error" class="radar__muted radar__description">
      Load a repository to see merged PR history.
    </p>
    <p v-if="loading" role="status">Loading merged PR history...</p>
  </section>
</template>
<style>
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
.merged-activity__repository {
  flex: 1 1 24rem;
}
.merged-activity__repository-input {
  inline-size: 100%;
  min-inline-size: 0;
  box-sizing: border-box;
}
.merged-activity {
  min-inline-size: 0;
}
</style>
