<script setup lang="ts">
import { computed, useId } from "vue";
import { useActions } from "../actions";
import type { Row } from "../contracts";
import SignalIcon from "./SignalIcon.vue";
const props = defineProps<{
  /** Current verified PR, including revision and setting freshness. */
  row: Row;
}>();
const actions = useActions();
const id = useId();
const enabled = computed(() => props.row.checks.autocomplete.text === "On");
const label = computed(
  () =>
    (enabled.value ? "Turn off auto-complete" : "Turn on auto-complete") +
    " for PR #" +
    String(props.row.id),
);
const disabled = computed(
  () =>
    actions.busy ||
    props.row.stale ||
    props.row.checks.autocomplete.stale ||
    !props.row.head ||
    props.row.status.toLowerCase() !== "active",
);
const activate = (event: MouseEvent) => {
  if (event.currentTarget instanceof HTMLButtonElement)
    actions.autocomplete(props.row, event.currentTarget);
};
</script>
<template>
  <button
    :id="id"
    class="autocomplete-button"
    type="button"
    :aria-label="label"
    :aria-pressed="enabled"
    :disabled="!!disabled"
    @click="activate"
  >
    <SignalIcon kind="power" />
  </button>
</template>
<style scoped>
.autocomplete-button {
  inline-size: 1.75rem;
  block-size: 1.75rem;
  display: inline-grid;
  place-items: center;
  padding: var(--space-1);
  background: transparent;
  border-color: transparent;
  border-radius: 0.3125rem;
  --signal-icon-size: 1.0625rem;
}
.autocomplete-button:hover:not(:disabled) {
  background: var(--canvas-background);
  border-color: var(--line);
}
</style>
