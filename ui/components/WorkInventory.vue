<script setup lang="ts">
import { computed, reactive, ref } from "vue";
import { groupWorkItems } from "../../.github/extensions/scheduling-work/model.mjs";
import type { Row, WorkItem } from "../contracts";
import WorkLink from "./WorkLink.vue";
import SafeLink from "./SafeLink.vue";
const props = defineProps<{ items: WorkItem[]; rows: Row[]; query: string }>();
const collapsedTypes = reactive(new Set<string>());
const workState = ref<string | null>(null);
const counts = computed(() => {
  const values = new Map<string, number>();
  for (const item of props.items)
    values.set(
      item.state || "Unknown status",
      (values.get(item.state || "Unknown status") || 0) + 1,
    );
  return [...values].sort((a, b) => b[1] - a[1]);
});
const max = computed(() =>
  Math.max(1, ...counts.value.map(([, count]) => count)),
);
const groups = computed(() =>
  groupWorkItems(
    props.items.filter(
      (item) =>
        (!workState.value ||
          (item.state || "Unknown status") === workState.value) &&
        [item.id, item.title, item.type, item.state]
          .join(" ")
          .toLowerCase()
          .includes(props.query.toLowerCase()),
    ),
  ),
);
function toggle(type: string, event: Event) {
  if (!(event.currentTarget instanceof HTMLDetailsElement)) return;
  if (event.currentTarget.open) collapsedTypes.delete(type);
  else collapsedTypes.add(type);
}
function linkedRows(item: WorkItem) {
  return props.rows.filter(
    (row) =>
      row.workItemIds.includes(item.id) &&
      (!item.scope ||
        !row.scope ||
        item.scope.organization.toLowerCase() ===
          row.scope.organization.toLowerCase()),
  );
}
</script>
<template>
  <figure class="work-viz reveal visible" aria-labelledby="workVizTitle">
    <h3 id="workVizTitle">Work by recorded state</h3>
    <button v-if="workState" type="button" @click="workState = null">
      Clear state filter
    </button>
    <div v-for="[label, count] in counts" :key="label" class="work-state">
      <button
        type="button"
        :aria-pressed="workState === label"
        @click="workState = workState === label ? null : label"
      >
        {{ label }}
      </button>
      <div class="mini-track" aria-hidden="true">
        <span
          class="green"
          :style="{ width: (count / max) * 100 + '%' }"
        ></span>
      </div>
      <strong>{{ count }}</strong>
    </div>
    <p v-if="!items.length" class="muted">No work-item records returned.</p>
    <figcaption>
      Bar lengths count selected work items in each state. Select a state to
      filter the linked cards below; state labels come directly from Azure
      DevOps.
    </figcaption>
  </figure>
  <section id="items" aria-label="Linked work items grouped by type and status">
    <details
      v-for="group in groups"
      :key="group.type"
      class="work-type-group"
      :open="!collapsedTypes.has(group.type)"
      @toggle="toggle(group.type, $event)"
    >
      <summary class="work-type-heading">
        {{ group.type }} <small>{{ group.count }}</small>
      </summary>
      <section v-for="status in group.states" :key="status.state">
        <h4 class="work-status-heading">
          {{ status.state }} <small>{{ status.items.length }}</small>
        </h4>
        <div class="inventory">
          <article
            v-for="item in status.items"
            :key="item.url || item.id"
            class="work-item reveal visible"
          >
            <WorkLink :item="item" full />
            <p>
              {{ item.state }} ·
              <template v-if="linkedRows(item).length"
                ><SafeLink
                  v-for="row in linkedRows(item)"
                  :key="row.url"
                  :href="row.url"
                  >#{{ row.id }}
                </SafeLink></template
              ><span v-else>No direct PR association</span
              ><sup
                ><SafeLink :href="item.url" aria-label="Open work item source"
                  >↗</SafeLink
                ></sup
              >
            </p>
          </article>
        </div>
      </section>
    </details>
  </section>
</template>
