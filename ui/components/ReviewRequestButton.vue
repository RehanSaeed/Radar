<template>
  <ActionButton
    v-if="humanReviewAvailable(row)"
    :id="cardId + '-human-review'"
    class="review-request-button"
    :label="'Ask agent to request human review for PR #' + row.id"
    kind="reviewers"
    :reason="reason"
    :tip="tip"
    @activate="activate"
  />
</template>
<script setup lang="ts">
import { computed } from "vue";
import { humanReviewAvailable } from "../../provider/review-request.mjs";
import type { Chat, Row, Snapshot, Tooltip } from "../contracts";
import { fixOwner } from "../presentation";
import { useActions } from "../actions";
const props = defineProps<{
  /** Verified pull request record being rendered. */
  row: Row;
  /** Discovered conversation associated with this work. */
  chat: Chat;
  /** Latest validated snapshot supplying signal order, scope and ownership. */
  state: Snapshot;
  /** Stable parent identifier used to keep control IDs unique. */
  cardId: string;
}>();
const actions = useActions();
const owner = computed(() => fixOwner(props.state, props.row, props.chat));
const reason = computed(() =>
  !actions.messaging
    ? "This Copilot host does not expose chat messaging."
    : !owner.value
      ? "No verified owning chat is available."
      : !props.row.head
        ? "Refresh the dashboard to identify the PR revision."
        : props.row.stale || props.row.checks.reviewers.stale
          ? "Refresh the dashboard to update reviewer evidence."
          : actions.busy
            ? "A request is being submitted."
            : "",
);
const tip = computed<Tooltip>(() => ({
  source: "Agent action",
  title: "Ask agent to request a human review",
  fields: [
    ["PR", "#" + String(props.row.id)],
    [
      "Associated chat",
      owner.value?.name || "Unavailable",
      owner.value ? "green" : "gray",
    ],
    [
      "Request",
      reason.value || "Use verified ownership or team information",
      reason.value ? "amber" : "green",
    ],
  ],
  note: "Opens a confirmation with the exact request. The agent must verify the person, current PR and permissions before asking the provider to request a review. The provider may notify the person; submission does not mean the review is complete.",
}));
const activate = (button: HTMLButtonElement) => {
  if (owner.value) actions.requestHumanReview(props.row, owner.value, button);
};
</script>
