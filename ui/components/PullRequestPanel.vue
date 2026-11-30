<script setup lang="ts">
import { computed, useId } from "vue";
import {
  prPresentation,
  visibleColumns,
} from "../../.github/extensions/scheduling-work/model.mjs";
import type { Chat, Row, Snapshot } from "../contracts";
import { colors, distribution } from "../presentation";
import SafeLink from "./SafeLink.vue";
import SignalIcon from "./SignalIcon.vue";
import FixButton from "./FixButton.vue";
import SignalTile from "./SignalTile.vue";
import ValueBar from "./ValueBar.vue";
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
</script>
<template>
  <div class="pull-request-panel">
    <div class="pull-request-panel__title">
      <span
        class="pull-request-panel__badge"
        :class="'pull-request-panel__badge--' + presentation.tone"
        >{{ presentation.label }}</span><SafeLink
        class="pull-request-panel__link"
        :href="row.url"
        >#{{ row.id }} · {{ row.title }}</SafeLink
      >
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
.pull-request-panel__title {
  padding: 0 1.375rem;
  margin-block-end: 0.875rem;
}
.pull-request-panel__link {
  text-decoration: none;
  font-weight: 600;
  line-height: 1.45;
}
.pull-request-panel__link:hover {
  text-decoration: underline;
}
.pull-request-panel__badge {
  display: inline-flex;
  align-items: center;
  min-block-size: 1.375rem;
  padding: 2px 0.625rem;
  margin-inline-end: var(--space-2);
  vertical-align: middle;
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
  gap: 0.5625rem;
  margin: 0 1.375rem 0.875rem;
  padding: var(--space-3);
  border: 1px solid #d13438;
  border-radius: 0.25rem;
  background: color-mix(in srgb, #fde7e9 85%, var(--canvas-background));
  color: #a4262c;
  font-weight: 600;
}
.pull-request-panel__meter {
  display: flex;
  block-size: 0.625rem;
  background: var(--surface);
}
.pull-request-panel__checks {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 1px;
  background: var(--line);
  border-block-start: 1px solid var(--line);
  border-block-end: 1px solid var(--line);
}
.pull-request-panel__check:last-child:nth-child(odd) {
  grid-column: 1 / -1;
}
@media (max-width: 600px) {
  .pull-request-panel__title {
    padding: 0 1.125rem;
  }
}
</style>
