<template>
  <div
    v-if="ready"
    class="completion-button"
    :class="{ 'completion-button--github': github }"
    v-bind="unavailableAttributes"
  >
    <button
      :id="id"
      class="completion-button__control"
      type="button"
      :aria-label="label"
      :aria-describedby="id + '-note'"
      :disabled="!!reason"
      :title="reason || reviewTitle"
      @click="activate"
    >
      {{ text }}
    </button>
    <span :id="id + '-note'" class="u-visually-hidden">
      {{ reason || reviewNote }}
    </span>
  </div>
</template>
<script setup lang="ts">
import { computed, onUnmounted, ref, useId, watch } from "vue";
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
const github = computed(() => props.row.scope?.provider === "github");
const text = computed(() => (github.value ? "Merge pull request" : "Complete"));
const reviewNote = computed(() =>
  github.value
    ? "Review the GitHub account, target and revision before merging this pull request."
    : "Review the account, target and revision before completing this PR.",
);
const reviewTitle = computed(() =>
  github.value ? reviewNote.value : "Review completion details.",
);
const freshnessLimit = 600_000;
const now = ref(Date.now());
let expiry: ReturnType<typeof setTimeout> | undefined;
watch(
  () => props.row.evidence?.requiredPoliciesObservedAt,
  (value) => {
    clearTimeout(expiry);
    now.value = Date.now();
    const observed = Date.parse(value || "");
    const remaining = observed + freshnessLimit - now.value;
    if (Number.isFinite(remaining) && remaining > 0)
      expiry = setTimeout(() => {
        now.value = Date.now();
      }, remaining);
  },
  { immediate: true },
);
onUnmounted(() => {
  clearTimeout(expiry);
});
const reason = computed(() => completionReason(props.row, props.columns));
const ready = computed(() =>
  github.value
    ? props.row.status.toLowerCase() === "active"
    : !props.row.stale &&
      props.row.evidence?.requiredPoliciesPassed === true &&
      !!props.row.head &&
      props.row.evidence.requiredPoliciesHead === props.row.head &&
      Date.parse(props.row.evidence.requiredPoliciesObservedAt || "") <=
        now.value &&
      now.value -
        Date.parse(props.row.evidence.requiredPoliciesObservedAt || "") <
        freshnessLimit &&
      (["build", "reviewers", "comments"] as const).every((key) => {
        if (!Object.hasOwn(props.row.checks, key)) return false;
        const check = props.row.checks[key];
        return (
          !check.stale &&
          check.color === "green" &&
          check.text !== "Unknown" &&
          check.text !== "Required approval count unavailable"
        );
      }),
);
const label = computed(() => `${text.value} PR #${String(props.row.id)}`);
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
  min-block-size: 2.25rem;
  padding: var(--space-1) var(--space-3);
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
.completion-button--github .completion-button__control {
  color: var(--github-action-text);
  background: var(--github-action-background);
  border-color: var(--github-action-background);
  border-radius: 0.375rem;
}
.completion-button--github .completion-button__control:hover:not(:disabled) {
  background: var(--github-action-hover);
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
