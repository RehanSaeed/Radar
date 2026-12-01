<script setup lang="ts">
import { computed } from "vue";
import type { Chat } from "../contracts";
import WorkingIndicator from "./WorkingIndicator.vue";
const props = defineProps<{
  /** Discovered conversation associated with this work. */
  chat: Chat;
}>();
const working = computed(
  () => props.chat.activity === "busy" && !props.chat.needsInput,
);
const label = computed(() =>
  props.chat.needsInput
    ? "Waiting for your input"
    : working.value
      ? "Chat is working" +
        (Number.isFinite(props.chat.busySeconds)
          ? " · busy for " + String(props.chat.busySeconds) + " seconds"
          : "") +
        "; no completion percentage is exposed"
      : props.chat.activity === "idle"
        ? "Chat is idle"
        : "Live chat activity is unavailable",
);
</script>
<template>
  <WorkingIndicator v-if="working" :label="label" />
  <span
    v-else
    class="chat-activity"
    :class="{ 'chat-activity--waiting': chat.needsInput }"
    :hidden="!chat.needsInput"
    role="img"
    :aria-label="label"
    :title="label"
  ></span>
</template>
<style scoped>
.chat-activity {
  inline-size: 1rem;
  block-size: 1rem;
  display: inline-block;
  position: relative;
  overflow: hidden;
  color: var(--text-color-muted, #656d76);
  flex: none;
}
.chat-activity[hidden] {
  display: none;
}
.chat-activity.chat-activity--waiting {
  border: 1px solid var(--amber);
  border-radius: 50%;
  color: var(--amber);
}
.chat-activity.chat-activity--waiting::after {
  content: "!";
  position: absolute;
  inset: 0;
  text-align: center;
  font: 600 0.6875rem/0.875rem var(--font-sans, system-ui);
}
</style>
