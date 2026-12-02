<template>
  <div
    class="linked-work-summary"
    :class="{ 'linked-work-summary--populated': items.length }"
  >
    <template v-if="items.length">
      <section
        v-for="group in grouped.groups"
        :key="group.story.url || group.story.id"
        class="linked-work-summary__story"
        aria-label="User story and linked tasks"
      >
        <WorkLink :item="group.story" full><span /></WorkLink>
        <div class="linked-work-summary__tasks">
          <ul class="linked-work-summary__task-list">
            <li
              v-for="task in group.tasks"
              :key="task.url || task.id"
              class="linked-work-summary__task"
            >
              <WorkLink :item="task" full><span /></WorkLink>
              <WorkMosaic :items="[task]" />
            </li>
          </ul>
        </div>
      </section>
      <WorkMosaic v-if="grouped.other.length" :items="grouped.other" />
      <small v-if="emptyLabel">{{ emptyLabel }}</small>
      <div
        v-if="estimableItems.length"
        class="linked-work-summary__totals"
        :title="summary"
      >
        <span v-if="estimateGroups.groups.length">{{ totalsLabel }}</span>
        <span class="linked-work-summary__values"
          ><strong class="linked-work-summary__value">{{ remaining }}</strong
          ><span>(remaining)</span><span>/</span
          ><strong class="linked-work-summary__value">{{ original }}</strong
          ><span>(total)</span></span
        >
        <ProgressMark
          :items="estimateGroups.estimateItems"
          inline
        /><EstimateButton
          :chat="chat"
          :items="estimableItems"
          :card-id="cardId"
        />
      </div>
    </template>
    <div v-else class="linked-work-summary__empty">
      <small>{{ emptyLabel || "No directly linked work items" }}</small>
    </div>
  </div>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { isEstimableWorkItem } from "../../provider/estimates.mjs";
import { remainingWorkTotal, storyTaskGroups } from "../../provider/model.mjs";
import type { Chat, WorkItem } from "../contracts";
import { formatWork } from "../presentation";
const props = defineProps<{
  /** Work items directly linked to the card's verified PRs. */
  items: WorkItem[];
  /** Owning conversation used by the existing estimate action. */
  chat: Chat;
  /** Stable card identity used by the estimate action and focus return. */
  cardId: string;
  /** Explains unavailable provider link evidence instead of asserting no links. */
  emptyLabel?: string;
}>();
const grouped = computed(() => storyTaskGroups(props.items));
const estimableItems = computed(() => props.items.filter(isEstimableWorkItem));
const estimateGroups = computed(() => storyTaskGroups(estimableItems.value));
const total = computed(() =>
  remainingWorkTotal(estimateGroups.value.estimateItems),
);
const totalsLabel = computed(() =>
  estimateGroups.value.other.length
    ? "Task and other work estimates"
    : "Task estimates",
);
const summary = computed(
  () =>
    `${String(estimableItems.value.length)} work items · project work units${total.value.unknown || total.value.originalUnknown ? " · partial estimates" : ""}. Parent stories with linked tasks are excluded from totals. ≥ indicates a partial total; ? means no estimate was returned. Missing estimates are never counted as zero.`,
);
const remaining = computed(() =>
  total.value.estimated
    ? (total.value.unknown ? "≥ " : "") + formatWork(total.value.value)
    : "?",
);
const original = computed(() =>
  total.value.originalEstimated
    ? (total.value.originalUnknown ? "≥ " : "") +
      formatWork(total.value.originalEstimate)
    : "?",
);
</script>
<style scoped>
.linked-work-summary--populated {
  display: grid;
  gap: var(--space-3);
  margin: 0 1.375rem 1.125rem;
  padding-block-start: var(--space-3);
  border-block-start: 1px solid var(--line);
}
.linked-work-summary__totals {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.375rem;
  font-size: 0.6875rem;
  color: var(--gray);
}
.linked-work-summary__story {
  display: grid;
  gap: var(--space-2);
}
.linked-work-summary__tasks {
  display: grid;
  gap: var(--space-2);
  margin-inline-start: var(--space-3);
  padding-inline-start: var(--space-3);
  border-inline-start: 2px solid var(--line);
}
.linked-work-summary__task-list,
.linked-work-summary__task {
  display: grid;
  gap: var(--space-2);
}
.linked-work-summary__task-list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.linked-work-summary__values {
  display: inline-flex;
  align-items: baseline;
  gap: var(--space-1);
  white-space: nowrap;
  flex: none;
}
.linked-work-summary__value {
  font: 600 0.875rem var(--font-sans, system-ui);
  color: var(--canvas-text);
}
.linked-work-summary__empty {
  display: flex;
  flex-wrap: wrap;
  gap: 0.375rem;
  padding: 0 1.375rem 1.125rem;
}
@media (max-width: 600px) {
  .linked-work-summary--populated {
    margin-inline: 1.125rem;
  }
  .linked-work-summary__empty {
    padding: 0 1.125rem var(--space-4);
  }
}
</style>
