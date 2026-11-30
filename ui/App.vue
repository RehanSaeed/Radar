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
import SafeLink from "./components/SafeLink.vue";
import SignalIcon from "./components/SignalIcon.vue";
import PortfolioChart from "./components/PortfolioChart.vue";
import GroupSelector from "./components/GroupSelector.vue";
import ProjectActivity from "./components/ProjectActivity.vue";
import ConversationList from "./components/ConversationList.vue";
import SectionHeading from "./components/SectionHeading.vue";
import WorkInventory from "./components/WorkInventory.vue";
import ConfirmationDialog from "./components/ConfirmationDialog.vue";
import TooltipPanel from "./components/TooltipPanel.vue";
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
    ["chats", "Chats"],
    ["work", "Work items"],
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
  <div
    class="radar"
    :class="{ 'radar--auto-refresh-paused': !autoRefreshEnabled }"
  >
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
      <a class="radar__link" href="#overview">Radar</a
      ><a
        v-for="link in navigation"
        :key="link.id"
        class="radar__link"
        :href="'#' + link.id"
        :aria-current="link.current"
        >{{ link.label }}</a
      >
    </nav>
    <main id="content" tabindex="-1">
      <section id="overview" aria-labelledby="title">
        <header class="radar__header">
          <div>
            <div class="u-eyebrow">A field guide to work in flight</div>
            <h1 id="title">Work, in perspective.</h1>
            <p class="radar__deck radar__description">
              Follow the conversation.<br />See what stands between the work and
              the merge.
            </p>
            <p class="u-muted radar__description">
              All your exposed Copilot chat groups. Select one, several, or all.
            </p>
            <div id="projectLink">
              <template v-for="group in chosen" :key="group.id"
                ><SafeLink
                  v-if="group.url"
                  class="radar__link"
                  :href="group.url"
                  >Open {{ group.name }} ↗
                </SafeLink></template
              >
            </div>
          </div>
          <div class="radar__refresh-controls">
            <button
              class="radar__button"
              type="button"
              role="switch"
              :aria-checked="autoRefreshEnabled"
              aria-label="Automatic refresh (one PR each minute)"
              :disabled="!state || savingPreference"
              title="One PR each minute with up to 5s jitter; work items every 10 minutes, live chat activity every 2s and GitHub contributions cached for 1 hour. Cooldowns and error backoff can extend these intervals. Off also pauses working-dot motion; an in-flight request may finish."
              @click="toggleRefresh"
            >
              <SignalIcon :kind="refreshIcon" />Auto-refresh
              {{ refreshLabel }} (1 PR/min)</button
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
        </header>
        <p class="u-muted radar__description" aria-live="polite">
          {{ timestamp }}
        </p>
        <p class="u-muted radar__description">
          <small>{{ activityFreshness }}</small>
        </p>
        <GroupSelector v-model="selectedGroups" :groups="groups" />
        <p class="u-muted radar__description">
          <small
            >Copilot currently exposes coordinator relationships, not a complete
            persistent-Project catalog. Groups below follow those relationships;
            unassociated chats remain separate. Select the Azure DevOps and
            GitHub sources you want to monitor.</small
          >
        </p>
        <details id="pr-setup" :open="rows.length === 0 && !!state">
          <summary>Set up pull requests</summary>
          <p>
            In Copilot, ask: “Configure Radar for my pull requests, preserve my
            existing selections, and refresh.” For Azure DevOps, provide PR URLs
            and their corresponding conversations. For GitHub, select your
            GitHub MCP account and repositories; Radar uses only PR associations
            exposed by Copilot. Connect Azure DevOps MCP with your own account
            if needed.
          </p>
          <p>
            Only the PRs and associations you select are monitored. A missing
            association does not mean that checks are passing.
          </p>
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
      />
      <section id="work" aria-labelledby="workTitle">
        <SectionHeading
          heading-id="workTitle"
          eyebrow="02 / The commitments"
          title="Behind every change, a work item."
          ><template #suffix
            ><small>({{ chosenItems.length }})</small></template
          ></SectionHeading
        >
        <p class="u-muted radar__description">
          Follow-up tasks remain visible even without a directly linked PR.
        </p>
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
      <footer>
        No synthetic scores or implied approval. Only confirmed auto-complete
        actions can change PR settings. Confirmed estimate and fix requests ask
        the associated chat to review its work; submission does not mean
        estimates have been updated or an issue is fixed. Successfully loaded
        avatar photos are cached locally for 24 hours; sign-in failures and
        undecodable images are not retained. Hover or focus a portrait for its
        name and recorded review or comment count.
      </footer>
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
.radar__header {
  flex-wrap: wrap;
}
.radar__header > * {
  min-inline-size: 0;
  max-inline-size: 100%;
}
.radar__project-link {
  display: inline-block;
  margin: var(--space-1) 0;
  font-weight: 600;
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
.radar--auto-refresh-paused {
  --working-animation-state: paused;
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
  gap: 0.875rem;
  align-items: center;
  padding: 0.9375rem var(--space-5);
  border-block-end: 1px solid var(--line);
  background: var(--canvas-background);
  font-size: 0.75rem;
}
.radar__nav > .radar__link:first-child {
  font-weight: 600;
  color: inherit;
  margin-inline-end: auto;
}
.radar__nav .radar__link {
  text-decoration: none;
}
.radar__nav .radar__link[aria-current] {
  text-decoration: underline;
  text-underline-offset: 0.3125rem;
}
.radar__deck {
  font-size: 1.125rem;
  line-height: 1.65;
  max-inline-size: 45.625rem;
  color: var(--gray);
  margin-block-end: var(--space-4);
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
