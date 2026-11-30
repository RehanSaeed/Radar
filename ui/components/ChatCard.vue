<script setup lang="ts">
import { computed, nextTick, ref, useId } from "vue";
import { linkedChatWorkItems } from "../../.github/extensions/scheduling-work/estimates.mjs";
import {
  prPresentation,
  remainingWorkTotal,
  visibleColumns,
} from "../../.github/extensions/scheduling-work/model.mjs";
import type { Activity, Card, Row, Snapshot } from "../contracts";
import { distribution, formatWork, statusClass } from "../presentation";
import { hideTooltip } from "../tooltip";
import SafeLink from "./SafeLink.vue";
import ReadinessRing from "./ReadinessRing.vue";
import ChatActivity from "./ChatActivity.vue";
import WorkMosaic from "./WorkMosaic.vue";
import ProgressMark from "./ProgressMark.vue";
import EstimateButton from "./EstimateButton.vue";
import FixButton from "./FixButton.vue";
import SignalTile from "./SignalTile.vue";
import SignalIcon from "./SignalIcon.vue";
import ValueBar from "./ValueBar.vue";
const props = defineProps<{
  /** Primary workstream identity, related conversations and associated PRs. */
  card: Card;
  /** Latest validated dashboard snapshot. */
  state: Snapshot;
  /** Latest live activity observations, separately aged from PR data. */
  activity?: Activity;
  /** Current epoch milliseconds used to expire stale activity. */
  now: number;
  /** Whether the card body is hidden while retaining its state. */
  collapsed: boolean;
}>();
const emit = defineEmits<{
  /** Requests a change to this card's expanded state. */
  collapse: [];
}>();
const selected = ref<string>();
const active = computed<Row | undefined>(
  () =>
    props.card.prs.find((row) => row.url === selected.value) ||
    props.card.prs[0],
);
const instanceId = useId();
const id = computed(
  () => instanceId + "-card-" + encodeURIComponent(props.card.chat.url),
);
const bodyId = computed(() => id.value + "-body");
const items = computed(() =>
  linkedChatWorkItems(props.card.prs, props.state.workItems),
);
const total = computed(() => remainingWorkTotal(items.value));
const counts = computed(() =>
  active.value
    ? distribution(active.value)
    : { green: 0, amber: 0, red: 0, gray: 8 },
);
const presentation = computed(() =>
  active.value
    ? prPresentation(active.value.status, active.value.mergeStatus)
    : null,
);
const chat = computed(() => {
  const entry =
    props.activity && props.now - Date.parse(props.activity.observedAt) < 10000
      ? props.activity.sessions.find(
          (item) =>
            item.id ===
            (props.card.chat.id || props.card.chat.url.split("/").at(-1)),
        )
      : undefined;
  return {
    ...props.card.chat,
    activity: "unknown" as const,
    needsInput: false,
    ...entry,
  };
});
const summary = computed(
  () =>
    `${String(total.value.count)} work items · project work units${total.value.unknown || total.value.originalUnknown ? " · partial estimates" : ""}. ≥ indicates a partial total; ? means no estimate was returned. Missing estimates are never counted as zero.`,
);
const collapseLabel = computed(
  () => (props.collapsed ? "Expand " : "Collapse ") + props.card.chat.name,
);
const collapseSymbol = computed(() => (props.collapsed ? "▸" : "▾"));
const activityLabel = computed(() =>
  chat.value.needsInput
    ? "Needs your input"
    : chat.value.activity === "busy"
      ? "Working"
      : chat.value.activity === "idle"
        ? "Idle"
        : "Activity unavailable",
);
const remaining = computed(() =>
  total.value.estimated
    ? (total.value.unknown ? "≥ " : "") + formatWork(total.value.value)
    : "?",
);
const original = computed(() =>
  total.value.originalEstimated
    ? (total.value.originalUnknown ? "≥ " : "") +
      formatWork(total.value.originalEstimate)
    : "?",
);
const meterParts = computed(() =>
  Object.entries(counts.value).map(([color, count]) => ({
    color: color as keyof typeof counts.value,
    count,
  })),
);
const tabs = computed(() =>
  props.card.prs.map((row) => {
    const counts = distribution(row);
    return {
      row,
      tone: counts.red
        ? "red"
        : counts.amber
          ? "amber"
          : counts.gray
            ? "gray"
            : "green",
      selected: row.url === active.value?.url,
      tabIndex: row.url === active.value?.url ? 0 : -1,
    };
  }),
);
const panelAttrs = computed(() =>
  props.card.prs.length > 1 && active.value
    ? {
        role: "tabpanel",
        tabindex: 0,
        "aria-labelledby": tabId(active.value.url),
      }
    : {},
);
const collapse = () => {
  hideTooltip();
  emit("collapse");
};
const tabId = (url: string) => {
  return id.value + "-pr-" + encodeURIComponent(url);
};
const selectTab = async (index: number) => {
  const row = props.card.prs.at(index);
  if (!row)
    throw Error("The selected pull-request tab is no longer available.");
  selected.value = row.url;
  hideTooltip();
  await nextTick();
  document
    .getElementById(tabId(selected.value))
    ?.focus({ preventScroll: true });
};
const tabKey = (event: KeyboardEvent, index: number) => {
  const length = props.card.prs.length;
  const target =
    event.key === "ArrowRight"
      ? (index + 1) % length
      : event.key === "ArrowLeft"
        ? (index + length - 1) % length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? length - 1
            : null;
  if (target === null) return;
  event.preventDefault();
  void selectTab(target);
};
</script>
<template>
  <article :id="id" class="chat-card">
    <div class="chat-card__top">
      <div>
        <h4 class="chat-card__title chat-card__heading">
          <button
            class="chat-card__collapse"
            type="button"
            :aria-controls="bodyId"
            :aria-expanded="!collapsed"
            :aria-label="collapseLabel"
            @click="collapse"
          >
            {{ collapseSymbol }}</button><ChatActivity :chat="chat" /><SafeLink
            class="chat-card__link"
            :href="card.chat.url"
            >{{ card.chat.name }}</SafeLink
          >
        </h4>
        <p
          class="chat-card__subtitle"
          title="Copilot exposes live activity, but not its internal step counts or task subtitle through the current session API."
        >
          {{ activityLabel }}
        </p>
        <div v-if="card.chats.length > 1" class="chat-card__related-chats">
          <span>Other chat linked to this PR:</span
          ><template v-for="other in card.chats" :key="other.url"
            ><SafeLink
              v-if="other.url !== card.chat.url"
              class="chat-card__link"
              :href="other.url"
              title="Copilot reports a distinct session linked to the same PR, not a second copy of this card."
              >{{ other.name }}</SafeLink
            ></template
          >
        </div>
      </div>
      <ReadinessRing :counts="counts" />
    </div>
    <div :id="bodyId" class="chat-card__body" :hidden="collapsed">
      <template v-if="active">
        <template v-if="items.length">
          <WorkMosaic :items="items" />
          <div class="chat-card__work-summary" :title="summary">
            <span class="chat-card__work-totals"
              ><strong class="chat-card__value">{{ remaining }}</strong
              ><span>(remaining)</span><span>/</span
              ><strong class="chat-card__value">{{ original }}</strong
              ><span>(total)</span></span
            >
            <ProgressMark :items="items" inline /><EstimateButton
              :chat="card.chat"
              :items="items"
              :card-id="id"
            />
          </div>
        </template>
        <div v-else class="chat-card__work-links">
          <small>No directly linked work items</small>
        </div>
        <hr class="chat-card__pr-divider" />
        <div
          v-if="card.prs.length > 1"
          class="chat-card__pr-tabs"
          role="tablist"
          :aria-label="'Pull requests for ' + card.chat.name"
        >
          <button
            v-for="(tab, index) in tabs"
            :id="tabId(tab.row.url)"
            :key="tab.row.url"
            class="chat-card__pr-tab"
            :class="statusClass(tab.tone)"
            type="button"
            role="tab"
            :aria-selected="tab.selected"
            :aria-controls="id + '-pr-panel'"
            :tabindex="tab.tabIndex"
            :aria-label="'#' + tab.row.id + ' · ' + tab.row.title"
            @click="selectTab(index)"
            @keydown="tabKey($event, index)"
          >
            <i class="radar-status__dot" aria-hidden="true"></i
            ><span class="chat-card__pr-tab-label"
              >#{{ tab.row.id }} · {{ tab.row.title }}</span
            >
          </button>
        </div>
        <div
          :id="id + '-pr-panel'"
          class="chat-card__pr-panel"
          v-bind="panelAttrs"
        >
          <div class="chat-card__pr chat-card__pr-title">
            <span
              class="chat-card__pr-badge"
              :class="'chat-card__pr-badge--' + presentation?.tone"
              >{{ presentation?.label }}</span><SafeLink
              class="chat-card__link"
              :href="active.url"
              >#{{ active.id }} · {{ active.title }}</SafeLink
            >
          </div>
          <div v-if="presentation?.conflict" class="chat-card__merge-warning">
            <SignalIcon kind="diff" /><span>Merge conflicts</span
            ><FixButton
              :row="active"
              :chat="card.chat"
              :state="state"
              :card-id="id"
              kind="conflicts"
            />
          </div>
          <ValueBar class="chat-card__meter" :parts="meterParts" />
          <div class="chat-card__checks">
            <SignalTile
              v-for="[key, label] in visibleColumns(
                active.checks,
                state.columns,
              )"
              :key="active.url + key"
              :row="active"
              :signal="key"
              :label="label"
              :chat="card.chat"
              :state="state"
              :card-id="id"
            />
          </div>
        </div>
      </template>
      <div v-else class="chat-card__pr">
        <p class="u-muted">No linked PR data</p>
        <p class="u-muted">
          This conversation is visible in Copilot, but no verified PR
          association is exposed or configured. Its checks are unknown, not
          passing.
        </p>
      </div>
    </div>
  </article>
