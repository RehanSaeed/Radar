<template>
  <div
    v-if="github"
    class="completion-button completion-button--github"
    v-bind="unavailableAttributes"
  >
    <button
      :id="id"
      class="completion-button__control"
      type="button"
      :aria-label="label"
      :aria-describedby="id + '-note'"
      :disabled="!!reason"
      :title="githubNote"
      @click="activate"
    >
      Merge pull request
    </button>
    <span :id="id + '-note'" class="u-visually-hidden">
      {{ githubNote }}
    </span>
  </div>
  <div v-else-if="azureUrl" class="completion-button">
    <a
      :id="id"
      class="completion-button__control"
      :href="azureUrl"
      target="_blank"
      rel="noopener noreferrer"
      :aria-describedby="id + '-note'"
      :title="azureNote"
    >
      Complete in Azure DevOps
    </a>
    <span :id="id + '-note'" class="completion-button__note">
      {{ azureNote }}
    </span>
  </div>
</template>
<script setup lang="ts">
import { computed, useId } from "vue";
import { completionReason, safeUrl } from "../presentation";
import type { Row } from "../contracts";
import { useActions } from "../actions";
const props = defineProps<{
  /** Current PR and readiness observations displayed in the dashboard. */
  row: Row;
}>();
const actions = useActions();
const id = useId();
const github = computed(() => props.row.scope?.provider === "github");
const reviewNote =
  "Review the GitHub account, target and revision before merging this pull request. The GitHub MCP does not expose branch protection, so Radar cannot show which checks are required; GitHub still enforces them when merging.";
const azureNote =
  "The Azure DevOps MCP cannot guard completion with the reviewed commit or report branch-policy results, so complete this PR in Azure DevOps.";
const azureUrl = computed(() =>
  props.row.status.toLowerCase() === "active"
    ? safeUrl(props.row.url)
    : undefined,
);
const reason = computed(() => completionReason(props.row));
const githubNote = computed(() => reason.value || reviewNote);
const label = computed(() => `Merge pull request PR #${String(props.row.id)}`);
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
    void actions.complete(props.row, event.currentTarget);
};
</script>
<style scoped>
.completion-button {
  display: grid;
  justify-items: end;
  gap: var(--space-1);
  margin-inline-start: auto;
}
.completion-button__control {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-2);
  min-block-size: 2.25rem;
  padding: var(--space-1) var(--space-3);
  border: 1px solid var(--ado-action-background);
  border-radius: 0.25rem;
  background: var(--ado-action-background);
  color: var(--ado-action-text);
  font-weight: 600;
  text-decoration: none;
}
.completion-button__note {
  max-inline-size: 28rem;
  color: var(--gray);
  font-size: 0.8125rem;
  text-align: end;
}
.completion-button__control:hover:not(:disabled) {
  border-color: var(--ado-action-hover);
  background: var(--ado-action-hover);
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
