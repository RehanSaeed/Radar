<script setup lang="ts">
import { computed } from "vue";
import type { Chat } from "../contracts";
const props = defineProps<{ chat: Chat }>();
const working = computed(
  () => props.chat.activity === "busy" && !props.chat.needsInput,
);
const label = computed(() =>
  props.chat.needsInput
    ? "Waiting for your input"
    : working.value
      ? "Chat is working" +
        (Number.isFinite(props.chat.busySeconds)
          ? " · busy for " + props.chat.busySeconds + " seconds"
          : "") +
        "; no completion percentage is exposed"
      : props.chat.activity === "idle"
        ? "Chat is idle"
        : "Live chat activity is unavailable",
);
const dots = Array.from({ length: 8 }, (_, index) => ({
  x: index % 2 ? 9 : 5,
  y: 1 + Math.floor(index / 2) * 4,
  i: (3 - Math.floor(index / 2)) * 2 + (index % 2),
}));
</script>
<template>
  <span
    class="chat-pulse"
    :class="{ 'is-working': working, waiting: chat.needsInput }"
    :hidden="!working && !chat.needsInput"
    :role="working ? 'progressbar' : 'img'"
    :aria-label="label"
    :aria-valuetext="
      working ? 'Working; completion percentage unavailable' : undefined
    "
    :title="label"
  >
    <span
      v-for="dot in dots"
      :key="dot.i"
      :style="{ '--x': dot.x, '--y': dot.y, '--i': dot.i }"
    ></span>
  </span>
</template>
