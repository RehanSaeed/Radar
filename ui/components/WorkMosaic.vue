<script setup lang="ts">
import { computed } from "vue";
import {
  workMosaic,
  workTypePresentation,
} from "../../.github/extensions/scheduling-work/model.mjs";
import { formatWork } from "../presentation";
import type { WorkItem } from "../contracts";
import WorkLink from "./WorkLink.vue";
const props = defineProps<{ items: WorkItem[] }>();
const data = computed(() => workMosaic(props.items));
const colors = computed(() =>
  data.value.groups.map(({ item }) => {
    const color =
      item.typeColor?.replace(/^#/, "") ||
      workTypePresentation(item.type).color?.replace(/^#/, "");
    return /^[0-9a-f]{6}$/i.test(color || "") ? "#" + color : "#0969da";
  }),
);
const outline = computed(() => {
  const values = new Set(
    data.value.groups
      .filter((group) => group.cells.length)
      .map((group) => colors.value[group.index]),
  );
  return values.size === 1 ? [...values][0] : undefined;
});
const edges = computed(() => {
  const result = new Map<number, string[]>();
  for (const cell of data.value.cells) {
    const boundary = result.get(cell.group) || [];
    if (cell.top) boundary.push(`M${cell.x} ${cell.y}h1`);
    if (cell.bottom) boundary.push(`M${cell.x} ${cell.y + 1}h1`);
    if (cell.left) boundary.push(`M${cell.x} ${cell.y}v1`);
    if (cell.right) boundary.push(`M${cell.x + 1} ${cell.y}v1`);
    result.set(cell.group, boundary);
  }
  return [...result].map(([group, paths]) => ({ group, d: paths.join("") }));
});
const missing = computed(() =>
  data.value.groups.filter((group) => !group.cells.length || group.omitted),
);
</script>
<template>
  <div class="work-grids">
    <div
      v-if="data.cells.length"
      class="work-mosaic"
      :style="{
        '--mosaic-columns': data.columns,
        '--mosaic-rows': data.rows,
        '--mosaic-outline': outline,
      }"
    >
      <div class="mosaic-cells" aria-hidden="true">
        <span
          v-for="cell in data.cells"
          :key="`${cell.x},${cell.y}`"
          class="mosaic-cell"
          :style="{
            '--work-color': colors[cell.group],
            gridColumn: cell.x + 1,
            gridRow: cell.y + 1,
          }"
        >
          <span
            v-for="key in ['used', 'remaining', 'overrun'] as const"
            :key="key"
            :class="'grid-' + key"
            :style="{ width: cell[key] * 100 + '%' }"
          ></span>
        </span>
      </div>
      <svg
        class="mosaic-lines"
        :viewBox="`0 0 ${data.columns} ${data.rows}`"
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        <path
          v-for="edge in edges"
          :key="edge.group"
          :d="edge.d"
          :style="{ stroke: colors[edge.group] }"
        />
      </svg>
      <template v-for="group in data.groups" :key="group.index">
        <div
          v-if="group.label"
          class="mosaic-label"
          :class="{ compact: group.label.width === 1 && data.columns > 3 }"
          :style="{
            left: (group.label.centerX / data.columns) * 100 + '%',
            top: (group.label.centerY / data.rows) * 100 + '%',
          }"
        >
          <WorkLink
            :item="group.item"
            mosaic
            :aria-label="`#${group.item.id} · ${group.remaining} remaining${group.estimate === null ? ' · original estimate unavailable' : ' out of ' + group.estimate + ' estimated'} ADO units`"
            ><span>#{{ group.item.id }}</span
            ><strong
              >{{ formatWork(group.remaining || 0) }} /
              {{
                group.estimate === null ? "?" : formatWork(group.estimate)
              }}</strong
            ></WorkLink
          >
        </div>
      </template>
    </div>
    <div v-if="missing.length" class="ungridded-work">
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
