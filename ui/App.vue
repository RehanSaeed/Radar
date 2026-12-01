<script setup lang="ts">
import { computed, onMounted, onUnmounted, provide, ref, watch } from "vue";
import {
  activityCalendar,
  dashboardGroups,
  groupChatPrs,
  isRemovedWorkItem,
  selectedGroupRows,
} from "../.github/extensions/radar/model.mjs";
import { useDashboard } from "./dashboard";
import { actionsKey, createActions } from "./actions";
import { avatarFailures } from "./client";
import { evidenceSource } from "./presentation";
import { hideTooltip } from "./tooltip";
import type { Day, ReadinessFilter } from "./contracts";
import radarIcon from "../.github/extensions/radar/radar.png?inline";
const {
  state,
  activity,
  autoRefreshEnabled,
  refreshing,
  savingPreference,
  errors,
  githubError,
  activityFreshness,
  timestamp,
  clock,
  mutationOpen,
  refreshNow,
  toggleRefresh,
} = useDashboard();
const actions = createActions(state, mutationOpen);
provide(actionsKey, actions);
const selectedGroups = ref<string[] | null>(null);
const query = ref("");
const metricFilter = ref<ReadinessFilter | null>(null);
const scrollPercent = ref(0),
  currentSection = ref("overview");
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
const totalChats = computed(
  () =>
    new Set(cards.value.flatMap((card) => card.chats.map((chat) => chat.url)))
      .size,
);
const totalComments = computed(
  () =>
    (rows.value.some((row) => row.commentAuthors == null) ? "≥ " : "") +
    String(
      rows.value.reduce(
        (sum, row) =>
          sum +
          (row.commentAuthors || []).reduce(
            (count, person) => count + (person.count || 0),
            0,
          ),
        0,
      ),
    ),
);
const calendar = computed(() => activityCalendar(rows.value));
const peak = computed<Day | undefined>(
  () =>
    [...calendar.value.days].sort((a, b) => (b.count || 0) - (a.count || 0))[0],
);
const navigation = computed(() =>
  [
    ["overview", "Overview"],
    ["chats", "Projects & Sessions"],
    ["work", "Work Items"],
  ].map(([id, label]) => ({
    id,
    label,
    current: currentSection.value === id ? ("location" as const) : undefined,
  })),
);
const refreshIcon = computed(() =>
  autoRefreshEnabled.value ? "refresh" : "pause",
);
const refreshLabel = computed(() => (autoRefreshEnabled.value ? "on" : "off"));
const refreshNowLabel = computed(() =>
  refreshing.value ? "Refreshing..." : "Refresh now",
);
const peakLabel = computed(() =>
  peak.value?.count ? " · " + peak.value.date : "",
);
const displayedErrors = computed(() => [
  ...errors.value,
  ...(actions.error ? [actions.error] : []),
]);
const avatarLabel = computed(() =>
  avatarFailures.size === 1 ? "avatar" : "avatars",
);
const chartFilter = (value: ReadinessFilter) => {
  metricFilter.value = value;
  document.getElementById("chats")?.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
};
const scroll = () => {
  hideTooltip();
  const height = document.documentElement.scrollHeight - window.innerHeight;
  scrollPercent.value =
    height > 0 ? Math.round((window.scrollY / height) * 100) : 0;
};
let observer: IntersectionObserver | undefined;
onMounted(() => {
  window.addEventListener("scroll", scroll, { passive: true });
  window.addEventListener("resize", scroll);
  if ("IntersectionObserver" in window) {
    observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) currentSection.value = entry.target.id;
      },
      { rootMargin: "-10% 0px -70% 0px" },
    );
    for (const id of ["overview", "chats", "work"]) {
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
watch([state, selectedGroups, query, metricFilter], hideTooltip);
</script>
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
    <nav id="top" class="radar__nav" aria-label="Page navigation">
      <a class="radar__brand radar__nav-link" href="#overview">
        <img :src="radarIcon" width="32" height="32" alt="" />
        Radar
      </a>
      <ul class="radar__nav-links">
        <li v-for="link in navigation" :key="link.id">
          <a
            class="radar__nav-link"
            :href="'#' + link.id"
            :aria-current="link.current"
            @click="currentSection = link.id"
            >{{ link.label }}</a
          >
        </li>
      </ul>
      <div class="radar__refresh-controls">
        <button
          class="radar__button"
          type="button"
          role="switch"
          :aria-checked="autoRefreshEnabled"
          aria-label="Automatic refresh (one PR each minute)"
          :disabled="!state || savingPreference"
          title="One PR each minute with up to 5s jitter; work items every 10 minutes, live chat activity every 2s and GitHub contributions cached for 1 hour. Cooldowns and error backoff can extend these intervals. An in-flight request may finish after switching off."
          @click="toggleRefresh"
        >
          <SignalIcon :kind="refreshIcon" />Auto-refresh {{ refreshLabel }} (1
          PR/min)</button
        ><button
          class="radar__button"
          type="button"
          :disabled="refreshing"
          title="Refresh all PRs, work items and live chat activity. Azure DevOps cooldowns are always respected; repeated requests within one minute reuse the saved snapshot."
          @click="refreshNow"
        >
          <SignalIcon kind="refresh" />{{ refreshNowLabel }}
        </button>
      </div>
    </nav>
    <main id="content" tabindex="-1">
      <section id="overview" aria-labelledby="title">
        <h1 id="title" class="radar__sr-only">Radar overview</h1>
        <details class="radar__refresh-status">
          <summary>Refresh status</summary>
          <p class="u-muted radar__description" aria-live="polite">
            {{ timestamp }}
          </p>
          <p class="u-muted radar__description">
            <small>{{ activityFreshness }}</small>
          </p>
        </details>
        <details id="pr-setup" :open="rows.length === 0 && !!state">
          <summary>Set up pull requests</summary>
          <p>
            Automatic discovery is incomplete. In selected GitHub repositories,
            Radar can show a session's created PR when Copilot exposes its
            identity. Other GitHub associations and Azure DevOps chat-to-PR
            associations are not automatically discovered. Existing explicit
            selections remain available.
          </p>
          <p>A missing association does not mean that checks are passing.</p>
        </details>
        <dl class="radar__overview" aria-label="Project overview">
          <div class="radar__stat">
            <dt class="radar__field-label">linked chats</dt>
            <dd class="radar__field-value">{{ totalChats }}</dd>
          </div>
          <div class="radar__stat">
            <dt class="radar__field-label">distinct pull requests</dt>
            <dd class="radar__field-value">{{ rows.length }}</dd>
          </div>
          <div class="radar__stat">
            <dt class="radar__field-label">active-thread comments</dt>
            <dd class="radar__field-value">{{ totalComments }}</dd>
          </div>
          <div class="radar__stat">
            <dt class="radar__field-label">
              events on busiest ADO day{{ peakLabel }}
            </dt>
            <dd class="radar__field-value">{{ peak?.count || "?" }}</dd>
          </div>
        </dl>
        <div>
          <small>Evidence: </small
          ><template v-for="row in rows" :key="row.url"
            ><sup
              ><SafeLink
                class="radar__link"
                :href="row.url"
                :aria-label="'Open PR #' + row.id"
                >↗</SafeLink
              ></sup
            ><sup v-if="state"
              ><SafeLink
                class="radar__link"
                :href="evidenceSource(row, 'comments', state)"
                :aria-label="'Open comments for PR #' + row.id"
                >↗</SafeLink
              ></sup
            ></template
          >
        </div>
        <PortfolioChart
          v-if="state"
          :rows="rows"
          :columns="state.columns"
          @filter="chartFilter"
        />
        <ProjectActivity
          :days="calendar.days"
          :github-activity="state?.githubActivity"
          :github-error="githubError"
        />
      </section>
      <ConversationList
        id="chats"
        v-model:query="query"
        :groups="chosen"
        :cards="cards"
        :state="state"
        :activity="activity"
        :now="clock"
        :metric-filter="metricFilter"
        :errors="displayedErrors"
        @clear-filter="metricFilter = null"
      >
        <GroupSelector v-model="selectedGroups" :groups="groups" />
      </ConversationList>
      <section id="work" aria-labelledby="workTitle">
        <h2 id="workTitle" class="radar__section-title">
          Work Items <small>({{ chosenItems.length }})</small>
        </h2>
        <WorkInventory
          list-id="items"
          :items="chosenItems"
          :rows="rows"
          :query="query"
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
<style scoped>
.radar__refresh-status {
  font-size: 0.75rem;
  margin-block-end: var(--space-3);
}
.radar__overview {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(9.375rem, 1fr));
  gap: 1.375rem;
  padding: var(--space-5) 0;
  border-block-start: 1px solid var(--line);
  border-block-end: 1px solid var(--line);
  margin-block-start: 1.375rem;
}
.radar__stat .radar__value {
  font-size: 2rem;
  line-height: 1.1;
  font-weight: 600;
  letter-spacing: -0.04em;
  display: block;
}
.radar__stat .radar__text {
  font-size: 0.75rem;
  color: var(--gray);
}
.radar__refresh-controls {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  align-items: center;
  --signal-icon-size: 1rem;
}
.radar__refresh-controls .radar__button {
  display: inline-flex;
  gap: 0.375rem;
  align-items: center;
  justify-content: center;
}
.radar__sr-only {
  position: absolute;
  inline-size: 1px;
  block-size: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.radar__section-title {
  margin: var(--space-6) 0 0.875rem;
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
.radar__nav {
  position: sticky;
  inset-block-start: 0;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-2) var(--space-5);
  border-block-end: 1px solid var(--line);
  background: var(--canvas-background);
  font-size: 0.75rem;
}
.radar__brand {
  font-weight: 600;
  color: inherit;
  margin-inline-end: auto;
  gap: var(--space-2);
  font-size: 1rem;
}
.radar__nav-links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  list-style: none;
  margin: 0;
  padding: 0;
}
.radar__nav-link {
  display: inline-flex;
  align-items: center;
  min-block-size: 2.75rem;
  padding: var(--space-2);
  border-radius: 0.4375rem;
  text-decoration: none;
  color: inherit;
}
.radar__nav-link:hover,
.radar__nav-link[aria-current] {
  background: var(--surface);
}
.radar__nav-link[aria-current] {
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 0.3125rem;
}
@media (max-width: 64rem) {
  .radar__nav {
    position: static;
  }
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
@media (max-width: 600px) {
  .radar__overview {
    gap: var(--space-3);
  }
  .radar__stat .radar__value {
    font-size: 1.75rem;
  }
}
.radar__stat .radar__field-value {
  margin: 0;
  font-size: 2rem;
  line-height: 1.1;
  font-weight: 600;
  letter-spacing: -0.04em;
}
.radar__stat .radar__field-label {
  font-size: 0.75rem;
  color: var(--gray);
  margin-block-start: 0.3125rem;
}
.radar__stat {
  display: flex;
  flex-direction: column;
}
.radar__stat .radar__field-label {
  order: 1;
}
@media (max-width: 600px) {
  .radar__stat .radar__field-value {
    font-size: 1.75rem;
  }
}
</style>
