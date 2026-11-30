<script setup lang="ts">
import { computed, nextTick, ref } from "vue";
import { linkedChatWorkItems } from "../../.github/extensions/scheduling-work/estimates.mjs";
import {
  prPresentation,
  remainingWorkTotal,
  visibleColumns,
} from "../../.github/extensions/scheduling-work/model.mjs";
import type { Activity, Card, Snapshot } from "../contracts";
import { distribution, formatWork } from "../presentation";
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
const props = defineProps<{
  card: Card;
  state: Snapshot;
  activity?: Activity;
  now: number;
  collapsed: boolean;
}>();
const emit = defineEmits<{ collapse: [] }>();
const selected = ref<string>();
const active = computed(
  () =>
    props.card.prs.find((row) => row.url === selected.value) ||
    props.card.prs[0],
);
const id = computed(() => "card-" + encodeURIComponent(props.card.chat.url));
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
    `${total.value.count} work items · project work units${total.value.unknown || total.value.originalUnknown ? " · partial estimates" : ""}. ≥ indicates a partial total; ? means no estimate was returned. Missing estimates are never counted as zero.`,
);
function tabId(url: string) {
  return id.value + "-pr-" + encodeURIComponent(url);
}
async function selectTab(index: number) {
  selected.value = props.card.prs[index].url;
  hideTooltip();
  await nextTick();
  document
    .getElementById(tabId(selected.value))
    ?.focus({ preventScroll: true });
}
function tabKey(event: KeyboardEvent, index: number) {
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
}
</script>
<template>
  <article :id="id" class="card reveal visible">
    <div class="card-top">
      <div>
        <h4 class="chat-title">
          <button
            class="card-collapse"
            type="button"
            :aria-controls="bodyId"
            :aria-expanded="!collapsed"
            :aria-label="(collapsed ? 'Expand ' : 'Collapse ') + card.chat.name"
            @click="
              hideTooltip();
              emit('collapse');
            "
          >
            {{ collapsed ? "▸" : "▾" }}</button><ChatActivity
            :chat="chat"
          /><SafeLink :href="card.chat.url">{{ card.chat.name }}</SafeLink>
        </h4>
        <p
          class="chat-subtitle"
          title="Copilot exposes live activity, but not its internal step counts or task subtitle through the current session API."
        >
          {{
            chat.needsInput
              ? "Needs your input"
              : chat.activity === "busy"
                ? "Working"
                : chat.activity === "idle"
                  ? "Idle"
                  : "Activity unavailable"
          }}
        </p>
        <div v-if="card.chats.length > 1" class="related-chats">
          <span>Other chat linked to this PR:</span
          ><template v-for="other in card.chats" :key="other.url"
            ><SafeLink
              v-if="other.url !== card.chat.url"
              :href="other.url"
              title="Copilot reports a distinct session linked to the same PR, not a second copy of this card."
              >{{ other.name }}</SafeLink
            ></template
          >
        </div>
      </div>
      <ReadinessRing :counts="counts" />
    </div>
    <div :id="bodyId" class="card-body" :hidden="collapsed">
      <template v-if="active">
        <template v-if="items.length">
          <WorkMosaic :items="items" />
          <div class="work-summary" :title="summary">
            <span class="work-totals"
              ><strong>{{
                total.estimated
                  ? (total.unknown ? "≥ " : "") + formatWork(total.value)
                  : "?"
              }}</strong
              ><span>(remaining)</span><span>/</span
              ><strong>{{
                total.originalEstimated
                  ? (total.originalUnknown ? "≥ " : "") +
                    formatWork(total.originalEstimate)
                  : "?"
              }}</strong
              ><span>(total)</span></span
            >
            <ProgressMark :items="items" /><EstimateButton
              :chat="card.chat"
              :items="items"
              :card-id="id"
            />
          </div>
        </template>
        <div v-else class="work-links">
          <small>No directly linked work items</small>
        </div>
        <hr class="pr-divider" />
        <div
          v-if="card.prs.length > 1"
          class="pr-tabs"
          role="tablist"
          :aria-label="'Pull requests for ' + card.chat.name"
        >
          <button
            v-for="(row, index) in card.prs"
            :id="tabId(row.url)"
            :key="row.url"
            class="pr-tab"
            :class="
              distribution(row).red
                ? 'red'
                : distribution(row).amber
                  ? 'amber'
                  : distribution(row).gray
                    ? 'gray'
                    : 'green'
            "
            type="button"
            role="tab"
            :aria-selected="row.url === active.url"
            :aria-controls="id + '-pr-panel'"
            :tabindex="row.url === active.url ? 0 : -1"
            :aria-label="'#' + row.id + ' · ' + row.title"
            @click="selectTab(index)"
            @keydown="tabKey($event, index)"
          >
            <i class="dot" aria-hidden="true"></i
            ><span class="pr-tab-label">#{{ row.id }} · {{ row.title }}</span>
          </button>
        </div>
        <div
          :id="id + '-pr-panel'"
          class="pr-panel"
          :role="card.prs.length > 1 ? 'tabpanel' : undefined"
          :tabindex="card.prs.length > 1 ? 0 : undefined"
          :aria-labelledby="card.prs.length > 1 ? tabId(active.url) : undefined"
        >
          <div class="pr pr-title">
            <span class="pr-badge" :class="presentation?.tone">{{
              presentation?.label
            }}</span><SafeLink :href="active.url"
              >#{{ active.id }} · {{ active.title }}</SafeLink
            >
          </div>
          <div v-if="presentation?.conflict" class="merge-warning">
            <SignalIcon kind="diff" /><span>Merge conflicts</span
            ><FixButton
              :row="active"
              :chat="card.chat"
              :state="state"
              :card-id="id"
              kind="conflicts"
            />
          </div>
          <div class="meter" aria-hidden="true">
            <span
              v-for="(count, color) in counts"
              :key="color"
              :class="color"
              :style="{
                width:
                  (count /
                    (Object.values(counts).reduce((a, b) => a + b, 0) || 1)) *
                    100 +
                  '%',
              }"
            ></span>
          </div>
          <div class="checks">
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
      <div v-else class="pr">
        <p class="muted">No linked PR data</p>
        <p class="muted">
          This conversation is visible in Copilot, but no verified PR
          association is exposed or configured. Its checks are unknown, not
          passing.
        </p>
      </div>
    </div>
  </article>
</template>
