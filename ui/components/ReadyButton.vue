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
const label = computed(
  () => "Mark PR #" + String(props.row.id) + " ready for review",
);
const reason = computed(() => {
  if (actions.busy) return "Wait for the current action to finish.";
  if (props.row.stale) return "Refresh this PR before marking it ready.";
  if (!props.row.head) return "A recorded PR revision is required.";
  return "";
});
const reasonId = computed(() => (reason.value ? id + "-reason" : undefined));
const disabled = computed(
  () =>
    actions.busy ||
    props.row.stale ||
    !props.row.head ||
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
      type="button"
      :disabled="!!disabled"
      :aria-label="label"
      :aria-describedby="reasonId"
      @click="activate"
    >
      Mark ready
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
  flex: none;
  min-block-size: 2.75rem;
}
.ready-control__reason {
  font-size: 0.75rem;
  max-inline-size: 12rem;
}
</style>
