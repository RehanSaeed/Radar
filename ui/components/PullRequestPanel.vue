<template>
  <div class="pull-request-panel">
    <div
      class="pull-request-panel__title"
      :class="{ 'pull-request-panel__title--with-publish': canPublish }"
    >
      <span
        class="pull-request-panel__badge"
        :class="'pull-request-panel__badge--' + presentation.tone"
        >{{ presentation.label }}</span><SafeLink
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
      <CompletionButton v-if="!canPublish" :row="row" :columns="columns" />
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
      props.row.scope.provider === "ado" ||
      props.row.scope.provider === "azure-devops"),
);
</script>
<style scoped>
.pull-request-panel {
  container-type: inline-size;
}
.pull-request-panel__title {
  display: flex;
  flex-wrap: wrap;
  align-items: start;
  gap: var(--space-2);
  padding-inline: var(--card-inset, 1.375rem);
  margin-block-end: var(--space-4);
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
.pull-request-panel__title--with-publish {
  flex-wrap: wrap;
  align-items: center;
}
.pull-request-panel__title--with-publish .pull-request-panel__link {
  flex: 1 1 10rem;
}
.pull-request-panel__publish {
  margin-inline-start: auto;
}
.pull-request-panel__link:hover {
  text-decoration: underline;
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
