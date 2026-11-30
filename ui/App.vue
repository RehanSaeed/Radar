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
import { calendarTooltip, evidenceSource } from "./presentation";
import { hideTooltip } from "./tooltip";
import type { Color, Signal } from "./contracts";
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
const metricFilter = ref<{ key: Signal; color: Color } | null>(null);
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
              row.checks[metricFilter.value.key]?.color ===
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
    rows.value.reduce(
      (sum, row) =>
        sum +
        (row.commentAuthors || []).reduce(
          (count, person) => count + (person.count || 0),
          0,
        ),
      0,
    ),
);
const calendar = computed(() => activityCalendar(rows.value));
const peak = computed(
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
function toggleGroup(id: string, checked: boolean) {
  const selected = new Set(
    selectedGroups.value || groups.value.map((group) => group.id),
  );
  if (checked) selected.add(id);
  else selected.delete(id);
  selectedGroups.value = [...selected];
}
function toggleCard(url: string) {
  if (collapsed.has(url)) collapsed.delete(url);
  else collapsed.add(url);
}
function toggleCards() {
  const collapse = allExpanded.value;
  for (const card of visibleCards.value) {
    if (collapse) collapsed.add(card.chat.url);
    else collapsed.delete(card.chat.url);
  }
  hideTooltip();
}
function chartFilter(value: { key: Signal; color: Color }) {
  metricFilter.value = value;
  document.getElementById("chats")?.scrollIntoView({
    behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth",
  });
}
function scroll() {
  hideTooltip();
  const height = document.documentElement.scrollHeight - window.innerHeight;
  scrollPercent.value =
    height > 0 ? Math.round((window.scrollY / height) * 100) : 0;
}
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
  <div :class="{ 'auto-refresh-paused': !autoRefreshEnabled }">
    <a class="skip" href="#content">Skip to content</a>
    <div
      class="scroll-track"
      role="progressbar"
      aria-label="Page scroll position"
      :aria-valuenow="scrollPercent"
      :aria-valuemin="0"
      :aria-valuemax="100"
    >
      <span :style="{ width: scrollPercent + '%' }"></span>
    </div>
    <nav id="top" class="nav" aria-label="Page navigation">
      <a href="#overview">Copilot / project radar</a
      ><a
        v-for="[id, label] in [
          ['overview', 'Overview'],
          ['chats', 'Chats'],
          ['work', 'Work items'],
        ]"
        :key="id"
        :href="'#' + id"
        :aria-current="currentSection === id ? 'location' : undefined"
        >{{ label }}</a
      >
    </nav>
    <main id="content" tabindex="-1">
      <section id="overview" aria-labelledby="title">
        <header>
          <div>
            <div class="eyebrow">A field guide to work in flight</div>
            <h1 id="title">Work, in perspective.</h1>
            <p class="deck">
              Follow the conversation.<br />See what stands between the work and
              the merge.
            </p>
            <p class="muted">
              All your exposed Copilot chat groups. Select one, several, or all.
            </p>
            <div id="projectLink">
              <template v-for="group in chosen" :key="group.id"
                ><SafeLink v-if="group.url" :href="group.url"
                  >Open {{ group.name }} ↗
                </SafeLink></template
              >
            </div>
          </div>
          <div class="refresh-controls">
            <button
              type="button"
              role="switch"
              :aria-checked="autoRefreshEnabled"
              aria-label="Automatic refresh (one PR each minute)"
              :disabled="!state || savingPreference"
              title="One PR each minute with up to 5s jitter; work items every 10 minutes, live chat activity every 2s and GitHub contributions cached for 1 hour. Cooldowns and error backoff can extend these intervals. Off also pauses working-dot motion; an in-flight request may finish."
              @click="toggleRefresh"
            >
              <SignalIcon
                :kind="autoRefreshEnabled ? 'refresh' : 'pause'"
              />Auto-refresh {{ autoRefreshEnabled ? "on" : "off" }} (1 PR/min)</button
            ><button
              type="button"
              :disabled="refreshing"
              title="Refresh all PRs, work items and live chat activity. Azure DevOps cooldowns are always respected; repeated requests within one minute reuse the saved snapshot."
              @click="refreshNow"
            >
              <SignalIcon kind="refresh" />{{
                refreshing ? "Refreshing..." : "Refresh now"
              }}
            </button>
          </div>
        </header>
        <p class="muted" aria-live="polite">{{ timestamp }}</p>
        <p class="muted">
          <small>{{ activityFreshness }}</small>
        </p>
        <fieldset class="project-picker">
          <legend>Projects / coordination groups</legend>
          <div class="project-options">
            <button type="button" @click="selectedGroups = null">
              All groups</button
            ><label v-for="group in groups" :key="group.id"
              ><input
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
        <p class="muted">
          <small
            >Copilot currently exposes coordinator relationships, not a complete
            persistent-Project catalog. Groups below follow those relationships;
            unassociated chats remain separate. PR data sources must be
            configured for each workstream; the current adapter is Azure
            DevOps.</small
          >
        </p>
        <dl class="overview" aria-label="Project overview">
          <div class="stat">
            <dt>linked chats</dt>
            <dd>{{ totalChats }}</dd>
          </div>
          <div class="stat">
            <dt>distinct pull requests</dt>
            <dd>{{ rows.length }}</dd>
          </div>
          <div class="stat">
            <dt>active-thread comments</dt>
            <dd>{{ totalComments }}</dd>
          </div>
          <div class="stat">
            <dt>
              events on busiest ADO day{{
                peak?.count ? " · " + peak.date : ""
              }}
            </dt>
            <dd>{{ peak?.count || "?" }}</dd>
          </div>
        </dl>
        <div>
          <small>Evidence: </small
          ><template v-for="row in rows" :key="row.url"
            ><sup
              ><SafeLink :href="row.url" :aria-label="'Open PR #' + row.id"
                >↗</SafeLink
              ></sup
            ><sup v-if="state"
              ><SafeLink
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
        <figure class="reveal visible" aria-labelledby="activityTitle">
          <div class="calendar-head">
            <h2 id="activityTitle">Project activity</h2>
          </div>
          <h3>Azure DevOps</h3>
          <div class="heatmap" aria-label="Recorded PR activity calendar">
            <ActivityCalendar
              :days="calendar.days"
              prefix="activity"
              unit="recorded events"
              :selected="activityDay"
              selectable
              @select="activityDay = $event.date"
            />
          </div>
          <div class="activity-details" aria-live="polite">
            <template v-if="selectedDay"
              ><strong
                >{{ selectedDay.date }} · {{ selectedDay.count }} recorded
                events</strong
              >
              <ul>
                <li
                  v-for="event in selectedEvents"
                  :key="event.url + event.label"
                >
                  <SafeLink :href="event.url">{{ event.label }}</SafeLink>
                </li>
              </ul>
              <p v-if="!selectedDay.count">
                No events returned for this day. This does not establish that no
                work occurred.
              </p></template
            >
          </div>
          <h3>GitHub · Microsoft organizations</h3>
          <div
            class="heatmap"
            aria-label="Microsoft GitHub contributions calendar"
          >
            <ActivityCalendar
              v-if="github"
              :days="github.days"
              prefix="github"
              unit="GitHub contributions"
              :sources="github.sources"
            />
            <p v-else class="muted">
              GitHub contribution history has not been loaded.
            </p>
          </div>
          <p class="muted" role="status">
            {{
              githubError ||
              (github?.partial
                ? "GitHub history is partial or last-known; some private activity may be unavailable."
                : "")
            }}
          </p>
        </figure>
      </section>
      <section id="chats" aria-labelledby="chatsTitle">
        <div class="chapter reveal visible">
          <div class="eyebrow">01 / The conversations</div>
          <h2 id="chatsTitle">One workstream. A clear trail.</h2>
          <p>
            Chats sharing a PR share one card, with links to every related
            conversation. Rings count checks needing action, not completion.
          </p>
        </div>
        <div class="toolbar">
          <input
            v-model="query"
            type="search"
            aria-label="Filter chats and work items"
            placeholder="Find a chat, PR or work item"
          /><select v-model="mode" aria-label="Filter chat readiness">
            <option value="all">All chats</option>
            <option value="attention">Needs attention</option>
            <option value="draft">Draft PRs</option></select
          ><span class="muted">{{ visibleCards.length }} workstreams shown</span
          ><button
            v-if="metricFilter"
            type="button"
            @click="metricFilter = null"
          >
            Clear chart filter</button
          ><button
            type="button"
            aria-controls="cards"
            :aria-expanded="allExpanded"
            :disabled="!visibleCards.length"
            @click="toggleCards"
          >
            {{ allExpanded ? "Collapse all" : "Expand all" }}
          </button>
        </div>
        <div class="legend">
          <span
            v-for="[color, label] in [
              ['green', 'Pass / on / present'],
              ['amber', 'Pending / partial'],
              ['red', 'Fail / off / action needed'],
              ['gray', 'Unknown / not applicable'],
            ]"
            :key="color"
            :class="color"
            ><i class="dot" aria-hidden="true"></i>{{ label }}</span
          >
        </div>
        <div role="alert">
          <div
            v-for="error in [
              ...errors,
              ...(actions.error ? [actions.error] : []),
            ]"
            :key="error"
            class="error"
          >
            {{ error }}
          </div>
        </div>
        <section id="cards" aria-label="Chat cards grouped by Copilot project">
          <template v-for="group in chosen" :key="group.id">
            <section
              v-if="visibleCards.some((card) => card.groupId === group.id)"
              class="project-group"
              :aria-labelledby="'group-' + group.id"
            >
              <div class="project-heading">
                <h3 :id="'group-' + group.id">
                  <SafeLink :href="group.url"
                    >{{ group.name }}{{ group.url ? " ↗" : "" }}</SafeLink
                  >
                </h3>
                <small
                  >{{ group.kind }} ·
                  {{
                    visibleCards.filter((card) => card.groupId === group.id)
                      .length
                  }}
                  cards</small
                >
              </div>
              <div v-if="state" class="cards">
                <ChatCard
                  v-for="card in visibleCards.filter(
                    (card) => card.groupId === group.id,
                  )"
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
          <div v-if="state && !visibleCards.length" class="empty">
            No matching chats. Select a group or refresh Copilot discovery.
          </div>
        </section>
      </section>
      <section id="work" aria-labelledby="workTitle">
        <div class="chapter reveal visible">
          <div class="eyebrow">02 / The commitments</div>
          <h2 id="workTitle">
            Behind every change, a work item.
            <small>({{ chosenItems.length }})</small>
          </h2>
        </div>
        <p class="muted">
          Follow-up tasks remain visible even without a directly linked PR.
        </p>
        <WorkInventory :items="chosenItems" :rows="rows" :query="query" />
      </section>
      <p v-if="avatarFailures.size" class="muted" role="status">
        {{ avatarFailures.size }} avatar{{
          avatarFailures.size === 1 ? "" : "s"
        }}
        unavailable. {{ avatarFailures.values().next().value }}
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
      class="back-top"
      aria-label="Back to the top of the dashboard"
      >↑ Back to top</a
    >
    <ConfirmationDialog v-if="actions.dialog" />
    <TooltipPanel />
  </div>
</template>
