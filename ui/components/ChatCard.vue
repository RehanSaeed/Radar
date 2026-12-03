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
            <svg
              class="chat-card__collapse-icon"
              viewBox="0 0 8 8"
              aria-hidden="true"
              focusable="false"
            >
              <path :d="collapsePath" />
            </svg></button
          ><ChatActivity :chat="chat" /><SafeLink
            class="chat-card__link"
            :href="card.chat.url"
            >{{ card.chat.name }}</SafeLink
          >
        </h4>
        <div class="chat-card__summary">
          <p class="chat-card__subtitle" :title="activityDetail">
            {{ activityLabel }}
          </p>
          <ActionButton
            :id="id + '-summary'"
            class="chat-card__summary-action"
            label="Ask agent for a status and blocker summary"
            kind="comments"
            :reason="summaryReason"
            :tip="summaryTip"
            inline
            @activate="requestSummary"
          />
        </div>
        <p v-if="summaryMessage" class="chat-card__summary-text">
          {{ summaryMessage }}
        </p>
        <div v-if="relatedChats.length" class="chat-card__related-chats">
          <span>Other linked chats:</span
          ><SafeLink
            v-for="other in relatedChats"
            :key="other.url"
            class="chat-card__link"
            :href="other.url"
            title="A distinct session linked to the same work."
            >{{ other.label }}</SafeLink
          >
        </div>
      </div>
      <ReadinessRing v-if="active" :counts="counts" />
    </div>
    <div :id="bodyId" class="chat-card__body" :hidden="collapsed">
      <template v-if="active">
        <hr
          v-if="!items.length && emptyWorkLabel"
          class="chat-card__pr-divider"
        />
        <LinkedWorkSummary
          :items="items"
          :chat="card.chat"
          :card-id="id"
          :empty-label="emptyWorkLabel"
        />
        <hr class="chat-card__pr-divider chat-card__pr-divider--header" />
        <PullRequestTabs
          v-if="card.prs.length > 1"
          :rows="card.prs"
          :selected="active.url"
          :card-id="id"
          :chat-name="card.chat.name"
          @select="selected = $event"
        />
        <PullRequestPanel
          :id="id + '-pr-panel'"
          v-bind="panelAttrs"
          :row="active"
          :chat="card.chat"
          :state="state"
        />
      </template>
      <p v-else class="chat-card__empty u-muted">
        No linked pull request. PR checks unavailable.
      </p>
    </div>
  </article>
