<script setup lang="ts">
import { computed, useId } from "vue";
import { completionReason } from "../presentation";
import type { Column, Row } from "../contracts";
import { useActions } from "../actions";
const props = defineProps<{
  /** Current PR and readiness observations displayed in the dashboard. */
  row: Row;
  /** Status checks visible on the selected PR panel. */
  columns: Column[];
}>();
const actions = useActions();
const id = useId();
const reason = computed(() => completionReason(props.row, props.columns));
const label = computed(() => `Complete PR #${String(props.row.id)}`);
const unavailableAttributes = computed(() =>
  reason.value
    ? {
        tabindex: 0,
        role: "group",
        "aria-label": label.value,
        "aria-describedby": `${id}-note`,
      }
    : {},
);
const activate = (event: MouseEvent) => {
  if (event.currentTarget instanceof HTMLButtonElement)
    void actions.complete(props.row, event.currentTarget, props.columns);
};
</script>
<template>
  <div
    v-if="row.scope?.provider !== 'github'"
    class="completion-button"
    v-bind="unavailableAttributes"
  >
    <button
      :id="id"
      class="completion-button__control"
      type="button"
      :aria-label="label"
      :aria-describedby="id + '-note'"
      :disabled="!!reason"
      :title="reason || 'Review completion details.'"
      @click="activate"
    >
      Complete
    </button>
    <span :id="id + '-note'" class="u-visually-hidden">
      {{
        reason ||
        "Review the account, target and revision before completing this PR."
      }}
    </span>
  </div>
</template>
<style scoped>
.completion-button {
  display: grid;
  justify-items: end;
  margin-inline-start: auto;
}
.completion-button__control {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-block-size: 2.75rem;
  padding: var(--space-2) var(--space-4);
  border-color: #107c10;
  border-radius: 0.25rem;
  background: #107c10;
  color: #fff;
  font-weight: 600;
}
.completion-button__control:hover:not(:disabled) {
  border-color: #0b5a0b;
  background: #0b5a0b;
}
.completion-button__control:disabled {
  cursor: not-allowed;
  opacity: 0.65;
}
@media (forced-colors: active) {
  .completion-button__control {
    border-color: ButtonText;
    background: ButtonFace;
    color: ButtonText;
  }
}
</style>
