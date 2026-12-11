<template>
  <div
    class="pull-request-panel"
    :class="{ 'pull-request-panel--github': github }"
  >
    <div
      class="pull-request-panel__title"
      :class="{ 'pull-request-panel__title--with-publish': canPublish }"
    >
      <svg
        v-if="github"
        class="pull-request-panel__provider-icon"
        viewBox="0 0 16 16"
        role="img"
        aria-label="GitHub"
      >
        <title>GitHub</title>
        <circle cx="8" cy="8" r="7" fill="currentColor" />
        <path
          class="pull-request-panel__provider-cutout"
          d="M4.3 7 4 4.2l2.4 1.1a7 7 0 0 1 3.2 0L12 4.2 11.7 7c.5.6.7 1.2.7 2 0 2-1.6 3.2-4.4 3.2S3.6 11 3.6 9c0-.8.2-1.4.7-2Z"
        />
      </svg>
      <svg
        v-else-if="azureDevops"
        class="pull-request-panel__provider-icon"
        viewBox="0 0 16 16"
        role="img"
        aria-label="Azure DevOps"
      >
        <title>Azure DevOps</title>
        <path
          d="M2 5 6 3V1l7 3v8l-4 3-5-2v-2l5 1V5L3 7v4l-1-1Z"
          fill="currentColor"
        />
      </svg>
      <span
        class="pull-request-panel__badge"
        :class="'pull-request-panel__badge--' + presentation.tone"
        >{{ statusLabel }}</span><SafeLink
        class="pull-request-panel__link"
        :href="row.url"
        >#{{ row.id }} · {{ row.title }}</SafeLink
      >
      <CopyPrLinkButton :key="row.url" :url="row.url" />
      <PublishButton
        v-if="canPublish"
        class="pull-request-panel__publish"
        :row="row"
      />
      <CompletionButton v-if="!canPublish && github" :row="row" />
    </div>
    <CompletionButton v-if="!canPublish && !github" :row="row" />
    <div class="pull-request-panel__freshness">
      <FreshnessLabel
        source="Pull request"
        :records="observations"
        :now="now"
        :detail="readFreshness"
      />
    </div>
    <p v-if="row.refreshError" class="pull-request-panel__freshness">
      {{ row.refreshError }}
    </p>
    <div v-if="presentation.conflict" class="pull-request-panel__warning">
      <SignalIcon class="pull-request-panel__warning-icon" kind="diff" /><span
        class="pull-request-panel__warning-text"
        >Merge conflicts</span
      >
      <FixButton
        :row="row"
        :chat="chat"
        :state="state"
        :card-id="id"
        kind="conflicts"
      />
    </div>
    <ValueBar class="pull-request-panel__meter" :parts="parts" />
    <ul class="pull-request-panel__checks" aria-label="Pull request signals">
      <li
        v-for="[key, label] in columns"
        :key="row.url + key"
        class="pull-request-panel__check"
      >
        <SignalTile
          class="pull-request-panel__check-content"
          :row="row"
          :signal="key"
          :label="label"
          :chat="chat"
          :state="state"
          :card-id="id"
        />
      </li>
    </ul>
  </div>
