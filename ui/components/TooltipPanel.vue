<template>
  <div
    v-if="tooltip"
    id="workTooltip"
    class="evidence-tooltip"
    :role="role"
    popover="manual"
    aria-labelledby="tooltipTitle"
  >
    <svg
      class="evidence-tooltip__accent"
      width="100%"
      height="3"
      aria-hidden="true"
    >
      <rect width="100%" height="3" :fill="accent" />
    </svg>
    <div class="u-eyebrow">{{ tooltip.content.source }}</div>
    <h3 id="tooltipTitle" class="evidence-tooltip__heading">
      {{ tooltip.content.title }}
    </h3>
    <dl class="evidence-tooltip__fields">
      <template
        v-for="[label, value, color] in tooltip.content.fields"
        :key="label"
      >
        <dt class="evidence-tooltip__field-label">{{ label }}</dt>
        <dd class="evidence-tooltip__field-value">
          <span
            v-if="color"
            class="evidence-tooltip__chip evidence-tooltip__text"
            :class="statusClass(color)"
            ><svg
              class="radar-status__dot"
              viewBox="0 0 10 10"
              aria-hidden="true"
            >
              <circle cx="5" cy="5" r="5" :fill="tint(color)" /></svg
            >{{ value }}</span
          ><span v-else class="evidence-tooltip__text">{{ value }}</span>
        </dd>
      </template>
    </dl>
    <div v-for="group in entryGroups" :key="group.label">
      <h4 v-if="group.label" class="evidence-tooltip__group-heading">
        {{ group.label }}
      </h4>
      <ul class="evidence-tooltip__people">
        <li
          v-for="(entry, index) in group.entries"
          :key="index"
          class="evidence-tooltip__item"
        >
          <PersonAvatar v-if="entry.person" :person="entry.person" />
          <span class="evidence-tooltip__text">
            <span
              class="evidence-tooltip__text"
              :class="['evidence-tooltip__chip', statusClass(entry.color)]"
              ><svg
                v-if="entry.color"
                class="radar-status__dot"
                viewBox="0 0 10 10"
                aria-hidden="true"
              >
                <circle cx="5" cy="5" r="5" :fill="tint(entry.color)" /></svg
              >{{ entry.label }}</span
            >
            <SafeLink v-if="entry.url" :href="entry.url">
              Open source ↗</SafeLink
            >
            <small v-if="entry.detail" class="evidence-tooltip__note">{{
              entry.detail
            }}</small>
          </span>
        </li>
      </ul>
    </div>
    <p v-if="tooltip.content.note">{{ tooltip.content.note }}</p>
    <SafeLink
      v-if="tooltip.content.url"
      :href="tooltip.content.url"
      class="evidence-tooltip__source"
      >Open evidence source ↗</SafeLink
    >
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted } from "vue";
import { hideTooltip, tooltip } from "../tooltip";
import { tint, statusClass } from "../presentation";
const accent = computed(() =>
  tint(
    tooltip.value?.content.accent ||
      tooltip.value?.content.fields.find((field) => field[2])?.[2],
  ),
);
const role = computed(() => tooltip.value?.content.role || "dialog");
const entryGroups = computed(() => {
  const content = tooltip.value?.content;
  const entries = content?.entries || [];
  if (!entries.length) return [];
  if (!content?.groupReviewers) return [{ label: "", entries }];
  return [
    {
      label: "Required",
      entries: entries.filter((entry) => entry.person?.required),
    },
    {
      label: "Optional",
      entries: entries.filter((entry) => !entry.person?.required),
    },
  ].filter((group) => group.entries.length);
});
const escape = (event: KeyboardEvent) => {
  if (event.key !== "Escape" || !tooltip.value) return;
  const anchor = tooltip.value.anchor;
  if (anchor instanceof HTMLElement || anchor instanceof SVGElement)
    anchor.focus({ preventScroll: true });
  hideTooltip();
};
onMounted(() => {
  window.addEventListener("keydown", escape);
});
onUnmounted(() => {
  window.removeEventListener("keydown", escape);
});
</script>
<style scoped>
.evidence-tooltip {
  position: fixed;
  z-index: 100;
  inline-size: max-content;
  min-inline-size: min(22.5rem, calc(100% - 1.5rem));
  max-inline-size: min(32rem, calc(100% - 1.5rem));
  max-block-size: calc(100vh - 1.5rem);
  overflow: auto;
  padding: 1.125rem;
  border: 1px solid var(--line);
  border-block-start: 0.1875rem solid var(--tooltip-accent, var(--line));
  border-radius: 0.625rem;
  background: var(--canvas-background);
  color: var(--canvas-text);
  box-shadow: 0 0.625rem 2.1875rem #0003;
  font-size: 0.75rem;
}
.evidence-tooltip__chip {
  display: inline-flex;
  align-items: center;
  max-inline-size: 100%;
  gap: 0.3125rem;
  padding: 0.1875rem 0.4375rem;
  border-radius: 0.3125rem;
  background: color-mix(in srgb, var(--tooltip-color) 12%, transparent);
  color: var(--canvas-text);
}
.evidence-tooltip__chip .radar-status__dot {
  margin: 0;
  background: var(--tooltip-color);
  inline-size: 0.4375rem;
  block-size: 0.4375rem;
  flex-basis: 0.4375rem;
}
.evidence-tooltip[hidden] {
  display: none;
}
.evidence-tooltip .evidence-tooltip__heading {
  font-size: 0.9375rem;
  line-height: 1.45;
  margin: 0.4375rem 0 0.875rem;
  overflow-wrap: anywhere;
}
.evidence-tooltip .evidence-tooltip__fields {
  display: grid;
  grid-template-columns: 5rem minmax(0, 1fr);
  gap: var(--space-2) var(--space-3);
  margin: 0;
}
.evidence-tooltip .evidence-tooltip__field-label {
  color: var(--gray);
}
.evidence-tooltip .evidence-tooltip__field-value {
  margin: 0;
  min-inline-size: 0;
  overflow-wrap: anywhere;
  display: flex;
  align-items: center;
  gap: 0.4375rem;
}
.evidence-tooltip__people {
  list-style: none;
  padding: 0;
  margin: var(--space-3) 0;
  display: grid;
  gap: 0.625rem;
}
.evidence-tooltip .evidence-tooltip__group-heading {
  font-size: inherit;
  margin: var(--space-3) 0 0;
}
.evidence-tooltip__people .evidence-tooltip__item {
  display: flex;
  align-items: center;
  gap: 0.5625rem;
}
.evidence-tooltip__people .evidence-tooltip__item > .evidence-tooltip__text {
  min-inline-size: 0;
  overflow-wrap: anywhere;
}
.evidence-tooltip__people
  .evidence-tooltip__item
  > .evidence-tooltip__text:last-child {
  display: grid;
  gap: 2px;
}
.evidence-tooltip__people .evidence-tooltip__note {
  color: var(--gray);
}
.evidence-tooltip__source {
  display: inline-block;
  margin-block-start: var(--space-3);
}
.evidence-tooltip__people .evidence-tooltip__note {
  display: block;
}
.evidence-tooltip {
  inset: auto;
  inset-block-start: 5rem;
  inset-inline-end: 0.75rem;
  margin: 0;
  border-block-start: 0;
}
.evidence-tooltip__accent {
  position: absolute;
  inset-block-start: 0;
  inset-inline-start: 0;
}
.evidence-tooltip__chip {
  background: color-mix(in srgb, var(--status, var(--gray)) 12%, transparent);
}
.evidence-tooltip__chip .radar-status__dot {
  background: none;
}
@supports (position-area: bottom) {
  .evidence-tooltip {
    inset: auto;
    position-area: bottom span-all;
    position-try-fallbacks: flip-block, flip-inline;
    margin-block-start: 0.625rem;
  }
}
</style>
