<script setup lang="ts">
import { computed } from "vue";
import type { Chat } from "../contracts";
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
const dots = Array.from({ length: 8 }, (_, index) => ({
  i: (3 - Math.floor(index / 2)) * 2 + (index % 2),
}));
const role = computed(() => (working.value ? "progressbar" : "img"));
const valueText = computed(() =>
  working.value ? "Working; completion percentage unavailable" : undefined,
);
</script>
<template>
  <span
    class="chat-activity chat-activity__text"
    :class="{
      'chat-activity--working': working,
      'chat-activity--waiting': chat.needsInput,
    }"
    :hidden="!working && !chat.needsInput"
    :role="role"
    :aria-label="label"
    :aria-valuetext="valueText"
    :title="label"
  >
    <span
      v-for="dot in dots"
      :key="dot.i"
      class="chat-activity__dot chat-activity__text"
      :class="'chat-activity__dot--' + dot.i"
      :data-order="dot.i"
    ></span>
  </span>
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
.chat-activity .chat-activity__text {
  display: block;
  inline-size: 2px;
  block-size: 2px;
  border-radius: 50%;
  background: currentColor;
}
.chat-activity.chat-activity--working .chat-activity__text {
  animation: chat-working 3s cubic-bezier(0.4, 0, 0.2, 1) infinite both;
  animation-delay: calc(var(--i) * 140ms);
  animation-play-state: var(--working-animation-state, running);
}
.chat-activity:not(.chat-activity--working) .chat-activity__text {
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
@keyframes chat-working {
  0%,
  3% {
    opacity: 0;
    transform: translateY(-1rem);
  }
  7%,
  55% {
    opacity: 1;
    transform: translateY(0);
  }
  59%,
  100% {
    opacity: 0;
    transform: translateY(1rem);
  }
}
.chat-activity {
  display: inline-grid;
  grid-template-columns: repeat(2, 2px);
  grid-template-rows: repeat(4, 2px);
  gap: 2px;
  align-content: center;
  justify-content: center;
}
.chat-activity .chat-activity__dot {
  position: static;
}
.chat-activity__dot--0 {
  --i: 0;
}
.chat-activity__dot--1 {
  --i: 1;
}
.chat-activity__dot--2 {
  --i: 2;
}
.chat-activity__dot--3 {
  --i: 3;
}
.chat-activity__dot--4 {
  --i: 4;
}
.chat-activity__dot--5 {
  --i: 5;
}
.chat-activity__dot--6 {
  --i: 6;
}
.chat-activity__dot--7 {
  --i: 7;
}
@media (prefers-reduced-motion: reduce) {
  .chat-activity.chat-activity--working .chat-activity__dot {
    animation: none !important;
    opacity: 1;
    transform: none;
  }
}
</style>
