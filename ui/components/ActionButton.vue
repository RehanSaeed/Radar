<script setup lang="ts">
import type { Tooltip } from "../contracts";
import { vTooltip } from "../tooltip";
import SignalIcon from "./SignalIcon.vue";
defineOptions({ inheritAttrs: false });
const props = defineProps<{
  id: string;
  label: string;
  kind: string;
  reason?: string;
  tip: Tooltip;
  class?: string;
}>();
const emit = defineEmits<{ activate: [button: HTMLButtonElement] }>();
function activate(event: MouseEvent) {
  if (event.currentTarget instanceof HTMLButtonElement)
    emit("activate", event.currentTarget);
}
</script>
<template>
  <span
    v-tooltip="tip"
    class="action-anchor"
    :class="props.class"
    :tabindex="reason ? 0 : undefined"
    :aria-label="reason ? label + ': ' + reason : undefined"
  >
    <button
      :id="id"
      class="check-toggle"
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
