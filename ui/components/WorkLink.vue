<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { workTypePresentation } from "../../.github/extensions/scheduling-work/model.mjs";
import type { WorkItem } from "../contracts";
import { formatWork, safeUrl, workTooltip } from "../presentation";
import { vTooltip } from "../tooltip";
import SafeLink from "./SafeLink.vue";
import ProgressMark from "./ProgressMark.vue";
const props = defineProps<{
  item: WorkItem;
  full?: boolean;
  mosaic?: boolean;
}>();
const failed = ref(false);
const icon = computed(() =>
  safeUrl(
    props.item.iconUrl || workTypePresentation(props.item.type).iconUrl,
    true,
  ),
);
watch(icon, () => {
  failed.value = false;
});
const estimate = computed(() =>
  typeof props.item.remainingWork === "number" &&
  Number.isFinite(props.item.remainingWork)
    ? formatWork(props.item.remainingWork)
    : props.item.remainingWorkState === "invalid estimate"
      ? "invalid estimate"
      : props.item.remainingWorkState
        ? "not estimated"
        : "estimate unavailable",
);
const color = computed(() => {
  const value =
    props.item.typeColor?.replace(/^#/, "") ||
    workTypePresentation(props.item.type).color?.slice(1);
  return /^[0-9a-f]{6}$/i.test(value || "") ? "#" + value : undefined;
});
</script>
<template>
  <SafeLink
    v-tooltip="workTooltip(item)"
    :href="item.url"
    :class="mosaic ? 'work-badge mosaic-tag' : full ? '' : 'work-badge'"
    :tabindex="!item.url ? 0 : undefined"
    :style="
      !full && !mosaic && color
        ? {
            borderColor: color,
            backgroundColor: `color-mix(in srgb,${color} 9%,var(--background-color-default,#fff))`,
          }
        : undefined
    "
  >
    <slot>
      <img
        v-if="icon && !failed"
        class="work-icon"
        :src="icon"
        :alt="item.type"
        referrerpolicy="no-referrer"
        @error="failed = true"
      /><span v-else>{{ item.type || "Work item" }} </span> #{{ item.id
      }}{{ full ? " · " + (item.title || "Metadata unavailable") : "" }} ·
      {{ estimate }}
      <ProgressMark v-if="!full" :items="[item]" />
    </slot>
  </SafeLink>
</template>
