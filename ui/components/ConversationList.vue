<script setup lang="ts">
import { computed, reactive, ref, useId, watch } from "vue";
import { linkedChatWorkItems } from "../../.github/extensions/scheduling-work/estimates.mjs";
import type {
  Activity,
  Card,
  Group,
  ReadinessFilter,
  Snapshot,
} from "../contracts";
import { statusClass } from "../presentation";
import { hideTooltip } from "../tooltip";
import ChatCard from "./ChatCard.vue";
import SafeLink from "./SafeLink.vue";
import SectionHeading from "./SectionHeading.vue";
const props = defineProps<{
  /** Selected native coordination groups, retaining their project identities. */
  groups: Group[];
  /** Workstream cards already associated and deduplicated by the shared model. */
  cards: Card[];
  /** Latest validated snapshot, absent while its initial read is pending. */
  state?: Snapshot;
  /** Separately aged live conversation activity. */
  activity?: Activity;
  /** Current epoch milliseconds used to expire stale live observations. */
  now: number;
  /** Optional readiness-distribution filter owned by the overview. */
  metricFilter: ReadinessFilter | null;
  /** Explicit provider or mutation failures to announce without losing cards. */
  errors: string[];
}>();
/** Shared text filter also used by the work-item inventory. */
const query = defineModel<string>("query", { required: true });
const emit = defineEmits<{
  /** Requests clearing the overview-owned chart filter. */
  clearFilter: [];
}>();
const id = useId();
const headingId = id + "-title";
const cardsId = id + "-cards";
const mode = ref<"all" | "attention" | "draft">("all");
const collapsed = reactive(new Set<string>());
const visible = computed(() =>
  props.cards.filter(({ prs, chat, chats }) => {
    const q = query.value.toLowerCase();
    return prs.length
      ? prs.some(
          (row) =>
            [
              row.id,
              row.title,
              ...chats.map((item) => item.name),
              ...row.workItemIds,
              ...linkedChatWorkItems([row], props.state?.workItems || []).map(
                (item) => item.title,
              ),
            ]
              .join(" ")
              .toLowerCase()
              .includes(q) &&
            (mode.value === "all" ||
              (mode.value === "draft" &&
                row.status.toLowerCase() === "draft") ||
              (mode.value === "attention" &&
                Object.values(row.checks).some(
                  (check) =>
                    check.color === "red" ||
                    check.color === "amber" ||
                    check.text === "Unknown",
                ))) &&
            (!props.metricFilter ||
              row.checks[props.metricFilter.key].color ===
                props.metricFilter.color),
        )
      : chat.name.toLowerCase().includes(q) &&
          mode.value !== "draft" &&
          (!props.metricFilter || props.metricFilter.color === "gray");
  }),
);
const groups = computed(() =>
  props.groups
    .map((group) => ({
      ...group,
      cards: visible.value.filter((card) => card.groupId === group.id),
      suffix: group.url ? " ↗" : "",
    }))
    .filter((group) => group.cards.length),
);
const allExpanded = computed(() =>
  visible.value.some((card) => !collapsed.has(card.chat.url)),
);
const expandLabel = computed(() =>
  allExpanded.value ? "Collapse all" : "Expand all",
);
const toggle = (url: string) => {
  if (collapsed.has(url)) collapsed.delete(url);
  else collapsed.add(url);
};
const toggleAll = () => {
  const collapse = allExpanded.value;
  for (const card of visible.value) {
    if (collapse) collapsed.add(card.chat.url);
    else collapsed.delete(card.chat.url);
  }
  hideTooltip();
};
const legend = [
  ["green", "Pass / on / present"],
  ["amber", "Pending / partial"],
  ["red", "Fail / off / action needed"],
  ["gray", "Unknown / not applicable"],
] as const;
watch([query, mode, () => props.metricFilter], hideTooltip);
</script>
<template>
  <section class="conversation-list" :aria-labelledby="headingId">
    <SectionHeading
      :heading-id="headingId"
      eyebrow="01 / The conversations"
      title="One workstream. A clear trail."
    >
      Chats sharing a PR share one card, with links to every related
      conversation. Rings count checks needing action, not completion.
    </SectionHeading>
    <div class="conversation-list__toolbar">
      <input
        v-model="query"
        type="search"
        aria-label="Filter chats and work items"
        placeholder="Find a chat, PR or work item"
      />
      <select v-model="mode" aria-label="Filter chat readiness">
        <option value="all">All chats</option>
        <option value="attention">Needs attention</option>
        <option value="draft">Draft PRs</option>
      </select>
      <span class="u-muted">{{ visible.length }} workstreams shown</span>
      <button v-if="metricFilter" type="button" @click="emit('clearFilter')">
        Clear chart filter
      </button>
      <button
        type="button"
        :aria-controls="cardsId"
        :aria-expanded="allExpanded"
        :disabled="!visible.length"
        @click="toggleAll"
      >
        {{ expandLabel }}
      </button>
    </div>
    <div class="conversation-list__legend">
      <span
        v-for="[color, label] in legend"
        :key="color"
        :class="statusClass(color)"
        ><i class="radar-status__dot" aria-hidden="true"></i>{{ label }}</span
      >
    </div>
    <div role="alert">
      <div
        v-for="error in errors"
        :key="error"
        class="conversation-list__error"
      >
        {{ error }}
      </div>
    </div>
    <section :id="cardsId" aria-label="Chat cards grouped by Copilot project">
      <section
        v-for="group in groups"
        :key="group.id"
        class="conversation-list__group"
        :aria-labelledby="id + '-group-' + group.id"
      >
        <div class="conversation-list__group-heading">
          <h3
            :id="id + '-group-' + group.id"
            class="conversation-list__group-title"
          >
            <SafeLink class="conversation-list__group-link" :href="group.url"
              >{{ group.name }}{{ group.suffix }}</SafeLink
            >
          </h3>
          <small>{{ group.kind }} · {{ group.cards.length }} cards</small>
        </div>
        <div v-if="state" class="conversation-list__cards">
          <ChatCard
            v-for="card in group.cards"
            :key="card.chat.id || card.chat.url"
            :card="card"
            :state="state"
            :activity="activity"
            :now="now"
            :collapsed="collapsed.has(card.chat.url)"
            @collapse="toggle(card.chat.url)"
          />
        </div>
      </section>
      <div v-if="state && !visible.length" class="conversation-list__empty">
        No matching chats. Select a group or refresh Copilot discovery.
      </div>
    </section>
  </section>
</template>
<style scoped>
.conversation-list__toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
  margin: var(--space-5) 0 0.875rem;
}
.conversation-list__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.9375rem;
  font-size: 0.75rem;
  margin: var(--space-3) 0 var(--space-5);
}
.conversation-list__cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 27.5rem), 1fr));
  gap: 1.25rem;
  align-items: start;
}
.conversation-list__error {
  border: 1px solid var(--red);
  border-radius: 0.4375rem;
  padding: var(--space-3) var(--space-4);
  margin: 0.875rem 0;
  white-space: pre-wrap;
}
.conversation-list__empty {
  padding: var(--space-5);
  color: var(--gray);
}
.conversation-list__group {
  margin: 1.875rem 0 2.75rem;
}
.conversation-list__group-heading {
  display: flex;
  align-items: baseline;
  gap: var(--space-3);
  margin-block-end: var(--space-4);
  flex-wrap: wrap;
}
.conversation-list__group-title {
  font:
    600 1.5rem/1.3 Georgia,
    "Times New Roman",
    serif;
}
.conversation-list__group-link {
  color: inherit;
  text-decoration: none;
}
.conversation-list__group-link:hover {
  text-decoration: underline;
}
</style>
