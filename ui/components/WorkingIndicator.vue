<template>
  <span
    class="working-indicator"
    role="progressbar"
    :aria-label="label"
    aria-valuetext="Working; completion percentage unavailable"
    :title="label"
  >
    <span
      v-for="dot in dots"
      :key="dot.order"
      class="working-indicator__dot"
      :class="'working-indicator__dot--' + dot.order"
      :data-order="dot.order"
    ></span>
  </span>
</template>
<script setup lang="ts">
withDefaults(
  defineProps<{
    /** Accessible description of the ongoing activity. */
    label?: string;
  }>(),
  { label: "Working" },
);
const dots = Array.from({ length: 8 }, (_, index) => ({
  order: (3 - Math.floor(index / 2)) * 2 + (index % 2),
}));
</script>
<style scoped>
.working-indicator {
  inline-size: 1rem;
  block-size: 1rem;
  display: inline-grid;
  grid-template-columns: repeat(2, 2px);
  grid-template-rows: repeat(4, 2px);
  gap: 2px;
  align-content: center;
  justify-content: center;
  overflow: hidden;
  color: var(--text-color-muted, #656d76);
  flex: none;
}
.working-indicator__dot {
  inline-size: 2px;
  block-size: 2px;
  border-radius: 50%;
  background: currentColor;
  animation: working-indicator-fall 2.4s cubic-bezier(0.4, 0, 0.2, 1) infinite
    both;
  animation-delay: calc(var(--i) * 80ms);
}
@keyframes working-indicator-fall {
  0% {
    opacity: 0;
    transform: translateY(-1rem);
  }
  6%,
  62% {
    opacity: 1;
    transform: translateY(0);
  }
  68%,
  100% {
    opacity: 0;
    transform: translateY(1rem);
  }
}
.working-indicator__dot--0 {
  --i: 0;
}
.working-indicator__dot--1 {
  --i: 1;
}
.working-indicator__dot--2 {
  --i: 2;
}
.working-indicator__dot--3 {
  --i: 3;
}
.working-indicator__dot--4 {
  --i: 4;
}
.working-indicator__dot--5 {
  --i: 5;
}
.working-indicator__dot--6 {
  --i: 6;
}
.working-indicator__dot--7 {
  --i: 7;
}
@media (prefers-reduced-motion: reduce) {
  .working-indicator__dot {
    animation: none;
    opacity: 1;
    transform: none;
  }
}
</style>