</template>
<script setup lang="ts">
import { computed, useId } from "vue";
import {
  connectionInterrupted,
  prPresentation,
  visibleColumns,
} from "../../provider/model.mjs";
import type { Chat, Row, Snapshot } from "../contracts";
import { colors, distribution, prStatusLabel } from "../presentation";
const props = defineProps<{
  /** Selected PR whose metadata and recorded readiness evidence are displayed. */
  row: Row;
  /** Associated conversation used to resolve verified action ownership. */
  chat: Chat;
  /** Latest validated snapshot supplying signal order, scope and ownership. */
  state: Snapshot;
  /** Shared dashboard clock used to age the successful PR observation. */
  now: number;
}>();
const id = useId();
const observations = computed(() => [
  props.row,
  ...Object.values(props.row.checks).filter(
    (check) => check.observedAt || check.stale,
  ),
]);
const presentation = computed(() =>
  prPresentation(props.row.status, props.row.mergeStatus),
);
const github = computed(() => props.row.scope?.provider === "github");
const azureDevops = computed(
  () =>
    props.row.scope?.provider === "azure-devops" ||
    props.row.scope?.provider === "ado",
);
const statusLabel = computed(() => prStatusLabel(props.row));
const readFreshness = computed(() => {
  const row = props.row;
  const observed = Date.parse(row.observedAt || "");
  const attempted = Date.parse(row.lastAttemptedAt || "");
  const disconnected =
    connectionInterrupted(row.refreshError) ||
    row.refreshError?.includes("MCP is unavailable");
  const prefix = disconnected
    ? "Connection unavailable. "
    : row.stale
      ? "Last-known PR data. "
      : "";
  const observation = Number.isFinite(observed)
    ? "Last successful PR read: " + new Date(observed).toLocaleString() + "."
    : "Never successfully read.";
  return (
    prefix +
    observation +
    (row.stale && Number.isFinite(attempted)
      ? " Last PR attempt: " + new Date(attempted).toLocaleString() + "."
      : "")
  );
});
const parts = computed(() => {
  const counts = distribution(props.row);
  return colors.map((color) => ({ color, count: counts[color] }));
});
const columns = computed(() =>
  visibleColumns(props.row.checks, props.state.columns),
);
const canPublish = computed(
  () =>
    props.row.status.toLowerCase() === "draft" &&
    (!props.row.scope?.provider ||
      props.row.scope.provider === "github" ||
      props.row.scope.provider === "ado" ||
      props.row.scope.provider === "azure-devops"),
);
</script>
<style scoped>
.pull-request-panel {
  container-type: inline-size;
  --pull-request-badge-height: 1.375rem;
}
.pull-request-panel__title {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: var(--space-2);
  padding-inline: var(--card-inset, 1.375rem);
  padding-block: var(--space-4);
  font-size: var(--card-text-size, 0.875rem);
  line-height: var(--card-line-height, 1.5);
}
.pull-request-panel__link {
  flex: 1 1 10rem;
  min-inline-size: 0;
  overflow-wrap: anywhere;
  text-decoration: none;
  font-weight: 600;
  line-height: inherit;
}
.pull-request-panel__freshness {
  margin: 0;
  padding-inline: var(--card-inset, 1.375rem);
  padding-block-end: var(--space-3);
  color: var(--gray);
  font-size: var(--card-detail-size, 0.75rem);
  overflow-wrap: anywhere;
}
.pull-request-panel__title--with-publish {
  flex-wrap: wrap;
}
.pull-request-panel__title--with-publish .pull-request-panel__link {
  flex: 1 1 10rem;
}
.pull-request-panel__publish {
  margin-inline-start: auto;
}
.pull-request-panel__provider-icon {
  inline-size: var(--pull-request-badge-height);
  block-size: var(--pull-request-badge-height);
  flex: none;
  color: var(--canvas-text);
}
.pull-request-panel__provider-cutout {
  fill: var(--canvas-background);
}
@media (forced-colors: active) {
  .pull-request-panel__provider-cutout {
    fill: Canvas;
  }
}
.pull-request-panel--github .pull-request-panel__badge {
  font-family: var(--font-sans, system-ui, sans-serif);
}
.pull-request-panel__badge {
  display: inline-flex;
  flex: none;
  align-items: center;
  min-block-size: var(--pull-request-badge-height);
  padding: 0.125rem 0.625rem;
  white-space: nowrap;
  border-radius: 0.75rem;
  background: #656565;
  color: #fff;
  font:
    600 0.75rem/1.125rem "Segoe UI",
    sans-serif;
}
.pull-request-panel__badge--active {
  background: #0078d4;
}
.pull-request-panel__badge--completed {
  background: #107c10;
}
.pull-request-panel__badge--abandoned {
  background: #605e5c;
}
.pull-request-panel--github .pull-request-panel__badge--active {
  background: #1a7f37;
}
.pull-request-panel--github .pull-request-panel__badge--completed {
  background: #8250df;
}
.pull-request-panel--github .pull-request-panel__badge--abandoned {
  background: #cf222e;
}
.pull-request-panel__warning {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
  margin: 0 var(--card-inset, 1.375rem) var(--space-4);
  padding: var(--space-3) var(--space-4);
  border: 1px solid var(--red);
  border-radius: 0.25rem;
  background: color-mix(in srgb, var(--red) 9%, var(--canvas-background));
  color: var(--canvas-text);
  font-size: var(--card-text-size, 0.875rem);
  line-height: var(--card-line-height, 1.5);
  font-weight: 600;
}
.pull-request-panel__meter {
  display: flex;
  block-size: 0.625rem;
  background: var(--surface);
}
.pull-request-panel__checks {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1px;
  margin: 0;
  padding: 0;
  list-style: none;
  background: var(--line);
  border-block-start: 1px solid var(--line);
  border-block-end: 1px solid var(--line);
}
.pull-request-panel__check:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}
.pull-request-panel__check {
  min-inline-size: 0;
}
.pull-request-panel__check-content {
  block-size: 100%;
}
@container (max-width: 22rem) {
  .pull-request-panel__checks {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
