<template>
  <ActionButton
    :id="cardId + '-github-review'"
    class="github-review-button"
    :label="'Request GitHub Copilot review for PR #' + row.id"
    kind="requested"
    :reason="reason"
    :tip="tip"
    @activate="activate"
  />
</template>
<script setup lang="ts">
import { computed } from "vue";
import type { Row, Tooltip } from "../contracts";
import { useActions } from "../actions";
import { githubReviewUnavailableReason } from "../../provider/github-review.mjs";
const props = defineProps<{
  /** Verified GitHub pull request being rendered. */
  row: Row;
  /** Stable parent identifier used to keep control IDs unique. */
  cardId: string;
}>();
const actions = useActions();
const reason = computed(
  () =>
    (actions.githubReviewAttempted(props.row)
      ? "Refresh the dashboard before trying this request again."
      : githubReviewUnavailableReason(
          props.row,
          actions.githubReviewAvailable,
        )) || undefined,
);
const tip = computed<Tooltip>(() => ({
  source: "GitHub review action",
  title: "Request a Copilot review",
  fields: [
    ["Pull request", "#" + String(props.row.id)],
    [
      "GitHub account",
      props.row.scope?.provider === "github"
        ? props.row.scope.account || "Unavailable"
        : "Unavailable",
      props.row.scope?.provider === "github" && props.row.scope.account
        ? "green"
        : "gray",
    ],
    [
      "Action",
      reason.value || "Request Copilot review",
      reason.value ? "amber" : "green",
    ],
  ],
  note: "Requires the selected GitHub account to match and the PR to remain accessible and unchanged. The request is sent only after confirmation; submission does not mean the review is complete.",
  url: props.row.url,
}));
const activate = (button: HTMLButtonElement) => {
  actions.requestGithubReview(props.row, button);
};
</script>
