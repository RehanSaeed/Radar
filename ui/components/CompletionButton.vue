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
  <div
    v-else-if="azureActive"
    class="completion-button"
    tabindex="0"
    role="group"
    :aria-label="azureLabel"
    :aria-describedby="id + '-note'"
  >
    <button
      :id="id"
      class="completion-button__control"
      type="button"
      :aria-label="azureLabel"
      :aria-describedby="id + '-note'"
      :title="azureNote"
      disabled
    >
      Complete
    </button>
    <span :id="id + '-note'" class="completion-button__note">
      {{ azureNote }}
      <a
        v-if="azureUrl"
        :href="azureUrl"
        target="_blank"
        rel="noopener noreferrer"
      >
        Open in Azure DevOps
      </a>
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
  "Completion is unavailable because the Azure DevOps MCP cannot guard the reviewed commit or report branch-policy results.";
const azureActive = computed(() => props.row.status.toLowerCase() === "active");
const azureUrl = computed(() => safeUrl(props.row.url));
const azureLabel = computed(() => `Complete PR #${String(props.row.id)}`);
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
