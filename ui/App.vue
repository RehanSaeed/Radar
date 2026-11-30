<script setup lang="ts">
import {
  computed,
  onMounted,
  onUnmounted,
  provide,
  reactive,
  ref,
  watch,
} from "vue";
import {
  activityCalendar,
  dashboardGroups,
  groupChatPrs,
  isRemovedWorkItem,
  selectedGroupRows,
} from "../.github/extensions/scheduling-work/model.mjs";
import { githubCalendar } from "../.github/extensions/scheduling-work/model.mjs";
import { useDashboard } from "./dashboard";
import { actionsKey, createActions } from "./actions";
import { avatarFailures } from "./client";
import { calendarTooltip, evidenceSource, statusClass } from "./presentation";
import { hideTooltip } from "./tooltip";
import type { Color, Day, Signal } from "./contracts";
import SafeLink from "./components/SafeLink.vue";
import SignalIcon from "./components/SignalIcon.vue";
import PortfolioChart from "./components/PortfolioChart.vue";
import ActivityCalendar from "./components/ActivityCalendar.vue";
import ChatCard from "./components/ChatCard.vue";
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
const query = ref(""),
  mode = ref("all");
const metricFilter = ref<{
  /** Readiness signal key selecting the recorded observation. */
  key: Signal;
  /** Semantic recorded status; unknown is distinct from passing. */
  color: Color;
} | null>(null);
const activityDay = ref<string | null>(null);
const collapsed = reactive(new Set<string>());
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
const visibleCards = computed(() =>
  cards.value.filter(({ prs, chat, chats }) => {
    const q = query.value.toLowerCase();
    return prs.length
      ? prs.some(
          (row) =>
            [
              row.id,
              row.title,
              ...chats.map((item) => item.name),
              ...row.workItemIds,
              ...(state.value?.workItems || [])
                .filter((item) => row.workItemIds.includes(item.id))
                .map((item) => item.title),
            ]
              .join(" ")
              .toLowerCase()
              .includes(q) &&
            (mode.value === "all" ||
              (mode.value === "draft" &&
                row.status.toLowerCase() === "draft") ||
              (mode.value === "attention" &&
                Object.values(row.checks).some(
                  (check) =>
                    check.color === "red" ||
                    check.color === "amber" ||
                    check.text === "Unknown",
                ))) &&
            (!metricFilter.value ||
              row.checks[metricFilter.value.key].color ===
                metricFilter.value.color),
        )
      : chat.name.toLowerCase().includes(q) &&
          mode.value !== "draft" &&
          (!metricFilter.value || metricFilter.value.color === "gray");
  }),
);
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
const selectedDay = computed(() =>
  calendar.value.days.find((day) => day.date === activityDay.value),
);
const selectedEvents = computed(() =>
  selectedDay.value
    ? calendarTooltip(selectedDay.value, "recorded events").entries
    : [],
);
const github = computed(() =>
  githubCalendar(state.value?.githubActivity, calendar.value.days),
);
const allExpanded = computed(() =>
  visibleCards.value.some((card) => !collapsed.has(card.chat.url)),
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
const githubNotice = computed(
  () =>
    githubError.value ||
    (github.value?.partial
      ? "GitHub history is partial or last-known; some private activity may be unavailable."
      : ""),
);
const expandLabel = computed(() =>
  allExpanded.value ? "Collapse all" : "Expand all",
);
const displayedErrors = computed(() => [
  ...errors.value,
  ...(actions.error ? [actions.error] : []),
]);
const displayedGroups = computed(() =>
  chosen.value
    .map((group) => ({
      ...group,
      cards: visibleCards.value.filter((card) => card.groupId === group.id),
      suffix: group.url ? " ↗" : "",
    }))
    .filter((group) => group.cards.length),
);
const avatarLabel = computed(() =>
  avatarFailures.size === 1 ? "avatar" : "avatars",
);
const toggleGroup = (id: string, checked: boolean) => {
  const selected = new Set(
    selectedGroups.value || groups.value.map((group) => group.id),
  );
  if (checked) selected.add(id);
  else selected.delete(id);
  selectedGroups.value = [...selected];
};
const toggleCard = (url: string) => {
  if (collapsed.has(url)) collapsed.delete(url);
  else collapsed.add(url);
};
const toggleCards = () => {
  const collapse = allExpanded.value;
  for (const card of visibleCards.value) {
    if (collapse) collapsed.add(card.chat.url);
    else collapsed.delete(card.chat.url);
  }
  hideTooltip();
};
const chartFilter = (value: {
  /** Readiness signal key selecting the recorded observation. */
  key: Signal;
  /** Semantic recorded status; unknown is distinct from passing. */
  color: Color;
}) => {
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
watch([state, selectedGroups, query, mode, metricFilter], hideTooltip);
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
      <a class="radar__link" href="#overview">Copilot / project radar</a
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
            <div class="radar__eyebrow">A field guide to work in flight</div>
            <h1 id="title">Work, in perspective.</h1>
            <p class="radar__deck radar__description">
              Follow the conversation.<br />See what stands between the work and
              the merge.
            </p>
            <p class="radar__muted radar__description">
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
        <p class="radar__muted radar__description" aria-live="polite">
          {{ timestamp }}
        </p>
        <p class="radar__muted radar__description">
          <small>{{ activityFreshness }}</small>
        </p>
        <fieldset class="radar__project-picker">
          <legend class="radar__legend">Projects / coordination groups</legend>
          <div class="radar__project-options">
            <button
              class="radar__button"
              type="button"
              @click="selectedGroups = null"
            >
              All groups</button
            ><label
              v-for="group in groups"
              :key="group.id"
              class="radar__label"
              :for="'select-group-' + group.id"
              ><input
                :id="'select-group-' + group.id"
                class="radar__input"
                type="checkbox"
                :value="group.id"
                :checked="
                  selectedGroups === null || selectedGroups.includes(group.id)
                "
                @change="
                  toggleGroup(
                    group.id,
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />{{ group.name }}</label
            >
          </div>
        </fieldset>
        <p class="radar__muted radar__description">
          <small
            >Copilot currently exposes coordinator relationships, not a complete
            persistent-Project catalog. Groups below follow those relationships;
            unassociated chats remain separate. PR data sources must be
            configured for each workstream; the current adapter is Azure
            DevOps.</small
          >
        </p>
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
        <figure class="" aria-labelledby="activityTitle">
          <div class="radar__calendar-head">
            <h2 id="activityTitle" class="radar__heading">Project activity</h2>
          </div>
          <h3 class="radar__heading">Azure DevOps</h3>
          <div
            class="radar__heatmap"
            aria-label="Recorded PR activity calendar"
          >
            <ActivityCalendar
              :days="calendar.days"
              prefix="activity"
              unit="recorded events"
              :selected="activityDay"
              selectable
              @select="activityDay = $event.date"
            />
          </div>
          <div class="radar__activity-details" aria-live="polite">
            <template v-if="selectedDay"
              ><strong class="radar__value"
                >{{ selectedDay.date }} · {{ selectedDay.count }} recorded
                events</strong
              >
              <ul class="radar__list">
                <li
                  v-for="event in selectedEvents"
                  :key="event.url + event.label"
                >
                  <SafeLink class="radar__link" :href="event.url">{{
                    event.label
                  }}</SafeLink>
                </li>
              </ul>
              <p v-if="!selectedDay.count" class="radar__description">
                No events returned for this day. This does not establish that no
                work occurred.
              </p></template
            >
          </div>
          <h3 class="radar__heading">GitHub · Microsoft organizations</h3>
          <div
            class="radar__heatmap"
            aria-label="Microsoft GitHub contributions calendar"
          >
            <ActivityCalendar
              v-if="github"
              :days="github.days"
              prefix="github"
              unit="GitHub contributions"
              :sources="github.sources"
            />
            <p v-else class="radar__muted radar__description">
              GitHub contribution history has not been loaded.
            </p>
          </div>
          <p class="radar__muted radar__description" role="status">
            {{ githubNotice }}
          </p>
        </figure>
      </section>
      <section id="chats" aria-labelledby="chatsTitle">
        <div class="radar__chapter">
          <div class="radar__eyebrow">01 / The conversations</div>
          <h2 id="chatsTitle" class="radar__heading">
            One workstream. A clear trail.
          </h2>
          <p class="radar__description">
            Chats sharing a PR share one card, with links to every related
            conversation. Rings count checks needing action, not completion.
          </p>
        </div>
        <div class="radar__toolbar">
          <input
            v-model="query"
            class="radar__input"
            type="search"
            aria-label="Filter chats and work items"
            placeholder="Find a chat, PR or work item"
          /><select v-model="mode" aria-label="Filter chat readiness">
            <option value="all">All chats</option>
            <option value="attention">Needs attention</option>
            <option value="draft">Draft PRs</option></select
          ><span class="radar__muted radar__text"
            >{{ visibleCards.length }} workstreams shown</span
          ><button
            v-if="metricFilter"
            class="radar__button"
            type="button"
            @click="metricFilter = null"
          >
            Clear chart filter</button
          ><button
            class="radar__button"
            type="button"
            aria-controls="radar__cards"
            :aria-expanded="allExpanded"
            :disabled="!visibleCards.length"
            @click="toggleCards"
          >
            {{ expandLabel }}
          </button>
        </div>
        <div class="radar__legend">
          <span
            v-for="[color, label] in [
              ['green', 'Pass / on / present'],
              ['amber', 'Pending / partial'],
              ['red', 'Fail / off / action needed'],
              ['gray', 'Unknown / not applicable'],
            ]"
            :key="color"
            class="radar__text"
            :class="statusClass(color)"
            ><i class="radar-status__dot" aria-hidden="true"></i
            >{{ label }}</span
          >
        </div>
        <div role="alert">
          <div
            v-for="error in displayedErrors"
            :key="error"
            class="radar__error"
          >
            {{ error }}
          </div>
        </div>
        <section
          id="radar__cards"
          aria-label="Chat cards grouped by Copilot project"
        >
          <template v-for="group in displayedGroups" :key="group.id">
            <section
              class="radar__project-group"
              :aria-labelledby="'group-' + group.id"
            >
              <div class="radar__project-heading">
                <h3 :id="'group-' + group.id" class="radar__heading">
                  <SafeLink class="radar__link" :href="group.url"
                    >{{ group.name }}{{ group.suffix }}</SafeLink
                  >
                </h3>
                <small
                  >{{ group.kind }} ·
                  {{ group.cards.length }}
                  cards</small
                >
              </div>
              <div v-if="state" class="radar__cards">
                <ChatCard
                  v-for="card in group.cards"
                  :key="card.chat.id || card.chat.url"
                  :card="card"
                  :state="state"
                  :activity="activity"
                  :now="clock"
                  :collapsed="collapsed.has(card.chat.url)"
                  @collapse="toggleCard(card.chat.url)"
                />
              </div>
            </section>
          </template>
          <div v-if="state && !visibleCards.length" class="radar__empty">
            No matching chats. Select a group or refresh Copilot discovery.
          </div>
        </section>
      </section>
      <section id="work" aria-labelledby="workTitle">
        <div class="radar__chapter">
          <div class="radar__eyebrow">02 / The commitments</div>
          <h2 id="workTitle" class="radar__heading">
            Behind every change, a work item.
            <small>({{ chosenItems.length }})</small>
          </h2>
        </div>
        <p class="radar__muted radar__description">
          Follow-up tasks remain visible even without a directly linked PR.
        </p>
        <WorkInventory :items="chosenItems" :rows="rows" :query="query" />
      </section>
      <p
        v-if="avatarFailures.size"
        class="radar__muted radar__description"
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
<style>
.radar__header {
  flex-wrap: wrap;
}
.radar__header > * {
  min-inline-size: 0;
  max-inline-size: 100%;
}
.radar__muted {
  color: var(--gray);
}
.radar__eyebrow {
  font-size: 0.6875rem;
  font-weight: 600;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.radar__project-link {
  display: inline-block;
  margin: var(--space-1) 0;
  font-weight: 600;
}
.radar__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin: var(--space-5) 0 0.875rem;
}
.radar__legend {
  display: flex;
  gap: 0.9375rem;
  flex-wrap: wrap;
  font-size: 0.75rem;
  margin: var(--space-3) 0 var(--space-5);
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
.radar__cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 27.5rem), 1fr));
  gap: 1.25rem;
  align-items: start;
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
.radar__heatmap {
  overflow-x: auto;
  padding: var(--space-3) 0;
}
.radar__calendar-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-4);
  flex-wrap: wrap;
}
.radar__activity-details {
  padding: var(--space-2) 0;
  font-size: 0.75rem;
}
.radar__activity-details:empty,
.radar__github-notice:empty {
  display: none;
}
.radar__activity-details .radar__list {
  padding-inline-start: 1.25rem;
  columns: 2 13.75rem;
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
.radar__error {
  border: 1px solid var(--red);
  border-radius: 0.4375rem;
  padding: var(--space-3) var(--space-4);
  margin: 0.875rem 0;
  white-space: pre-wrap;
}
.radar__empty {
  padding: var(--space-5);
  color: var(--gray);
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
.radar__chapter {
  margin: 3rem 0 1.125rem;
}
.radar__chapter .radar__heading {
  font:
    600 1.875rem/1.2 Georgia,
    "Times New Roman",
    serif;
  letter-spacing: -0.025em;
  margin: 0.3125rem 0 var(--space-3);
}
.radar__chapter .radar__description {
  max-inline-size: 48.75rem;
  color: var(--gray);
}
.radar__project-picker {
  border: 0;
  border-block-start: 1px solid var(--line);
  padding: 1.125rem 0 0;
  margin: 1.375rem 0 0;
}
.radar__project-picker .radar__legend {
  padding: 0 var(--space-2) 0 0;
  font-size: 0.75rem;
  font-weight: 600;
}
.radar__project-options {
  display: flex;
  flex-wrap: wrap;
  gap: 0.625rem;
  align-items: center;
}
.radar__project-options .radar__label {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0.375rem 0.625rem;
  border: 1px solid var(--line);
  border-radius: 0.375rem;
  font-size: 0.75rem;
}
.radar__project-options .radar__input {
  min-inline-size: 0;
  flex: none;
}
.radar__project-group {
  margin: 1.875rem 0 2.75rem;
}
.radar__project-heading {
  display: flex;
  align-items: baseline;
  gap: var(--space-3);
  margin-block-end: var(--space-4);
  flex-wrap: wrap;
}
.radar__project-heading .radar__heading {
  font:
    600 1.5rem/1.3 Georgia,
    "Times New Roman",
    serif;
}
.radar__project-heading .radar__heading .radar__link {
  color: inherit;
  text-decoration: none;
}
.radar__project-heading .radar__heading .radar__link:hover {
  text-decoration: underline;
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
