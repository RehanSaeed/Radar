<template>
  <div
    class="signal-tile"
    :class="[
      statusClass(evidence.check.color),
      {
        'signal-tile--has-control': hasControl,
      },
    ]"
    :data-signal="signal"
  >
    <details class="signal-tile__details">
      <summary
        :id="cardId + '-' + signal"
        v-tooltip="evidence.tip"
        class="signal-tile__summary"
      >
        <span class="signal-tile__label"
          ><SignalIcon :kind="signal" /><span>{{ label }}</span></span
        >
        <span class="signal-tile__status"
          ><i class="radar-status__dot" aria-hidden="true"></i
          ><span
            >{{ evidence.status
            }}<sup
              ><SafeLink
                class="signal-tile__link"
                :href="evidenceSource(row, signal, state)"
                :aria-label="'Open evidence source for ' + label"
                >↗</SafeLink
              ></sup
            ></span
          ></span
        >
        <SignalBreakdown
          :row="row"
          :signal="signal"
          :people="evidence.people"
          :parts="evidence.parts"
        />
      </summary>
      <div class="signal-tile__evidence">
        <p v-if="signal !== 'reviewers'">{{ evidence.check.detail }}</p>
        <SafeLink
          v-if="evidence.check.url"
          class="signal-tile__link"
          :href="evidence.check.url"
          >Open evidence source</SafeLink
        >
        <BuildEvidence v-if="signal === 'build'" :row="row" />
      </div>
    </details>
    <FixButton
      v-if="signal === 'build'"
      :row="row"
      :chat="chat"
      :state="state"
      :card-id="cardId"
      kind="build"
    />
    <FixButton
      v-if="reviewActionAvailable"
      :row="row"
      :chat="chat"
      :state="state"
      :card-id="cardId"
      kind="review"
    />
    <ReviewRequestButton
      v-if="humanReviewActionAvailable"
      :row="row"
      :chat="chat"
      :state="state"
      :card-id="cardId"
    />
    <GithubReviewButton
      v-if="githubReviewActionVisible"
      :row="row"
      :card-id="cardId"
    />
    <AutocompleteButton
      v-if="signal === 'autocomplete' && row.scope?.provider !== 'github'"
      class="signal-tile__autocomplete"
      :row="row"
    />
  </div>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { fixAvailable } from "../../provider/fixes.mjs";
import { humanReviewAvailable } from "../../provider/review-request.mjs";
import type { Chat, Row, Signal, Snapshot } from "../contracts";
import { evidenceSource, statusClass } from "../presentation";
import { signalEvidence } from "../signal-evidence";
import { vTooltip } from "../tooltip";
const props = defineProps<{
  /** Verified pull request record being rendered. */
  row: Row;
  /** Readiness check key from the validated API contract. */
  signal: Signal;
  /** Human-readable accessible label for the control or observation. */
  label: string;
  /** Discovered conversation associated with this work. */
  chat: Chat;
  /** Stable parent identifier used to keep control IDs unique. */
  cardId: string;
  /** Latest validated dashboard snapshot. */
  state: Snapshot;
}>();
const evidence = computed(() =>
  signalEvidence(props.row, props.signal, props.label),
);
const reviewActionAvailable = computed(
  () => props.signal === "comments" && fixAvailable(props.row, "review"),
);
const humanReviewActionAvailable = computed(
  () => props.signal === "reviewers" && humanReviewAvailable(props.row),
);
const githubReviewActionVisible = computed(
  () => props.signal === "requested" && props.row.scope?.provider === "github",
);
const hasControl = computed(
  () =>
    (props.signal === "build" && fixAvailable(props.row, "build")) ||
    (props.signal === "autocomplete" &&
      props.row.scope?.provider !== "github") ||
    reviewActionAvailable.value ||
    humanReviewActionAvailable.value ||
    githubReviewActionVisible.value,
);
</script>
<style scoped>
.signal-tile {
  padding: var(--space-4);
  background: color-mix(in srgb, var(--status) 17%, var(--canvas-background));
  min-inline-size: 0;
  display: flex;
  flex-direction: column;
  position: relative;
}
.signal-tile__details {
  flex: 1;
}
.signal-tile--has-control .signal-tile__label {
  padding-inline-end: 1.875rem;
}
.signal-tile__autocomplete {
  position: absolute;
  inset-block-start: 0.625rem;
  inset-inline-end: 0.625rem;
}
.signal-tile__summary {
  cursor: pointer;
  list-style: none;
  display: grid;
  gap: var(--space-2);
}
.signal-tile__summary::-webkit-details-marker {
  display: none;
}
.signal-tile__label {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: var(--card-label-size, 0.8125rem);
  line-height: var(--card-line-height, 1.5);
}
.signal-tile__status {
  display: flex;
  align-items: baseline;
  font-size: var(--card-text-size, 0.875rem);
  line-height: var(--card-line-height, 1.5);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.signal-tile__evidence {
  font-size: var(--card-detail-size, 0.75rem);
  line-height: var(--card-line-height, 1.5);
  color: var(--gray);
  white-space: pre-wrap;
  margin-block-start: var(--space-3);
  overflow-wrap: anywhere;
}
.signal-tile__evidence .signal-tile__link {
  display: block;
  margin-block-start: var(--space-2);
}
</style>
