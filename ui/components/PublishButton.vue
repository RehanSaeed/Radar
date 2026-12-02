<template>
  <span class="publish-control" :class="{ 'publish-control--github': github }">
    <button
      :id="id"
      class="publish-control__button"
      type="button"
      :disabled="!!disabled"
      :aria-label="label"
      :aria-describedby="reasonId"
      @click="activate"
    >
      <svg
        class="publish-control__icon"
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
    <span v-if="reason" :id="id + '-reason'" class="publish-control__reason">{{
      reason
    }}</span>
  </span>
</template>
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
const text = computed(() => (github.value ? "Ready for review" : "Publish"));
const unsupportedProvider = computed(
  () =>
    !!props.row.scope?.provider &&
    props.row.scope.provider !== "ado" &&
    props.row.scope.provider !== "azure-devops" &&
    !github.value,
);
const label = computed(() => `${text.value} PR #${String(props.row.id)}`);
const reason = computed(() => {
  if (actions.busy) return "Wait for the current action to finish.";
  if (props.row.stale) return "Refresh this PR before publishing.";
  if (!props.row.head) return "A recorded PR revision is required.";
  if (!props.row.scope) return "The PR provider is unavailable.";
  if (github.value && !props.row.scope.account)
    return "Select a GitHub account and refresh the dashboard.";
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
    (github.value && !props.row.scope.account) ||
    unsupportedProvider.value ||
    props.row.status.toLowerCase() !== "draft",
);
const activate = (event: MouseEvent) => {
  if (event.currentTarget instanceof HTMLButtonElement)
    actions.publish(props.row, event.currentTarget);
};
</script>
<style scoped>
.publish-control {
  display: grid;
  gap: var(--space-1);
}
.publish-control__button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  flex: none;
  min-block-size: 2.25rem;
  padding: var(--space-1) var(--space-3);
  font-weight: 600;
  color: var(--ado-action-text);
  background: var(--ado-action-background);
  border-color: var(--ado-action-background);
  border-radius: 0.125rem;
}
.publish-control__button:hover:not(:disabled) {
  background: var(--ado-action-hover);
}
.publish-control--github .publish-control__button {
  color: var(--github-action-text);
  background: var(--github-action-background);
  border-color: var(--github-action-background);
  border-radius: 0.375rem;
}
.publish-control--github .publish-control__button:hover:not(:disabled) {
  background: var(--github-action-hover);
}
.publish-control__icon {
  inline-size: 1rem;
  block-size: 1rem;
  flex: none;
}
.publish-control__reason {
  font-size: 0.75rem;
  max-inline-size: 12rem;
}
</style>