</template>
<style scoped>
.chat-card {
  border: 1px solid var(--line);
  border-radius: 0.75rem;
  overflow: hidden;
  background: var(--canvas-background);
}
.chat-card__top {
  padding: 1.375rem 1.375rem var(--space-4);
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.9375rem;
}
.chat-card__collapse {
  inline-size: 1.375rem;
  block-size: 1.625rem;
  flex: none;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 0.25rem;
  background: transparent;
  color: var(--gray);
  font-size: 0.9375rem;
}
.chat-card__collapse:hover {
  background: var(--surface);
  color: var(--canvas-text);
}
.chat-card__body[hidden] {
  display: none;
}
.chat-card__title {
  display: flex;
  align-items: center;
  gap: 0.4375rem;
}
.chat-card__subtitle {
  margin: 0.3125rem 0 0 1.8125rem;
  font-size: 0.75rem;
  color: var(--gray);
  line-height: 1.45;
}
.chat-card__pr {
  padding: 0 1.375rem;
}
.chat-card__pr .chat-card__link {
  display: block;
  text-decoration: none;
  font-weight: 600;
  line-height: 1.45;
}
.chat-card__pr .chat-card__link:hover {
  text-decoration: underline;
}
.chat-card__pr-title {
  margin-block-end: 0.875rem;
}
.chat-card__pr-title > .chat-card__link {
  display: inline;
}
.chat-card__pr-title .chat-card__pr-badge {
  margin-inline-end: var(--space-2);
  vertical-align: middle;
  white-space: nowrap;
}
.chat-card__pr-tabs {
  display: flex;
  gap: var(--space-1);
  overflow-x: auto;
  margin: 0 1.375rem 0.875rem;
  border-block-end: 1px solid var(--line);
  padding-block-end: 1px;
}
.chat-card__pr-tab {
  display: flex;
  align-items: center;
  gap: 0.375rem;
  flex: none;
  border: 0;
  border-block-end: 2px solid transparent;
  border-radius: 0.25rem 0.25rem 0 0;
  padding: var(--space-2) 0.625rem;
  background: transparent;
  color: var(--gray);
  font-size: 0.75rem;
}
.chat-card__pr-tab:hover {
  background: var(--surface);
}
.chat-card__pr-tab[aria-selected="true"] {
  border-block-end-color: var(--true-color-blue, #0969da);
  color: var(--canvas-text);
  font-weight: 600;
}
.chat-card__pr-tab .radar-status__dot {
  inline-size: 0.4375rem;
  block-size: 0.4375rem;
  flex-basis: 0.4375rem;
  margin: 0;
}
.chat-card__pr-tab-label {
  max-inline-size: 13.75rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.chat-card__pr-badge {
  display: inline-flex;
  align-items: center;
  min-block-size: 1.375rem;
  padding: 2px 0.625rem;
  border-radius: 0.75rem;
  background: #656565;
  color: #fff;
  font:
    600 0.75rem/1.125rem "Segoe UI",
    sans-serif;
}
.chat-card__pr-badge.chat-card__pr-badge--active {
  background: #0078d4;
}
.chat-card__pr-badge.chat-card__pr-badge--completed {
  background: #107c10;
}
.chat-card__pr-badge.chat-card__pr-badge--abandoned {
  background: #605e5c;
}
.chat-card__merge-warning {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5625rem;
  margin: 0 1.375rem 0.875rem;
  padding: var(--space-3);
  border: 1px solid #d13438;
  border-radius: 0.25rem;
  background: color-mix(in srgb, #fde7e9 85%, var(--canvas-background));
  color: #a4262c;
  font-weight: 600;
}
.chat-card__work-links {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  padding: 0 1.375rem 1.125rem;
}
.chat-card__work-summary {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 0.375rem;
  margin: 0 var(--space-5) 1.125rem;
  font-size: 0.6875rem;
  color: var(--gray);
}
.chat-card__pr-divider {
  border: 0;
  border-block-start: 1px solid var(--line);
  margin: 0 1.375rem 0.875rem;
}
.chat-card__work-totals {
  display: inline-flex;
  align-items: baseline;
  gap: var(--space-1);
  white-space: nowrap;
  flex: none;
}
.chat-card__work-summary .chat-card__value {
  font: 600 0.875rem var(--font-sans, system-ui);
  color: var(--canvas-text);
}
.chat-card__related-chats {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  margin-block-start: 0.375rem;
  font-size: 0.6875rem;
}
.chat-card__meter {
  display: flex;
  block-size: 0.625rem;
  background: var(--surface);
}
.chat-card__checks {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  background: var(--line);
  border-block-start: 1px solid var(--line);
  border-block-end: 1px solid var(--line);
}
.chat-card__checks > .signal-tile:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}
.chat-card {
  transition:
    box-shadow 0.2s,
    border-color 0.2s;
}
.chat-card:hover,
.chat-card:focus-within {
  border-color: var(--text-color-muted, #59636e);
  box-shadow: 0 0.375rem 1.25rem #0000000c;
}
@media (max-width: 600px) {
  .chat-card__top {
    padding: 1.125rem;
  }
  .chat-card__pr {
    padding: 0 1.125rem;
  }
  .chat-card__work-links {
    padding: 0 1.125rem var(--space-4);
  }
}
.chat-card .chat-card__heading {
  margin: 0;
  font-size: 1.25rem;
  line-height: 1.35;
}
.chat-card .chat-card__heading .chat-card__link {
  color: var(--true-color-blue, #0969da);
  text-decoration: none;
}
.chat-card .chat-card__heading .chat-card__link:hover,
.chat-card .chat-card__heading .chat-card__link:focus-visible {
  text-decoration: underline;
}
</style>
