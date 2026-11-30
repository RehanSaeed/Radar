<script setup lang="ts">
import { computed } from "vue";
import {
  workMosaic,
  workTypePresentation,
} from "../../.github/extensions/scheduling-work/model.mjs";
import { formatWork, tint } from "../presentation";
import type { WorkItem } from "../contracts";
import WorkLink from "./WorkLink.vue";
const props = defineProps<{
  /** Directly linked work items; unknown estimates are never drawn as zero. */
  items: WorkItem[];
}>();
const data = computed(() => workMosaic(props.items));
const percent = (value: number, total: number) =>
  String((value / total) * 100) + "%";
const colors = computed(() =>
  data.value.groups.map(({ item }) => {
    const color = item.typeColor || workTypePresentation(item.type).color;
    return tint(color?.replace(/^#?/, "#"));
  }),
);
const outline = computed(() => {
  const values = new Set(
    data.value.groups
      .filter((group) => group.cells.length)
      .map((group) => colors.value[group.index]),
  );
  return values.size === 1 ? [...values][0] : "var(--line)";
});
const height = computed(() =>
  Math.min(144, Math.max(72, data.value.rows * 24)),
);
const cells = computed(() =>
  data.value.cells.map((cell) => ({
    ...cell,
    left: percent(cell.x, data.value.columns),
    top: percent(cell.y, data.value.rows),
    width: percent(1, data.value.columns),
    height: percent(1, data.value.rows),
  })),
);
const edges = computed(() => {
  const result = new Map<number, string[]>();
  for (const cell of data.value.cells) {
    const boundary = result.get(cell.group) || [];
    if (cell.top) boundary.push(`M${String(cell.x)} ${String(cell.y)}h1`);
    if (cell.bottom)
      boundary.push(`M${String(cell.x)} ${String(cell.y + 1)}h1`);
    if (cell.left) boundary.push(`M${String(cell.x)} ${String(cell.y)}v1`);
    if (cell.right) boundary.push(`M${String(cell.x + 1)} ${String(cell.y)}v1`);
    result.set(cell.group, boundary);
  }
  return [...result].map(([group, paths]) => ({ group, d: paths.join("") }));
});
const viewBox = computed(
  () => `0 0 ${String(data.value.columns)} ${String(data.value.rows)}`,
);
const labels = computed(() =>
  data.value.groups.flatMap((group) => {
    if (!group.label) return [];
    const compact = group.label.width === 1 && data.value.columns > 3;
    const width = compact ? 66 : 90;
    const height = compact ? 44 : 56;
    return [
      {
        ...group,
        compact,
        width,
        height,
        x: percent(group.label.centerX, data.value.columns),
        y: percent(group.label.centerY, data.value.rows),
        transform: `translate(${String(-width / 2)} ${String(-height / 2)})`,
        original: group.estimate === null ? "?" : formatWork(group.estimate),
        description: `#${String(group.item.id)} · ${String(group.remaining)} remaining${group.estimate === null ? " · original estimate unavailable" : " out of " + String(group.estimate) + " estimated"} ADO units`,
      },
    ];
  }),
);
const missing = computed(() =>
  data.value.groups.filter((group) => !group.cells.length || group.omitted),
);
</script>
<template>
  <div class="work-mosaic">
    <svg
      v-if="cells.length"
      class="work-mosaic__grid"
      :height="height"
      role="group"
      aria-label="Recorded estimated and remaining work, in project units"
    >
      <svg
        v-for="cell in cells"
        :key="`${cell.x},${cell.y}`"
        :x="cell.left"
        :y="cell.top"
        :width="cell.width"
        :height="cell.height"
        viewBox="0 0 1 1"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <rect width="1" height="1" :fill="colors[cell.group]" opacity=".1" />
        <rect
          :x="cell.used"
          :width="cell.remaining"
          height="1"
          :fill="colors[cell.group]"
          opacity=".78"
        />
        <rect
          :x="cell.used + cell.remaining"
          :width="cell.overrun"
          height="1"
          fill="var(--red)"
        />
        <rect
          width="1"
          height="1"
          fill="none"
          :stroke="colors[cell.group]"
          stroke-width=".5"
          vector-effect="non-scaling-stroke"
          opacity=".18"
        />
      </svg>
      <svg
        class="work-mosaic__lines"
        width="100%"
        height="100%"
        :viewBox="viewBox"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          v-for="edge in edges"
          :key="edge.group"
          class="work-mosaic__svg-path"
          :d="edge.d"
          :stroke="colors[edge.group]"
        />
      </svg>
      <rect
        width="100%"
        height="100%"
        rx="12"
        fill="none"
        :stroke="outline"
        stroke-width="4"
        aria-hidden="true"
      />
      <foreignObject
        v-for="group in labels"
        :key="group.index"
        :x="group.x"
        :y="group.y"
        :width="group.width"
        :height="group.height"
        :transform="group.transform"
      >
        <div
          class="work-mosaic__label"
          :class="{ 'work-mosaic__label--compact': group.compact }"
        >
          <WorkLink
            :item="group.item"
            mosaic
            :compact="group.compact"
            :aria-label="group.description"
          >
            <span>#{{ group.item.id }}</span>
            <strong
              >{{ formatWork(group.remaining || 0) }} /
              {{ group.original }}</strong
            >
          </WorkLink>
        </div>
      </foreignObject>
    </svg>
    <div v-if="missing.length" class="work-mosaic__missing">
      <template v-for="group in missing" :key="group.index">
        <WorkLink v-if="!group.cells.length" :item="group.item" />
        <span v-if="group.omitted"
          >#{{ group.item.id }}: {{ formatWork(group.omitted) }} further units
          not drawn</span
        >
      </template>
    </div>
  </div>
</template>
<style scoped>
.work-mosaic {
  margin: 0 var(--space-5) 1.125rem;
  padding-block-start: var(--space-3);
  border-block-start: 1px solid var(--line);
}
.work-mosaic__grid {
  display: block;
  inline-size: 100%;
  overflow: hidden;
  border-radius: 0.75rem;
}
.work-mosaic__lines {
  pointer-events: none;
}
.work-mosaic__lines .work-mosaic__svg-path {
  fill: none;
  stroke-width: 1.5;
  stroke-linecap: square;
  vector-effect: non-scaling-stroke;
}
.work-mosaic__label {
  display: grid;
  place-items: center;
  block-size: 100%;
}
.work-mosaic__missing {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  margin-block-start: var(--space-3);
  font-size: 0.6875rem;
  color: var(--gray);
}
</style>
