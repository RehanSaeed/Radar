<template>
  <SafeLink
    v-tooltip="workTooltip(item)"
    class="work-link"
    :href="item.url"
    :class="badgeClass"
    :tabindex="tabIndex"
  >
    <svg
      v-if="!full && !mosaic"
      class="work-link__type-frame"
      width="100%"
      height="100%"
      aria-hidden="true"
    >
      <rect
        class="work-link__type-outline"
        x=".5"
        y=".5"
        rx="5"
        :fill="color"
        fill-opacity=".09"
        :stroke="color"
        stroke-width="1"
      />
    </svg>
    <span class="work-link__identity">
      <svg
        v-if="isGithubIssue"
        class="work-link__work-icon"
        viewBox="0 0 16 16"
        fill="none"
        stroke="currentColor"
        stroke-width="1.5"
        aria-hidden="true"
      >
        <circle cx="8" cy="8" r="6.25" />
        <path v-if="isClosedIssue" d="m5 8 2 2 4-4" />
        <circle
          v-else
          cx="8"
          cy="8"
          r="1.25"
          fill="currentColor"
          stroke="none"
        />
      </svg>
      <img
        v-else-if="icon && !failed"
        class="work-link__work-icon"
        :src="icon"
        :alt="item.type"
        referrerpolicy="no-referrer"
        @error="failed = true"
      /><SignalIcon
        v-else-if="isBug"
        class="work-link__work-icon"
        kind="bug"
      /><span v-else-if="!isGithubIssue">{{ item.type || "Work item" }} </span>
      <span class="work-link__number">#{{ item.id }}</span
      ><span v-if="displayTitle" class="work-link__title">
        · {{ displayTitle }}</span
      >
    </span>
    <slot
      ><template v-if="!isGithubIssue"
        ><span class="work-link__separator"> · </span
        ><span class="work-link__estimate">{{ estimate }}</span></template
      ></slot
    >
    <ProgressMark v-if="!full && !mosaic && !isGithubIssue" :items="[item]" />
  </SafeLink>
</template>
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { workProgress, workTypePresentation } from "../../provider/model.mjs";
import type { WorkItem } from "../contracts";
import { formatWork, safeUrl, workTooltip, tint } from "../presentation";
import { vTooltip } from "../tooltip";
const props = defineProps<{
  /** Recorded work item, including estimate provenance and missing values. */
  item: WorkItem;
  /** Whether the link shows the full work-item title without a compact badge. */
  full?: boolean;
  /** Whether the link is a compact label within a work mosaic. */
  mosaic?: boolean;
  /** Whether a mosaic label needs the smaller presentation. */
  compact?: boolean;
}>();
const failed = ref(false);
const isGithubIssue = computed(() => props.item.scope?.provider === "github");
const isOpenIssue = computed(
  () => isGithubIssue.value && props.item.state?.toLowerCase() === "open",
);
const isClosedIssue = computed(
  () => isGithubIssue.value && props.item.state?.toLowerCase() === "closed",
);
const isBug = computed(() => props.item.type === "Bug");
const icon = computed(() =>
  safeUrl(
    props.item.iconUrl ||
      (isBug.value ? "" : workTypePresentation(props.item.type).iconUrl),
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
const badgeClass = computed(() => ({
  "work-link--badge": !props.full,
  "work-link--mosaic": props.mosaic,
  "work-link--compact": props.compact,
  "work-link--bug": isBug.value,
  "work-link--github": isGithubIssue.value,
  "work-link--github-open": isOpenIssue.value,
  "work-link--github-closed": isClosedIssue.value,
  "work-link--progress":
    !props.full &&
    !props.mosaic &&
    !isGithubIssue.value &&
    workProgress([props.item]) !== null,
}));
const color = computed(() =>
  tint(
    (
      props.item.typeColor || workTypePresentation(props.item.type).color
    )?.replace(/^#?/, "#"),
  ),
);
const tabIndex = computed(() => (props.item.url ? undefined : 0));
const displayTitle = computed(
  () => props.item.title || (props.full ? "Metadata unavailable" : ""),
);
</script>
<style scoped>
.work-link__work-icon {
  inline-size: 1rem;
  block-size: 1rem;
  display: inline-block;
  flex: none;
}
.work-link {
  position: relative;
}
.work-link--badge {
  display: inline-flex;
  align-items: center;
  max-inline-size: 100%;
  min-inline-size: 0;
  padding: var(--space-1) 0.375rem;
  border: 1px solid transparent;
  border-radius: 0.3125rem;
  text-decoration: none;
  font: 0.75rem var(--font-mono, Consolas, monospace);
  line-height: 1.4;
}
.work-link__identity {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 1 1 auto;
  gap: var(--space-1);
  min-inline-size: 0;
}
.work-link__number {
  flex: none;
}
.work-link--badge .work-link__title {
  min-inline-size: 0;
  max-inline-size: 20ch;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.work-link--badge.work-link--github .work-link__title {
  max-inline-size: 36ch;
}
.work-link--github {
  --work-link-issue-color: var(--gray);
}
.work-link--github-open {
  --work-link-issue-color: var(--true-color-green, #1a7f37);
}
.work-link--github-closed {
  --work-link-issue-color: var(--true-color-purple, #8250df);
}
.work-link--github .work-link__work-icon {
  color: var(--work-link-issue-color);
}
.work-link--github .work-link__type-outline {
  fill: var(--work-link-issue-color);
  stroke: var(--work-link-issue-color);
}
.work-link__separator {
  margin-inline: var(--space-1);
  flex: none;
}
.work-link__estimate {
  flex: none;
}
.work-link--progress {
  padding-block-end: 0.5625rem;
}
.work-link__type-frame {
  position: absolute;
  inset: 0;
  pointer-events: none;
  border-radius: inherit;
}
.work-link__type-outline {
  width: calc(100% - 1px);
  height: calc(100% - 1px);
}
.work-link--mosaic {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  box-sizing: border-box;
  inline-size: 100%;
  gap: 0.1875rem;
  padding: 0.4375rem 0.5625rem;
  border-radius: 0.4375rem;
  background: var(--canvas-background);
  color: var(--canvas-text);
  text-align: center;
  font: 0.75rem/1.3 var(--font-sans, system-ui);
  white-space: nowrap;
  box-shadow: 0 0.125rem 0.375rem #0001;
}
.work-link--compact {
  font-size: 0.625rem;
  padding: var(--space-1);
}
.work-link--badge.work-link--bug {
  color: var(--red);
}
.work-link--mosaic.work-link--bug {
  border-color: var(--red);
  color: var(--canvas-text);
}
.work-link--mosaic.work-link--bug .work-link__work-icon {
  color: var(--red);
}
@media (prefers-color-scheme: dark) {
  .work-link--github-open {
    --work-link-issue-color: var(--true-color-green, #3fb950);
  }
  .work-link--github-closed {
    --work-link-issue-color: var(--true-color-purple, #a371f7);
  }
}
@media (forced-colors: active) {
  .work-link--badge:not(.work-link--mosaic) {
    border-color: LinkText;
  }
}
</style>
