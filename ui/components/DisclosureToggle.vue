<template>
  <button
    class="disclosure-toggle"
    type="button"
    :aria-controls="controls"
    :aria-expanded="expanded"
    :aria-label="label"
    :disabled="disabled"
  >
    <svg
      class="disclosure-toggle__icon"
      viewBox="0 0 8 8"
      aria-hidden="true"
      focusable="false"
    >
      <path :d="path" />
    </svg>
  </button>
</template>
<script setup lang="ts">
import { computed } from "vue";

const props = defineProps<{
  /** ID of the content whose visibility this button controls. */
  controls: string;
  /** Whether the controlled content is currently expanded. */
  expanded: boolean;
  /** Accessible action label including the controlled content's name. */
  label: string;
  /** Prevents changes while expansion state is loading. */
  disabled?: boolean;
}>();
const path = computed(() =>
  props.expanded ? "M0 2h8L4 6z" : "M0 0 8 4 0 8z",
);
</script>
<style scoped>
.disclosure-toggle {
  inline-size: 1.75rem;
  block-size: 1.75rem;
  flex: none;
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 0.25rem;
  background: transparent;
  color: var(--gray);
  font-size: 0.9375rem;
}
.disclosure-toggle:hover {
  background: var(--surface);
  color: var(--canvas-text);
}
.disclosure-toggle__icon {
  inline-size: 0.5rem;
  block-size: 0.5rem;
  fill: currentColor;
}
</style>
