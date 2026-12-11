<template>
  <div
    v-if="items.length"
    class="work-inventory__state-filters"
    role="group"
    aria-label="Filter work items by recorded state"
  >
    <button
      class="work-inventory__state-filter"
      type="button"
      :aria-pressed="workState === null"
      :aria-controls="itemsId"
      @click="workState = null"
    >
      All states
      <span class="work-inventory__note">{{ items.length }}</span>
    </button>
    <button
      v-for="[label, count] in counts"
      :key="label"
      class="work-inventory__state-filter"
      type="button"
      :aria-pressed="workState === label"
      :aria-controls="itemsId"
      @click="toggleState(label)"
    >
      <span class="work-inventory__state-label">{{ label }}</span>{{ " " }}
      <span class="work-inventory__note">{{ count }}</span>
    </button>
  </div>
  <p v-else class="u-muted work-inventory__description">
    No work-item records returned.
  </p>
  <section
    :id="itemsId"
    aria-label="Linked work items grouped by type and status"
  >
    <details
      v-for="group in groups"
      :key="group.type"
      class="work-inventory__work-type-group work-inventory__details"
      :open="!collapsedTypes.has(group.type)"
      @toggle="toggle(group.type, $event)"
    >
      <summary class="work-inventory__work-type-heading">
        <h3 class="work-inventory__work-type-title">
          {{ group.type }}
          <small class="work-inventory__note">{{ group.count }}</small>
        </h3>
      </summary>
      <div v-for="status in group.states" :key="status.state">
        <h4 class="work-inventory__work-status-heading">
          {{ status.state }}
          <small class="work-inventory__note">{{ status.items.length }}</small>
        </h4>
        <ul class="work-inventory__inventory">
          <li v-for="item in status.items" :key="item.url || item.id">
            <article class="work-inventory__work-item">
              <WorkLink class="work-inventory__link" :item="item" full />
              <p class="work-inventory__description">
                {{ item.state }} ·
                <template v-if="linkedRows(item).length"
                  ><SafeLink
                    v-for="row in linkedRows(item)"
                    :key="row.url"
                    class="work-inventory__link"
                    :href="row.url"
                    >#{{ row.id }}
                  </SafeLink></template
                ><span v-else>No direct PR association</span
                ><sup
                  ><SafeLink
                    class="work-inventory__link"
                    :href="item.url"
                    aria-label="Open work item source"
                    >↗</SafeLink
                  ></sup
                >
              </p>
              <FreshnessLabel source="Work item" :records="[item]" :now="now" />
            </article>
          </li>
        </ul>
      </div>
    </details>
  </section>
</template>
<script setup lang="ts">
import { computed, reactive, ref, useId } from "vue";
import { workItemMatchesRow } from "../../provider/estimates.mjs";
import { groupWorkItems } from "../../provider/model.mjs";
import type { Row, WorkItem } from "../contracts";
const props = defineProps<{
  /** Directly linked recorded work items, preserving unknown estimates. */
  items: WorkItem[];
  /** Distinct verified pull request records in the selected scope. */
  rows: Row[];
  /** User-entered case-insensitive work-item filter. */
  query: string;
  /** Optional public fragment for the inventory; otherwise unique per instance. */
  listId?: string;
  /** Shared dashboard clock used to age work-item observations. */
  now: number;
}>();
const id = useId();
const itemsId = computed(() => props.listId || id + "-items");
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
const toggle = (type: string, event: Event) => {
  if (!(event.currentTarget instanceof HTMLDetailsElement)) return;
  if (event.currentTarget.open) collapsedTypes.delete(type);
  else collapsedTypes.add(type);
};
const linkedRows = (item: WorkItem) => {
  return props.rows.filter((row) => workItemMatchesRow(item, row));
};
const toggleState = (label: string) => {
  workState.value = workState.value === label ? null : label;
};
</script>
<style scoped>
.work-inventory__work-type-group {
  margin: 1.75rem 0 2.25rem;
}
.work-inventory__work-type-heading {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  padding-block-end: var(--space-3);
  border-block-end: 1px solid var(--line);
  cursor: pointer;
  list-style: none;
}
.work-inventory__work-type-title {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 1.125rem;
  line-height: 1.4;
}
.work-inventory__work-type-heading::-webkit-details-marker {
  display: none;
}
.work-inventory__work-type-heading::before {
  content: "▸";
  inline-size: 1rem;
  color: var(--gray);
}
.work-inventory__details[open] > .work-inventory__work-type-heading::before {
  content: "▾";
}
.work-inventory__work-type-heading .work-inventory__image {
  inline-size: 1.25rem;
  block-size: 1.25rem;
}
.work-inventory__work-type-heading .work-inventory__note,
.work-inventory__work-status-heading .work-inventory__note,
.work-inventory__state-filter .work-inventory__note {
  border-radius: 0.75rem;
  padding: 2px var(--space-2);
  background: var(--surface);
  color: var(--gray);
  font: 0.75rem var(--font-sans, system-ui);
}
.work-inventory__work-status-heading {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 1.25rem 0 var(--space-3);
  font-size: 0.8125rem;
}
.work-inventory__state-filters {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 1.25rem 0;
}
.work-inventory__state-filter {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  max-inline-size: 100%;
  min-block-size: 2.75rem;
  padding: var(--space-2) var(--space-3);
  border-radius: 1.5rem;
  font-size: 0.75rem;
  text-align: start;
}
.work-inventory__state-filter:hover {
  background: var(--surface);
}
.work-inventory__state-filter[aria-pressed="true"] {
  border-color: currentColor;
  background: var(--surface);
  font-weight: 600;
}
.work-inventory__state-label {
  overflow-wrap: anywhere;
  min-inline-size: 0;
}
.work-inventory__state-filter .work-inventory__note {
  flex-shrink: 0;
  color: inherit;
  font-variant-numeric: tabular-nums;
}
@media (forced-colors: active) {
  .work-inventory__state-filter[aria-pressed="true"]:not(:focus-visible) {
    outline: 1px solid ButtonText;
    outline-offset: -0.25rem;
  }
}
.work-inventory__inventory {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
.work-inventory__work-item {
  border: 1px solid var(--line);
  border-radius: 0.5rem;
  padding: 0.9375rem;
}
.work-inventory__work-item > .work-inventory__link {
  font-weight: 600;
  text-decoration: none;
}
.work-inventory__work-item > .work-inventory__link:hover {
  text-decoration: underline;
}
.work-inventory__work-item .work-inventory__description {
  font-size: 0.75rem;
  color: var(--gray);
  margin-block-start: 0.5625rem;
}
</style>
