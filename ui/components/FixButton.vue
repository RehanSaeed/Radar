<script setup lang="ts">
import { computed } from "vue";
import { fixAvailable } from "../../provider/fixes.mjs";
import type { Chat, FixKind, Row, Snapshot, Tooltip } from "../contracts";
import { fixOwner } from "../presentation";
import { useActions } from "../actions";
const props = defineProps<{
  /** Verified pull request record being rendered. */
  row: Row;
  /** Discovered conversation associated with this work. */
  chat: Chat;
  /** Latest validated dashboard snapshot. */
  state: Snapshot;
  /** Stable parent identifier used to keep control IDs unique. */
  cardId: string;
  /** Supported control, icon or issue kind selecting its behavior. */
  kind: FixKind;
}>();
const actions = useActions();
const owner = computed(() => fixOwner(props.state, props.row, props.chat));
const issue = computed(() =>
  props.kind === "build"
    ? "broken builds"
    : props.kind === "conflicts"
      ? "merge conflicts"
      : "review feedback",
);
const verb = computed(() => (props.kind === "review" ? "address" : "fix"));
const reason = computed(() =>
  !actions.messaging
    ? "This Copilot host does not expose chat messaging."
    : !owner.value
      ? "No verified owning chat is available."
      : !props.row.head
        ? "Refresh the dashboard to identify the PR revision."
        : props.kind === "review" &&
            (props.row.stale || props.row.checks.comments.stale)
          ? "Refresh the dashboard to update the review feedback."
          : actions.busy
            ? "A request is being submitted."
            : "",
);
const tip = computed<Tooltip>(() => ({
  source: "Agent action",
  title: "Ask agent to " + verb.value + " " + issue.value,
  fields: [
    [
      "Issue",
      props.kind === "build"
        ? props.row.checks.build.text
        : props.kind === "conflicts"
          ? "Merge conflicts"
          : props.row.checks.comments.text,
      "red",
    ],
    ["PR", "#" + String(props.row.id)],
    [
      "Associated chat",
      owner.value?.name || "Unavailable",
      owner.value ? "green" : "gray",
    ],
    [
      "Request",
      reason.value || "Review, fix and validate",
      reason.value ? "amber" : "green",
    ],
  ],
  note: "Opens a confirmation with the exact request. It asks the associated agent to update this existing PR; it does not merge it or change auto-complete. Submission does not mean the issue is fixed.",
}));
const activate = (button: HTMLButtonElement) => {
  if (owner.value) actions.fix(props.row, owner.value, button, props.kind);
};
</script>
<template>
  <ActionButton
    v-if="fixAvailable(row, kind)"
    :id="cardId + '-fix-' + kind"
    class="fix-button"
    :label="'Ask agent to ' + verb + ' ' + issue + ' for PR #' + row.id"
    kind="fix"
    :inline="kind === 'conflicts'"
    :reason="reason"
    :tip="tip"
    @activate="activate"
  />
</template>
