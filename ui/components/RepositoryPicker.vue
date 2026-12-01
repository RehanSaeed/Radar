<script setup lang="ts">
import { computed, reactive, ref, useId, watch } from "vue";
import type { z } from "zod";
import { errorMessage, request } from "../client";
import { repositoryOptionSchema, repositorySearchSchema } from "../schemas";
import { repositoryDetails } from "../repositories";
import ProviderIcon from "./ProviderIcon.vue";

const props = defineProps<{
  /** Currently selected canonical repository URL. */
  modelValue: string;
  /** Configured repository URLs available before an account search. */
  repositories: string[];
}>();
const emit = defineEmits<{
  /** Select the repository whose merged PR history will be loaded. */
  "update:modelValue": [value: string];
}>();
const id = useId();
const searchId = id + "-search";
type Repository = z.infer<typeof repositoryOptionSchema>;
type Cursor = z.infer<typeof repositorySearchSchema>["cursor"];
const query = ref("");
const providers = ["github", "ado"] as const;
const labels = { github: "GitHub", ado: "Azure DevOps" };
const state = reactive({
  github: {
    repositories: [] as Repository[],
    cursor: null as Cursor,
    loading: false,
    error: "",
    searched: false,
  },
  ado: {
    repositories: [] as Repository[],
    cursor: null as Cursor,
    loading: false,
    error: "",
    searched: false,
  },
});
const configured = computed(() =>
  props.repositories.flatMap((url) => {
    const parsed = repositoryOptionSchema.safeParse(repositoryDetails(url));
    return parsed.success ? [parsed.data] : [];
  }),
);
watch(
  configured,
  (repositories) => {
    if (!props.modelValue && repositories[0])
      emit("update:modelValue", repositories[0].url);
  },
  { immediate: true },
);
const chosen = computed(() => repositoryDetails(props.modelValue));
const options = computed(() => {
  const repositories = [
    ...configured.value,
    ...state.github.repositories,
    ...state.ado.repositories,
  ];
  return [...new Map(repositories.map((repo) => [repo.url, repo])).values()]
    .filter((repo) =>
      repo.name.toLowerCase().includes(query.value.trim().toLowerCase()),
    )
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) || a.provider.localeCompare(b.provider),
    );
});
const busy = computed(() => state.github.loading || state.ado.loading);
const searchLabel = computed(() =>
  busy.value ? "Searching repositories..." : "Search available repositories",
);
let revision = 0;
watch(query, () => {
  revision++;
  for (const provider of providers) {
    Object.assign(state[provider], {
      repositories: [],
      cursor: null,
      loading: false,
      error: "",
      searched: false,
    });
  }
});
const searchProvider = async (
  provider: (typeof providers)[number],
  more = false,
) => {
  const snapshot = revision;
  const current = state[provider];
  if (current.loading) return;
  current.loading = true;
  current.error = "";
  try {
    const result = await request(
      "/repositories",
      repositorySearchSchema,
      "POST",
      {
        provider,
        query: query.value.trim(),
        ...(more ? { cursor: current.cursor } : {}),
      },
    );
    if (snapshot !== revision) return;
    if (result.repositories.some((repo) => repo.provider !== provider))
      throw new Error("Repository search returned a different provider.");
    current.repositories = more
      ? [...current.repositories, ...result.repositories]
      : result.repositories;
    current.cursor = result.cursor;
    current.searched = true;
  } catch (failure) {
    if (snapshot === revision)
      current.error =
        labels[provider] +
        " repository search unavailable: " +
        errorMessage(failure);
  } finally {
    if (snapshot === revision) current.loading = false;
  }
};
const search = async () => {
  revision++;
  for (const provider of providers) {
    Object.assign(state[provider], {
      repositories: [],
      cursor: null,
      loading: false,
      error: "",
      searched: false,
    });
  }
  await Promise.all(providers.map((provider) => searchProvider(provider)));
};
const statuses = computed(() =>
  providers.map((provider) => ({
    provider,
    label: labels[provider],
    ...state[provider],
  })),
);
</script>
<template>
  <div class="repository-picker">
    <form class="repository-picker__search" @submit.prevent="search">
      <label class="repository-picker__query" :for="searchId">
        Find a repository
        <input
          :id="searchId"
          v-model="query"
          class="repository-picker__input"
          type="search"
          maxlength="200"
          placeholder="Search repository names"
        />
      </label>
      <button type="submit" :disabled="busy">{{ searchLabel }}</button>
    </form>
    <p class="u-muted">
      Configured repositories are available without an account search. Search
      your GitHub account and the connected Azure DevOps organization. Leave the
      search empty to list available repositories.
    </p>
    <fieldset class="repository-picker__choices">
      <legend>Repository</legend>
      <ul class="repository-picker__list">
        <li v-for="repo in options" :key="repo.url">
          <label
            class="repository-picker__option"
            :for="id + '-repository-' + encodeURIComponent(repo.url)"
          >
            <input
              :id="id + '-repository-' + encodeURIComponent(repo.url)"
              type="radio"
              class="repository-picker__radio"
              :name="id + '-repository'"
              :value="repo.url"
              :checked="modelValue === repo.url"
              @change="emit('update:modelValue', repo.url)"
            />
            <ProviderIcon :provider="repo.provider" />
            <span class="repository-picker__name">{{ repo.name }}</span>
          </label>
        </li>
      </ul>
      <p v-if="!options.length">
        No matching repositories in the loaded list. Search your accounts or
        load more results.
      </p>
    </fieldset>
    <p v-if="chosen" class="repository-picker__selected">
      Selected: <ProviderIcon :provider="chosen.provider" />
      <strong>{{ chosen.name }}</strong>
    </p>
    <div v-for="status in statuses" :key="status.provider">
      <p v-if="status.error" role="alert">{{ status.error }}</p>
      <p v-if="status.loading" role="status">
        Searching {{ status.label }} repositories...
      </p>
      <p v-else-if="status.searched && !status.cursor" role="status">
        {{ status.label }} search complete.
      </p>
      <button
        v-if="status.cursor"
        type="button"
        :disabled="status.loading"
        @click="searchProvider(status.provider, true)"
      >
        Load more {{ status.label }} repositories
      </button>
    </div>
  </div>
</template>
<style scoped>
.repository-picker__search {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: var(--space-3);
}
.repository-picker__query {
  display: grid;
  gap: var(--space-2);
  flex: 1 1 20rem;
  min-inline-size: 0;
}
.repository-picker__input {
  min-inline-size: 0;
  inline-size: 100%;
}
.repository-picker__choices {
  min-inline-size: 0;
  border: 1px solid var(--line);
  border-radius: 0.4375rem;
  margin: var(--space-3) 0;
}
.repository-picker__list {
  list-style: none;
  padding: 0;
  margin: 0;
  max-block-size: 12rem;
  overflow: auto;
}
.repository-picker__option {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding: var(--space-2);
  cursor: pointer;
}
.repository-picker__option:has(:checked) {
  background: var(--surface);
}
.repository-picker__radio {
  flex: none;
  min-inline-size: 0;
  margin: 0;
}
.repository-picker__name {
  overflow-wrap: anywhere;
}
.repository-picker__selected {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  overflow-wrap: anywhere;
}
</style>
