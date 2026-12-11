<template>
  <div class="radar">
    <a class="radar__skip radar__link" href="#content">Skip to content</a>
    <progress
      class="radar__scroll-track"
      aria-label="Page scroll position"
      :value="scrollPercent"
      max="100"
    >
      {{ scrollPercent }}%
    </progress>
    <RadarNavigation
      v-model:current-section="currentSection"
      :loaded="!!state"
      :enabled="autoRefreshEnabled"
      :refreshing="refreshing"
      :saving="savingPreference"
      :timestamp="timestamp"
      :activity-freshness="activityFreshness"
      @toggle="toggleRefresh"
      @refresh="refreshNow"
    />
    <p v-if="syntheticPreview" class="radar__preview-banner" role="status">
      Synthetic preview only — GitHub review requests are mocked and will not be
      sent to GitHub.
    </p>
    <main id="content" tabindex="-1">
      <h1 class="u-visually-hidden">Radar</h1>
      <ConversationList
        id="chats"
        v-model:query="query"
        :groups="chosen"
        :cards="cards"
        :state="state"
        :activity="activity"
        :now="clock"
        :metric-filter="null"
        :errors="displayedErrors"
      >
        <GroupSelector v-model="selectedGroups" :groups="groups" />
      </ConversationList>
      <section id="work" aria-labelledby="workTitle">
        <h2 id="workTitle" class="radar__section-title">
          Work Items <small>({{ chosenItems.length }})</small>
        </h2>
        <FreshnessLabel
          source="Work items"
          :records="chosenItems"
          :now="clock"
        />
        <SprintMetrics
          :sprints="state?.sprints"
          :observed-at="state?.sprintsObservedAt"
          :now="clock"
        />
        <div v-if="state?.sprintErrors?.length" role="status">
          <ul class="radar__sprint-errors">
            <li v-for="error in state.sprintErrors" :key="error">
              {{ error }}
            </li>
          </ul>
        </div>
        <WorkInventory
          list-id="items"
          :items="chosenItems"
          :rows="rows"
          :query="query"
          :now="clock"
        />
      </section>
      <section id="overview" aria-label="Contributions">
        <ProjectActivity
          :days="calendar.days"
          :github-activity="state?.githubActivity"
          :github-error="githubError"
          :ado-activity="state?.adoActivity"
          :ado-error="adoError"
          :now="clock"
        />
      </section>
      <p
        v-if="avatarFailures.size"
        class="u-muted radar__description"
        role="status"
      >
        {{ avatarFailures.size }} {{ avatarLabel }} unavailable.
        {{ avatarFailures.values().next().value }}
      </p>
    </main>
    <a
      href="#top"
      class="radar__back-top radar__link"
      aria-label="Back to the top of the dashboard"
      >↑ Back to top</a
    >
    <ConfirmationDialog v-if="actions.dialog" />
    <TooltipPanel />
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, watch } from "vue";
import {
  activityCalendar,
  dashboardGroups,
  groupChatPrs,
  isRemovedWorkItem,
  selectedGroupRows,
} from "../provider/model.mjs";
import { useDashboard } from "./dashboard";
import { actionsKey, createActions } from "./actions";
import { avatarFailures } from "./client";
import { hideTooltip, tooltip } from "./tooltip";
const {
  state,
  activity,
  autoRefreshEnabled,
  refreshing,
  savingPreference,
  errors,
  githubError,
  adoError,
  activityFreshness,
  timestamp,
  clock,
  mutationOpen,
  refreshNow,
  toggleRefresh,
} = useDashboard();
const actions = createActions(state, mutationOpen);
provide(actionsKey, actions);
const syntheticPreview =
  document.querySelector<HTMLMetaElement>('meta[name="dashboard-preview"]')
    ?.content === "true";
const selectedGroups = ref<string[] | null>(null);
const query = ref("");
const scrollPercent = ref(0),
  currentSection = ref("chats");
