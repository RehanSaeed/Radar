<template>
  <div
    class="pull-request-tabs"
    role="tablist"
    :aria-label="'Pull requests for ' + chatName"
  >
    <button
      v-for="(tab, index) in tabs"
      :id="tab.id"
      :key="tab.row.url"
      class="pull-request-tabs__tab"
      :class="statusClass(tab.tone)"
      type="button"
      role="tab"
      :aria-selected="tab.selected"
      :aria-controls="cardId + '-pr-panel'"
      :tabindex="tab.tabIndex"
      :aria-label="'#' + tab.row.id + ' · ' + tab.row.title"
      @click="select(index)"
      @keydown="navigate($event, index)"
    >
      <i class="radar-status__dot" aria-hidden="true"></i
      ><span class="pull-request-tabs__label"
        >#{{ tab.row.id }} · {{ tab.row.title }}</span
      >
    </button>
  </div>
</template>
<script setup lang="ts">
import { computed, nextTick } from "vue";
import type { Row } from "../contracts";
import { distribution, prTabId, statusClass } from "../presentation";
import { hideTooltip } from "../tooltip";
const props = defineProps<{
  /** Verified PRs offered by this conversation card, in display order. */
  rows: Row[];
  /** Selected PR URL; the card owns selection across incremental refreshes. */
  selected: string;
  /** Stable card identity used for tab and panel associations. */
  cardId: string;
  /** Conversation name used to label the tab list. */
  chatName: string;
}>();
const emit = defineEmits<{
  /** Selects a verified PR while preserving parent-owned card state. */
  select: [url: string];
}>();
const tabs = computed(() =>
  props.rows.map((row) => {
    const counts = distribution(row);
    return {
      row,
      id: prTabId(props.cardId, row.url),
      tone: counts.red
        ? "red"
        : counts.amber
          ? "amber"
          : counts.gray
            ? "gray"
            : "green",
      selected: row.url === props.selected,
      tabIndex: row.url === props.selected ? 0 : -1,
    };
  }),
);
const select = async (index: number) => {
  const tab = tabs.value.at(index);
  if (!tab)
    throw Error("The selected pull-request tab is no longer available.");
  emit("select", tab.row.url);
  hideTooltip();
  await nextTick();
  document.getElementById(tab.id)?.focus({ preventScroll: true });
};
const navigate = (event: KeyboardEvent, index: number) => {
  const length = tabs.value.length;
  const target =
    event.key === "ArrowRight"
      ? (index + 1) % length
      : event.key === "ArrowLeft"
        ? (index + length - 1) % length
        : event.key === "Home"
          ? 0
          : event.key === "End"
            ? length - 1
            : null;
  if (target === null) return;
  event.preventDefault();
  void select(target);
};
</script>
<style scoped>
.pull-request-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin-inline: var(--card-inset, 1.375rem);
  border-block-end: 1px solid var(--line);
  padding-block: var(--space-4) 1px;
}
.pull-request-tabs__tab {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex: 1 1 10rem;
  min-inline-size: 0;
  max-inline-size: 100%;
  border: 0;
  border-block-end: 2px solid transparent;
  border-radius: 0.25rem 0.25rem 0 0;
  padding: var(--space-2) 0.625rem;
  background: transparent;
  color: var(--gray);
  font-size: var(--card-label-size, 0.8125rem);
  line-height: var(--card-line-height, 1.5);
  min-block-size: 2rem;
}
.pull-request-tabs__tab:hover {
  background: var(--surface);
}
.pull-request-tabs__tab[aria-selected="true"] {
  border-block-end-color: var(--true-color-blue, #0969da);
  color: var(--canvas-text);
  font-weight: 600;
}
.pull-request-tabs__tab .radar-status__dot {
  inline-size: 0.4375rem;
  block-size: 0.4375rem;
  flex-basis: 0.4375rem;
  margin: 0;
}
.pull-request-tabs__label {
  max-inline-size: 13.75rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