</template>
<script setup lang="ts">
import { computed, ref, useId } from "vue";
import { linkedChatWorkItems } from "../../provider/estimates.mjs";
import type { Activity, Card, Row, Snapshot, Tooltip } from "../contracts";
import { useActions } from "../actions";
import { distribution, prTabId } from "../presentation";
import { hideTooltip } from "../tooltip";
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
const actions = useActions();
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
const relatedChats = computed(() => {
  const primary = props.card.chat;
  const others = props.card.chats.filter(
    (other) =>
      other.url !== primary.url &&
      !(primary.id && other.id && primary.id === other.id),
  );
  const names = [primary, ...others].map((chat) =>
    chat.name.trim().toLocaleLowerCase(),
  );
  return others.map((other) => {
    const name = other.name.trim().toLocaleLowerCase();
    return {
      ...other,
      label:
        names.filter((item) => item === name).length > 1
          ? `${other.name} (session: ${other.id || other.url})`
          : other.name,
    };
  });
});
const id = computed(
  () => instanceId + "-card-" + encodeURIComponent(props.card.chat.url),
);
const summaryTargetVerified = computed(() =>
  props.state.groups
    ?.flatMap((group) => group.chats)
    .some(
      (item) =>
        !!props.card.chat.id &&
        item.id === props.card.chat.id &&
        item.url === props.card.chat.url,
    ),
);
const summaryReason = computed(() => {
  return !actions.messaging
    ? "This Copilot host does not expose chat messaging."
    : !summaryTargetVerified.value
      ? "No verified chat target is available. Refresh the dashboard."
      : actions.busy
        ? "A request is being submitted."
        : "";
});
const summaryMessage = computed(() =>
  !actions.messaging
    ? "Chat messaging unavailable."
    : !summaryTargetVerified.value
      ? "Refresh to verify this chat."
      : "",
);
const summaryTip = computed<Tooltip>(() => ({
  source: "Agent action",
  title: "Ask agent for a status and blocker summary",
  fields: [
    ["Chat", props.card.chat.name],
    ["Request availability", summaryReason.value || "Available"],
  ],
  note: "Radar can submit this report-only request but does not currently receive the agent's reply. Host acceptance does not mean the summary is complete.",
}));
const bodyId = computed(() => id.value + "-body");
const items = computed(() =>
  linkedChatWorkItems(props.card.prs, props.state.workItems),
);
const emptyWorkLabel = computed(() =>
  props.card.prs.every((row) => row.scope?.provider === "github")
    ? "GitHub issues aren't available for this connector."
    : undefined,
);
const counts = computed(() =>
  active.value
    ? distribution(active.value)
    : { green: 0, amber: 0, red: 0, gray: 8 },
);
const activityFresh = computed(
  () =>
    !!props.activity &&
    props.now - Date.parse(props.activity.observedAt) < 10000,
);
const activityEntry = computed(() =>
  activityFresh.value
    ? props.activity?.sessions.find(
        (item) =>
          item.id ===
          (props.card.chat.id || props.card.chat.url.split("/").at(-1)),
      )
    : undefined,
);
const omittedFromScopedActivity = computed(
  () =>
    activityFresh.value &&
    !activityEntry.value &&
    props.activity?.scope === "coordinated_sessions",
);
const chat = computed(() => ({
  ...props.card.chat,
  activity: "unknown" as const,
  needsInput: false,
  ...activityEntry.value,
}));
const collapseLabel = computed(
  () => (props.collapsed ? "Expand " : "Collapse ") + props.card.chat.name,
);
const collapsePath = computed(() =>
  props.collapsed ? "M0 0 8 4 0 8z" : "M0 2h8L4 6z",
);
const activityLabel = computed(() =>
  chat.value.needsInput
    ? "Needs your input"
    : chat.value.activity === "busy"
      ? "Working"
      : chat.value.activity === "idle"
        ? "Idle"
        : omittedFromScopedActivity.value
          ? "Not in live status"
          : "Activity unavailable",
);
const activityDetail = computed(() => {
  if (!activityFresh.value)
    return props.activity
      ? "The last live activity response is stale. Working indicators are paused until a fresh response arrives."
      : "No recent live activity response is available. This does not mean the chat is idle.";
  if (!activityEntry.value)
    return omittedFromScopedActivity.value
      ? "The host reports only this project's coordinated sessions and did not include this chat. Open the chat to check its activity; missing status does not mean idle."
      : "The host's latest activity response did not include this chat. Missing status does not mean idle.";
  if (chat.value.activity === "unknown" && !chat.value.needsInput)
    return "The host included this chat but did not report whether it is busy or idle. No activity is inferred from process liveness.";
  return "Live activity reported by Copilot. Internal step counts and task subtitles are not exposed.";
});
const panelAttrs = computed(() =>
  props.card.prs.length > 1 && active.value
    ? {
        role: "tabpanel",
        tabindex: 0,
        "aria-labelledby": prTabId(id.value, active.value.url),
      }
    : {},
);
const collapse = () => {
  hideTooltip();
  emit("collapse");
};
const requestSummary = (button: HTMLButtonElement) => {
  actions.summary(props.card.chat, button);
};
</script>
<style scoped>
.chat-card {
  --card-inset: 1.375rem;
  --card-text-size: 0.875rem;
  --card-label-size: 0.8125rem;
  --card-detail-size: 0.75rem;
  --card-line-height: 1.5;
  border: 1px solid var(--line);
  border-radius: 0.75rem;
  overflow: hidden;
  background: var(--canvas-background);
}
.chat-card__top {
  padding: var(--card-inset) var(--card-inset) var(--space-3);
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
}
.chat-card__collapse {
  inline-size: 1.75rem;
  block-size: 1.75rem;
  flex: none;
  display: grid;
  place-items: center;
  margin-inline: -0.625rem 0.625rem;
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
.chat-card__collapse-icon {
  inline-size: 0.5rem;
  block-size: 0.5rem;
  fill: currentColor;
}
.chat-card__body[hidden] {
  display: none;
}
.chat-card__title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.chat-card__link {
  min-inline-size: 0;
  overflow-wrap: anywhere;
  text-decoration: none;
}
.chat-card__link:hover,
.chat-card__link:focus-visible {
  text-decoration: underline;
}
.chat-card__subtitle {
  min-inline-size: 0;
  margin: 0;
  font-size: var(--card-detail-size);
  color: var(--gray);
  line-height: var(--card-line-height);
}
.chat-card__summary {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-inline-start: 2.25rem;
}
.chat-card__summary-text {
  flex: 1;
  min-inline-size: 0;
  margin: 0 0 0 2.25rem;
  color: var(--gray);
  font-size: var(--card-detail-size);
  line-height: var(--card-line-height);
  overflow-wrap: anywhere;
}
.chat-card__pr {
  padding: 0 1.375rem;
}
.chat-card__empty {
  margin: 0;
  padding: 0 var(--card-inset) var(--space-4);
  font-size: var(--card-text-size);
  line-height: var(--card-line-height);
}
.chat-card__pr-divider {
  border: 0;
  border-block-start: 1px solid var(--line);
  margin: 0 var(--card-inset) var(--space-4);
}
.chat-card__pr-divider--header {
  margin-block-end: 0;
}
.chat-card__related-chats {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1) var(--space-2);
  margin-block-start: var(--space-2);
  font-size: var(--card-detail-size);
  line-height: var(--card-line-height);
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
  .chat-card {
    --card-inset: 1.125rem;
  }
  .chat-card__pr {
    padding: 0 1.125rem;
  }
  .chat-card__empty {
    padding-inline: 1.125rem;
  }
}
.chat-card .chat-card__heading {
  margin: 0;
  font-size: 1.125rem;
  line-height: var(--card-line-height);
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