const groups = computed(() =>
  state.value ? dashboardGroups(state.value) : [],
);
const chosen = computed(() =>
  groups.value.filter(
    (group) =>
      selectedGroups.value === null || selectedGroups.value.includes(group.id),
  ),
);
const rows = computed(() =>
  selectedGroupRows(chosen.value, state.value?.rows || []),
);
const cards = computed(() => groupChatPrs(chosen.value, rows.value));
const chosenItems = computed(() =>
  (state.value?.workItems || []).filter(
    (item) =>
      !isRemovedWorkItem(item) &&
      (rows.value.some(
        (row) =>
          row.workItemIds.includes(item.id) &&
          (!item.scope ||
            !row.scope ||
            item.scope.organization.toLowerCase() ===
              row.scope.organization.toLowerCase()),
      ) ||
        (selectedGroups.value === null &&
          !(state.value?.rows || []).some((row) =>
            row.workItemIds.includes(item.id),
          ))),
  ),
);
const calendar = computed(() => activityCalendar([]));
const displayedErrors = computed(() => [
  ...errors.value,
  ...(activityFreshness.value.startsWith("Live chat activity unavailable:")
    ? [activityFreshness.value]
    : []),
  ...(actions.error ? [actions.error] : []),
]);
const avatarLabel = computed(() =>
  avatarFailures.size === 1 ? "avatar" : "avatars",
);
const atPageEnd = () =>
  window.scrollY > 0 &&
  Math.ceil(window.scrollY + window.innerHeight) >=
    document.documentElement.scrollHeight;
const scroll = () => {
  if (!tooltip.value?.anchor.contains(document.activeElement)) hideTooltip();
  const height = document.documentElement.scrollHeight - window.innerHeight;
  scrollPercent.value =
    height > 0 ? Math.round((window.scrollY / height) * 100) : 0;
  if (atPageEnd()) currentSection.value = "overview";
};
let observer: IntersectionObserver | undefined;
onMounted(() => {
  window.addEventListener("scroll", scroll, { passive: true });
  window.addEventListener("resize", scroll);
  if ("IntersectionObserver" in window) {
    observer = new IntersectionObserver(
      (entries) => {
        if (atPageEnd()) {
          currentSection.value = "overview";
          return;
        }
        for (const entry of entries)
          if (entry.isIntersecting) currentSection.value = entry.target.id;
      },
      { rootMargin: "-10% 0px -70% 0px" },
    );
    for (const id of ["chats", "work", "overview"]) {
      const el = document.getElementById(id);
      if (el) observer.observe(el);
    }
  }
});
onUnmounted(() => {
  observer?.disconnect();
  window.removeEventListener("scroll", scroll);
  window.removeEventListener("resize", scroll);
  hideTooltip();
});
watch([selectedGroups, query], hideTooltip);
</script>
<style scoped>
.radar__preview-banner {
  margin: var(--space-4) var(--space-4) 0;
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--amber);
  border-radius: 0.375rem;
  background: color-mix(in srgb, var(--amber) 12%, var(--canvas-background));
  color: var(--canvas-text);
  font-size: 0.875rem;
  line-height: 1.5;
}
.radar__section-title {
  margin: var(--space-6) 0 var(--space-4);
}
.radar__sprint-errors {
  margin-block: 0 var(--space-4);
}
.radar__skip {
  position: fixed;
  inset-block-start: -5rem;
  inset-inline-start: 0.75rem;
  z-index: 20;
  padding: 0.625rem;
  background: var(--canvas-background);
}
.radar__skip:focus {
  inset-block-start: 0.625rem;
}
.radar__scroll-track {
  position: fixed;
  inset-block-start: 0;
  inset-inline-start: 0;
  inset-inline-end: 0;
  block-size: 0.1875rem;
  z-index: 30;
  background: var(--surface);
  inline-size: 100%;
  appearance: none;
  border: 0;
  color: var(--true-color-blue, #0969da);
}
.radar__scroll-track::-webkit-progress-bar {
  background: var(--surface);
}
.radar__scroll-track::-webkit-progress-value {
  background: var(--true-color-blue, #0969da);
}
.radar__scroll-track::-moz-progress-bar {
  background: var(--true-color-blue, #0969da);
}
.radar__back-top {
  position: fixed;
  inset-block-end: 1.25rem;
  inset-inline-end: 1.25rem;
  z-index: 12;
  padding: 0.625rem 0.875rem;
  border: 1px solid var(--line);
  border-radius: 1.25rem;
  background: var(--canvas-background);
  text-decoration: none;
  font-size: 0.75rem;
  box-shadow: 0 2px 0.375rem #00000012;
}
</style>
