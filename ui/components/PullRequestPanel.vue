<script setup lang="ts">
import { computed, useId } from "vue";
import { prPresentation, visibleColumns } from "../../provider/model.mjs";
import type { Chat, Row, Snapshot } from "../contracts";
import { colors, distribution } from "../presentation";
const props = defineProps<{
  /** Selected PR whose metadata and recorded readiness evidence are displayed. */
  row: Row;
  /** Associated conversation used to resolve verified action ownership. */
  chat: Chat;
  /** Latest validated snapshot supplying signal order, scope and ownership. */
  state: Snapshot;
}>();
const id = useId();
const presentation = computed(() =>
  prPresentation(props.row.status, props.row.mergeStatus),
);
const github = computed(() => props.row.scope?.provider === "github");
const statusLabel = computed(() => {
  if (!github.value) return presentation.value.label;
  switch (presentation.value.tone) {
    case "active":
      return "Open";
    case "completed":
      return "Merged";
    case "abandoned":
      return "Closed";
    default:
      return presentation.value.label;
  }
});
const parts = computed(() => {
  const counts = distribution(props.row);
  return colors.map((color) => ({ color, count: counts[color] }));
});
const columns = computed(() =>
  visibleColumns(props.row.checks, props.state.columns),
);
</script>
<template>
  <div
    class="pull-request-panel"
    :class="{ 'pull-request-panel--github': github }"
  >
    <div class="pull-request-panel__title">
      <span
        class="pull-request-panel__badge"
        :class="'pull-request-panel__badge--' + presentation.tone"
        >{{ statusLabel }}</span><SafeLink
        class="pull-request-panel__link"
        :href="row.url"
        >#{{ row.id }} · {{ row.title }}</SafeLink
      >
      <CopyPrLinkButton :key="row.url" :url="row.url" />
    </div>
    <div v-if="presentation.conflict" class="pull-request-panel__warning">
      <SignalIcon kind="diff" /><span>Merge conflicts</span>
      <FixButton
        :row="row"
        :chat="chat"
        :state="state"
        :card-id="id"
        kind="conflicts"
      />
    </div>
    <ValueBar class="pull-request-panel__meter" :parts="parts" />
    <div class="pull-request-panel__checks">
      <SignalTile
        v-for="[key, label] in columns"
        :key="row.url + key"
        class="pull-request-panel__check"
        :row="row"
        :signal="key"
        :label="label"
        :chat="chat"
        :state="state"
        :card-id="id"
      />
    </div>
  </div>
</template>
<style scoped>
.pull-request-panel {
  container-type: inline-size;
}
.pull-request-panel--github {
  --green: #1a7f37;
  --amber: #9a6700;
  --red: #cf222e;
  --gray: #59636e;
}
@media (prefers-color-scheme: dark) {
  .pull-request-panel--github {
    --green: #3fb950;
    --amber: #e3b341;
    --red: #ff7b72;
    --gray: #9198a1;
  }
}
.pull-request-panel__title {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: var(--space-2);
  padding-inline: var(--card-inset, 1.375rem);
  margin-block-end: var(--space-4);
  font-size: var(--card-text-size, 0.875rem);
  line-height: var(--card-line-height, 1.5);
}
.pull-request-panel__link {
  min-inline-size: 0;
  overflow-wrap: anywhere;
  text-decoration: none;
  font-weight: 600;
  line-height: inherit;
}
.pull-request-panel__link:hover {
  text-decoration: underline;
}
.pull-request-panel--github .pull-request-panel__link {
  color: var(--refresh-accent);
}
.pull-request-panel--github .pull-request-panel__badge {
  font-family: var(--font-sans, system-ui, sans-serif);
}
.pull-request-panel__badge {
  display: inline-flex;
  flex: none;
  align-items: center;
  min-block-size: 1.375rem;
  padding: 2px 0.625rem;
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
  color: var(--red);
  font-size: var(--card-text-size, 0.875rem);
  line-height: var(--card-line-height, 1.5);
  font-weight: 600;
}
.pull-request-panel__meter {
  display: flex;
  block-size: 0.625rem;
  background: var(--surface);
}
.pull-request-panel--github .pull-request-panel__meter {
  inline-size: calc(100% - 2 * var(--card-inset, 1.375rem));
  block-size: 0.5rem;
  margin: 0 var(--card-inset, 1.375rem) var(--space-4);
  overflow: hidden;
  border-radius: 0.375rem;
}
.pull-request-panel__checks {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1px;
  background: var(--line);
  border-block-start: 1px solid var(--line);
  border-block-end: 1px solid var(--line);
}
.pull-request-panel--github .pull-request-panel__checks {
  gap: var(--space-2);
  margin: 0 var(--card-inset, 1.375rem) var(--space-4);
  border: 0;
  background: transparent;
}
.pull-request-panel__check:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}
@container (max-width: 22rem) {
  .pull-request-panel__checks {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
