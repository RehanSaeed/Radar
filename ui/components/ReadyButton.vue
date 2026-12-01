<script setup lang="ts">
import { computed, useId } from "vue";
import { useActions } from "../actions";
import type { Row } from "../contracts";

const props = defineProps<{
  /** Draft PR and its recorded revision. */
  row: Row;
}>();
const actions = useActions();
const id = useId();
const github = computed(() => props.row.scope?.provider === "github");
const unsupportedProvider = computed(
  () => !!props.row.scope?.provider && !github.value,
);
const text = computed(() => (github.value ? "Ready for review" : "Publish"));
const label = computed(
  () =>
    (github.value ? "Mark PR #" : "Publish PR #") +
    String(props.row.id) +
    (github.value ? " ready for review" : ""),
);
const reason = computed(() => {
  if (actions.busy) return "Wait for the current action to finish.";
  if (props.row.stale) return "Refresh this PR before marking it ready.";
  if (!props.row.head) return "A recorded PR revision is required.";
  if (!props.row.scope) return "The PR provider is unavailable.";
  if (unsupportedProvider.value) return "This PR provider is not supported.";
  return "";
});
const reasonId = computed(() => (reason.value ? id + "-reason" : undefined));
const disabled = computed(
  () =>
    actions.busy ||
    props.row.stale ||
    !props.row.head ||
    !props.row.scope ||
    unsupportedProvider.value ||
    props.row.status.toLowerCase() !== "draft",
);
const activate = (event: MouseEvent) => {
  if (event.currentTarget instanceof HTMLButtonElement)
    actions.ready(props.row, event.currentTarget);
};
</script>
<template>
  <span class="ready-control">
    <button
      :id="id"
      class="ready-control__button"
      :class="{
        'ready-control__button--ado': !github,
        'ready-control__button--github': github,
      }"
      type="button"
      :disabled="!!disabled"
      :aria-label="label"
      :aria-describedby="reasonId"
      @click="activate"
    >
      <svg
        v-if="!github"
        class="ready-control__icon"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        aria-hidden="true"
      >
        <path d="M4 4 21 12 4 20 7 12zM7 12h14" />
      </svg>
      {{ text }}
    </button>
    <span v-if="reason" :id="id + '-reason'" class="ready-control__reason">{{
      reason
    }}</span>
  </span>
</template>
<style scoped>
.ready-control {
  display: grid;
  gap: var(--space-1);
}
.ready-control__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  flex: none;
  min-block-size: 2.75rem;
  font-weight: 600;
}
.ready-control__button--ado {
  color: var(--ado-action-text);
  background: var(--ado-action-background);
  border-color: var(--ado-action-background);
  border-radius: 0.125rem;
}
.ready-control__button--ado:hover:not(:disabled) {
  background: var(--ado-action-hover);
}
.ready-control__button--github {
  color: var(--canvas-text);
  background: var(--surface);
  border-color: var(--line);
}
.ready-control__button--github:hover:not(:disabled) {
  background: var(--canvas-background);
}
.ready-control__icon {
  inline-size: 1rem;
  block-size: 1rem;
  flex: none;
}
.ready-control__reason {
  font-size: 0.75rem;
  max-inline-size: 12rem;
}
</style>
