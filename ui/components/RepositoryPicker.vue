<script setup lang="ts">
import { computed, reactive, ref, useId, watch } from "vue";
import type { z } from "zod";
import { errorMessage, request } from "../client";
import { repositoryOptionSchema, repositorySearchSchema } from "../schemas";
import { repositoryDetails } from "../repositories";
import ProviderIcon from "./ProviderIcon.vue";
import SignalIcon from "./SignalIcon.vue";

const props = defineProps<{
  /** Currently selected canonical repository URL. */
  modelValue: string;
  /** Configured repository URLs available before an account search. */
  repositories: string[];
}>();
const id = useId();
const popoverId = id + "-popover";
const searchId = id + "-search";
const emit = defineEmits<{
  /** Select the repository whose merged PR history will be loaded. */
  "update:modelValue": [value: string];
}>();
type Repository = z.infer<typeof repositoryOptionSchema>;
type Cursor = z.infer<typeof repositorySearchSchema>["cursor"];
const query = ref("");
const panel = ref<HTMLElement>();
const trigger = ref<HTMLButtonElement>();
const searchInput = ref<HTMLInputElement>();
const open = ref(false);
const providers = ["github", "ado"] as const;
const labels = { github: "GitHub", ado: "Azure DevOps" };
const state = reactive({
  github: {
    repositories: [] as Repository[],
    cursor: null as Cursor,
    loading: false,
    error: "",
  },
  ado: {
    repositories: [] as Repository[],
    cursor: null as Cursor,
    loading: false,
    error: "",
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
const triggerText = computed(() => chosen.value?.name || "Repository");
const triggerLabel = computed(() =>
  chosen.value
    ? "Repository: " + labels[chosen.value.provider] + " " + chosen.value.name
    : "Choose repository",
);
const onToggle = (event: Event) => {
  if (!("newState" in event)) return;
  open.value = event.newState === "open";
  if (open.value) searchInput.value?.focus();
};
const close = () => {
  if (typeof panel.value?.hidePopover === "function") panel.value.hidePopover();
  trigger.value?.focus({ preventScroll: true });
};
const choose = (url: string) => {
  emit("update:modelValue", url);
  close();
};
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
    });
  }
  await Promise.all(providers.map((provider) => searchProvider(provider)));
};
const statuses = computed(() =>
  providers.map((provider) => ({
    provider,
    moreLabel: "Load more " + labels[provider] + " repositories",
    ...state[provider],
  })),
);
</script>
<template>
  <div class="repository-picker">
    <button
      ref="trigger"
      type="button"
      class="repository-picker__trigger"
      :popovertarget="popoverId"
      aria-haspopup="dialog"
      :aria-expanded="open"
      :aria-label="triggerLabel"
      :title="triggerText"
    >
      <ProviderIcon v-if="chosen" :provider="chosen.provider" />
      <span class="repository-picker__trigger-name">{{ triggerText }}</span>
      <SignalIcon kind="chevron" />
    </button>
    <div
      :id="popoverId"
      ref="panel"
      class="repository-picker__popover"
      popover="auto"
      role="dialog"
      aria-label="Choose repository"
      @toggle="onToggle"
    >
      <form class="repository-picker__search" @submit.prevent="search">
        <label class="repository-picker__search-field" :for="searchId">
          <span class="u-visually-hidden">Find a repository</span>
          <input
            :id="searchId"
            ref="searchInput"
            v-model="query"
            class="repository-picker__input"
            type="search"
            maxlength="200"
            placeholder="Search repositories"
          />
        </label>
        <button
          type="submit"
          class="repository-picker__submit"
          :disabled="busy"
          :aria-label="searchLabel"
          :title="searchLabel"
        >
          <SignalIcon kind="enter" />
        </button>
      </form>
      <p v-if="busy" class="repository-picker__notice" role="status">
        Searching...
      </p>
      <fieldset class="repository-picker__choices">
        <legend class="u-visually-hidden">Repositories</legend>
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
                @click="close"
                @keydown.enter.prevent="choose(repo.url)"
                @keydown.space.prevent="choose(repo.url)"
              />
              <ProviderIcon :provider="repo.provider" />
              <span class="repository-picker__name">{{ repo.name }}</span>
            </label>
          </li>
        </ul>
        <p v-if="!options.length && !busy" class="repository-picker__notice">
          No matches. Press Enter to search.
        </p>
      </fieldset>
      <div v-for="status in statuses" :key="status.provider">
        <p v-if="status.error" class="repository-picker__notice" role="alert">
          {{ status.error }}
        </p>
        <button
          v-if="status.cursor"
          class="repository-picker__more"
          type="button"
          :disabled="status.loading"
          :aria-label="status.moreLabel"
          :title="status.moreLabel"
          @click="searchProvider(status.provider, true)"
        >
          <ProviderIcon :provider="status.provider" /> More
        </button>
      </div>
    </div>
  </div>
</template>
<style scoped>
.repository-picker {
  min-inline-size: 0;
  max-inline-size: 100%;
  --signal-icon-size: 1rem;
}
.repository-picker__trigger,
.repository-picker__submit,
.repository-picker__more,
.repository-picker__input {
  min-block-size: 2rem;
  padding: var(--space-1) var(--space-2);
  font-size: 0.8125rem;
}
.repository-picker__trigger,
.repository-picker__more {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
}
.repository-picker__trigger {
  max-inline-size: min(22rem, 100%);
}
.repository-picker__trigger-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.repository-picker__popover {
  position: fixed;
  inset: auto;
  inset-block-start: 5rem;
  inset-inline-start: var(--space-4);
  margin: 0;
  inline-size: min(24rem, calc(100% - var(--space-6)));
  max-block-size: calc(100% - var(--space-6));
  overflow: auto;
  padding: var(--space-2);
  border: 1px solid var(--line);
  border-radius: 0.4375rem;
  background: var(--canvas-background);
  color: var(--canvas-text);
  box-shadow: 0 0.625rem 2.1875rem #0003;
  font-size: 0.8125rem;
}
@supports (position-area: bottom) {
  .repository-picker__popover {
    inset: auto;
    position-area: bottom span-right;
    position-try-fallbacks: flip-block, flip-inline;
    margin-block-start: var(--space-1);
  }
}
.repository-picker__search {
  display: flex;
  gap: var(--space-1);
}
.repository-picker__input {
  min-inline-size: 0;
  inline-size: 100%;
}
.repository-picker__search-field {
  flex: 1;
  min-inline-size: 0;
}
.repository-picker__submit {
  display: grid;
  place-items: center;
  flex: none;
  min-inline-size: 2rem;
}
.repository-picker__choices {
  min-inline-size: 0;
  border: 0;
  padding: 0;
  margin: var(--space-2) 0 0;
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
.repository-picker__notice {
  margin: var(--space-2);
}
</style>
