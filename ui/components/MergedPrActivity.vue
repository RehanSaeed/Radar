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
type Provider = "github" | "ado";
const providerOf = (text: string): Provider | undefined => {
  const value = text.trim();
  if (/^[\w.-]+\/[\w.-]+$/.test(value)) return "github";
  try {
    const { hostname } = new URL(value);
    if (hostname === "github.com") return "github";
    if (hostname === "dev.azure.com" || hostname.endsWith(".visualstudio.com"))
      return "ado";
  } catch {
    return undefined;
  }
  return undefined;
};
const providers = [
  {
    id: "github",
    label: "GitHub",
    viewBox: "0 0 16 16",
    path: "M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z",
  },
  {
    id: "ado",
    label: "Azure DevOps",
    viewBox: "0 0 24 24",
    path: "M0 8.877 2.247 5.91l8.405-3.416V.022l7.37 5.393L2.966 8.338v8.225L0 15.707zm24-4.45v14.651l-5.753 4.9-9.303-3.057v3.056l-5.978-7.416 15.057 1.798V5.415z",
  },
] as const;
const provider = ref<Provider>("github");
const drafts = ref<Record<Provider, string>>({ github: "", ado: "" });
const repository = computed({
  get: () => drafts.value[provider.value],
  set: (value: string) => {
    drafts.value[provider.value] = value;
  },
});
const suggestions = computed(() =>
  props.repositories.filter((url) => providerOf(url) === provider.value),
);
const placeholder = computed(() =>
  provider.value === "github"
    ? "owner/repository or github.com repository URL"
    : "dev.azure.com/organization/project/_git/repository",
);
const audience = ref("mine");
const months = ref(3);
const loading = ref(false);
const error = ref("");
const result = ref<z.infer<typeof prActivitySchema>>();
const resultKey = ref("");
const selectionKey = computed(() =>
  JSON.stringify([
    provider.value,
    repository.value.trim(),
    audience.value,
    months.value,
  ]),
);
const current = computed(() =>
  resultKey.value === selectionKey.value ? result.value : undefined,
);
const selected = ref<string | null>(null);
watch(
  () => props.repositories,
  (repositories) => {
    const touched = Object.values(drafts.value).some(Boolean);
    for (const url of repositories) {
      const kind = providerOf(url);
      if (kind && !drafts.value[kind]) drafts.value[kind] = url;
    }
    const first = repositories.map(providerOf).find(Boolean);
    if (!touched && first) provider.value = first;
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
  const label = providers.find((item) => item.id === provider.value)?.label;
  if (providerOf(repository.value) !== provider.value) {
    error.value = `Enter a ${label ?? ""} repository, or switch provider.`;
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
  <section class="merged-activity" aria-labelledby="mergedTitle">
    <div class="merged-activity__head">
      <h2 id="mergedTitle" class="radar__heading">Merged pull requests</h2>
      <div
        class="merged-activity__providers"
        role="group"
        aria-label="Provider"
      >
        <button
          v-for="item in providers"
          :key="item.id"
          class="radar__button merged-activity__provider"
          type="button"
          :aria-pressed="provider === item.id"
          :title="item.label"
          @click="provider = item.id"
        >
          <svg
            class="merged-activity__provider-icon"
            :viewBox="item.viewBox"
            fill="currentColor"
            aria-hidden="true"
          >
            <path :d="item.path" /></svg
          >{{ item.label }}
        </button>
      </div>
    </div>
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
          :placeholder="placeholder"
          required
          maxlength="1024"
        />
      </label>
      <datalist id="mergedRepositories">
        <option v-for="url in suggestions" :key="url" :value="url"></option>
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
      Mine uses the selected provider's signed-in account. Change filters, then
      load activity. Results are cached for up to 5 minutes.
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
.merged-activity__head {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  align-items: center;
  justify-content: space-between;
}
.merged-activity__providers {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.merged-activity__provider {
  display: inline-flex;
  gap: var(--space-2);
  align-items: center;
}
.merged-activity__provider[aria-pressed="true"] {
  background: var(--surface);
  border-color: var(--canvas-text);
  font-weight: 600;
}
.merged-activity__provider[aria-pressed="false"] {
  color: var(--gray);
}
.merged-activity__provider-icon {
  flex: none;
  inline-size: 1.125rem;
  block-size: 1.125rem;
}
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
  margin-block: var(--space-4) var(--space-5);
}
</style>
