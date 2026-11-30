<script setup lang="ts">
import { computed } from "vue";
import type { Chat, Tooltip, WorkItem } from "../contracts";
import { useActions } from "../actions";
import ActionButton from "./ActionButton.vue";
const props = defineProps<{
  /** Discovered conversation associated with this work. */
  chat: Chat;
  /** Directly linked recorded work items, preserving unknown estimates. */
  items: WorkItem[];
  /** Stable parent identifier used to keep control IDs unique. */
  cardId: string;
}>();
const actions = useActions();
const reason = computed(() =>
  !actions.messaging
    ? "This Copilot host does not expose chat messaging."
    : !props.chat.id
      ? "Refresh Copilot discovery to resolve this chat."
      : actions.busy
        ? "A request is being submitted."
        : "",
);
const tip = computed<Tooltip>(() => ({
  source: "Agent action",
  title: "Update estimates",
  fields: [
    [
      "Request",
      reason.value || "Ask agent to review and update",
      reason.value ? "amber" : "green",
    ],
    [
      "Associated chat",
      props.chat.name || "Unavailable",
      props.chat.id ? "green" : "gray",
    ],
    ["Linked work items", props.items.length],
    ["Scope", "Total and remaining work"],
    ["Completed work", "Preserved", "green"],
  ],
  note: "Opens a confirmation with the exact request for all linked work items on this card. The agent checks the actual work and confirmed project units; missing estimates are not invented. Submission does not mean estimates have been updated.",
}));
</script>
<template>
  <ActionButton
    :id="cardId + '-estimates'"
    class="estimate-button"
    label="Update estimates"
    kind="estimates"
    inline
    :reason="reason"
    :tip="tip"
    @activate="actions.estimates(chat, items, $event)"
  />
</template>
