<script setup lang="ts">
import { computed } from "vue";
import type { Tooltip } from "../contracts";
import { vTooltip } from "../tooltip";
import SignalIcon from "./SignalIcon.vue";
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  /** Stable unique DOM identity for this control. */
  id: string;
  /** Human-readable accessible label for the control or observation. */
  label: string;
  /** Supported control, icon or issue kind selecting its behavior. */
  kind: string;
  /** Explanation shown when the action is unavailable. */
  reason?: string;
  /** Structured evidence shown on hover or keyboard focus. */
  tip: Tooltip;
  /** Public layout class applied to the outer focusable action anchor. */
  class?: string;
  /** Whether the action participates in the surrounding row instead of a corner. */
  inline?: boolean;
}>();
const emit = defineEmits<{
  /** Emitted with the native invoking button after deliberate activation. */
  activate: [button: HTMLButtonElement];
}>();
const tabIndex = computed(() => (props.reason ? 0 : undefined));
const reasonLabel = computed(() =>
  props.reason ? props.label + ": " + props.reason : undefined,
);
const activate = (event: MouseEvent) => {
  if (event.currentTarget instanceof HTMLButtonElement)
    emit("activate", event.currentTarget);
};
</script>
<template>
  <span
    v-tooltip="tip"
    class="action-button"
    :class="[props.class, { 'action-button--inline': inline }]"
    :tabindex="tabIndex"
    :aria-label="reasonLabel"
  >
    <button
      :id="id"
      class="action-button__control"
      type="button"
      :aria-label="label"
      :disabled="!!reason"
      :title="reason || label"
      @click="activate"
    >
      <SignalIcon :kind="kind" />
    </button>
  </span>
</template>
<style scoped>
.action-button {
  position: absolute;
  inset-block-start: 0.625rem;
  inset-inline-end: 0.625rem;
  inline-size: 1.75rem;
  block-size: 1.75rem;
}
.action-button__control {
  display: grid;
  place-items: center;
  inline-size: 1.75rem;
  block-size: 1.75rem;
  padding: var(--space-1);
  border-color: transparent;
  border-radius: 0.3125rem;
  background: transparent;
  --signal-icon-size: 1.0625rem;
}
.action-button__control:hover:not(:disabled) {
  border-color: var(--line);
  background: var(--canvas-background);
}
.action-button--inline {
  position: static;
  margin-inline-start: auto;
  flex: none;
}
</style>
