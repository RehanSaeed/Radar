<script setup lang="ts">
import {
  delayHideTooltip,
  hideTooltip,
  holdTooltip,
  tooltip,
} from "../tooltip";
import { tint } from "../presentation";
import SafeLink from "./SafeLink.vue";
import Avatar from "./Avatar.vue";
function escape(event: KeyboardEvent) {
  if (event.key !== "Escape") return;
  const anchor = tooltip.value?.anchor;
  hideTooltip();
  if (anchor instanceof HTMLElement || anchor instanceof SVGElement)
    anchor.focus({ preventScroll: true });
}
</script>
<template>
  <div
    v-if="tooltip"
    id="workTooltip"
    class="work-tooltip"
    role="tooltip"
    :style="{
      '--tooltip-accent': tint(
        tooltip.content.accent ||
          tooltip.content.fields.find((field) => field[2])?.[2],
      ),
    }"
    @mouseenter="holdTooltip"
    @mouseleave="delayHideTooltip"
    @focusin="holdTooltip"
    @focusout="delayHideTooltip"
    @keydown="escape"
  >
    <div class="eyebrow">{{ tooltip.content.source }}</div>
    <h3>{{ tooltip.content.title }}</h3>
    <dl>
      <template
        v-for="[label, value, color] in tooltip.content.fields"
        :key="label"
      >
        <dt>{{ label }}</dt>
        <dd>
          <span
            v-if="color"
            class="tooltip-chip"
            :style="{ '--tooltip-color': tint(color) }"
            ><i class="dot" aria-hidden="true"></i>{{ value }}</span
          ><span v-else>{{ value }}</span>
        </dd>
      </template>
    </dl>
    <ul v-if="tooltip.content.entries?.length" class="stat-people">
      <li v-for="(entry, index) in tooltip.content.entries" :key="index">
        <Avatar v-if="entry.person" :person="entry.person" />
        <span>
          <span
            :class="{ 'tooltip-chip': entry.color }"
            :style="{ '--tooltip-color': tint(entry.color) }"
            ><i v-if="entry.color" class="dot" aria-hidden="true"></i
            >{{ entry.label }}</span
          >
          <SafeLink v-if="entry.url" :href="entry.url"> Open source ↗</SafeLink>
          <small v-if="entry.detail">{{ entry.detail }}</small>
        </span>
      </li>
    </ul>
    <p v-if="tooltip.content.note">{{ tooltip.content.note }}</p>
    <SafeLink
      v-if="tooltip.content.url"
      :href="tooltip.content.url"
      class="tooltip-source"
      >Open evidence source ↗</SafeLink
    >
  </div>
</template>
