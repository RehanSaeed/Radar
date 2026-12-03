<template>
  <section class="conversation-list" :aria-labelledby="headingId">
    <h2 :id="headingId" class="conversation-list__title">
      Projects &amp; Sessions
    </h2>
    <slot />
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
        :disabled="!visible.length || loadingExpansion"
        @click="toggleAll"
      >
        {{ expandLabel }}
      </button>
    </div>
    <ul class="conversation-list__legend" aria-label="Readiness legend">
      <li
        v-for="[color, label] in legend"
        :key="color"
        :class="statusClass(color)"
      >
        <i class="radar-status__dot" aria-hidden="true"></i>{{ label }}
      </li>
    </ul>
    <div role="alert">
      <div v-if="expansionError" class="conversation-list__error">
        {{ expansionError }}
      </div>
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
          <button
            type="button"
            class="conversation-list__group-toggle"
            :aria-expanded="!collapsedProjects.has(group.id)"
            :aria-controls="id + '-group-content-' + group.id"
            :aria-label="projectToggleLabel(group)"
            :disabled="loadingExpansion"
            @click="toggleProject(group.id)"
          >
            {{ projectToggleSymbol(group.id) }}
          </button>
          <h3
            :id="id + '-group-' + group.id"
            class="conversation-list__group-title"
          >
            <svg
              v-if="group.ungrouped"
              class="conversation-list__group-icon"
              width="20"
              height="20"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <path
                d="M21 11.5a9 9 0 0 1-9 9 9.5 9.5 0 0 1-4-.9L3 21l1.4-5a9.5 9.5 0 0 1-.9-4 9 9 0 0 1 9-9 9 9 0 0 1 8.5 8.5Z"
              />
            </svg>
            <SafeLink class="conversation-list__group-link" :href="group.url">{{
              group.name
            }}</SafeLink>
            <small
              class="conversation-list__group-count"
              :aria-label="group.countLabel"
              >{{ " (" + group.count + ")" }}</small
            >
          </h3>
        </div>
        <div
          :id="id + '-group-content-' + group.id"
          :hidden="collapsedProjects.has(group.id)"
        >
          <ul
            v-if="state && !loadingExpansion"
            v-masonry
            class="conversation-list__cards"
          >
            <li
              v-for="card in group.cards"
              :key="card.chat.id || card.chat.url"
              class="conversation-list__item"
            >
              <ChatCard
                :card="card"
                :state="state"
                :activity="activity"
                :now="now"
                :collapsed="collapsed.has(chatKey(card))"
                @collapse="toggle(chatKey(card))"
              />
            </li>
          </ul>
          <p v-if="!group.cards.length" class="u-muted">
            No chats in this project.
          </p>
        </div>
      </section>
      <div v-if="state && !groups.length" class="conversation-list__empty">
        No matching chats. Select a group or refresh Copilot discovery.
      </div>
    </section>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, reactive, ref, useId, watch } from "vue";
import { linkedChatWorkItems } from "../../provider/estimates.mjs";
import { expansionSchema } from "../../provider/expansion.mjs";
import type {
  Activity,
  Card,
  Group,
  ReadinessFilter,
  Snapshot,
} from "../contracts";
import { statusClass } from "../presentation";
import { errorMessage, request } from "../client";
import { hideTooltip } from "../tooltip";
import { vMasonry } from "../masonry";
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
const collapsedProjects = reactive(new Set<string>());
const loadingExpansion = ref(true);
const expansionError = ref("");
let expansionLoaded = false;
let saveQueue = Promise.resolve();
onMounted(async () => {
  try {
    const saved = await request("/expansion", expansionSchema);
    for (const id of saved.chats) collapsed.add(id);
    for (const id of saved.projects) collapsedProjects.add(id);
    expansionLoaded = true;
  } catch (error) {
    expansionError.value =
      "Could not load expansion state; changes will not be saved: " +
      errorMessage(error);
  } finally {
    loadingExpansion.value = false;
  }
});
const saveExpansion = () => {
  if (!expansionLoaded) return;
  const state = {
    chats: [...collapsed],
    projects: [...collapsedProjects],
  };
  saveQueue = saveQueue.then(async () => {
    try {
      await request("/expansion", expansionSchema, "POST", state);
      expansionError.value = "";
    } catch (error) {
      expansionError.value =
        "Could not save expansion state: " + errorMessage(error);
    }
  });
};
const chatKey = (card: Card) => card.chat.id || card.chat.url;
const projectToggleLabel = (group: Group) =>
  (collapsedProjects.has(group.id) ? "Expand " : "Collapse ") + group.name;
const projectToggleSymbol = (id: string) =>
  collapsedProjects.has(id) ? "▸" : "▾";
const toggleProject = (id: string) => {
  if (collapsedProjects.has(id)) collapsedProjects.delete(id);
  else collapsedProjects.add(id);
  hideTooltip();
  saveExpansion();
};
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
    .map((group) => {
      const cards = visible.value
        .filter((card) => card.groupId === group.id)
        .sort((a, b) => Number(b.prs.length > 0) - Number(a.prs.length > 0));
      const visibleChats = new Set(
        cards.flatMap((card) => card.chats.map((chat) => chat.id || chat.url)),
      );
      const count = new Set(
        group.chats
          .map((chat) => chat.id || chat.url)
          .filter((identity) => visibleChats.has(identity)),
      ).size;
      return {
        ...group,
        cards,
        count,
        countLabel: String(count) + (count === 1 ? " chat" : " chats"),
        ungrouped: group.id === "ungrouped",
      };
    })
    .filter(
      (group) =>
        group.cards.length ||
        (!group.ungrouped &&
          !group.chats.length &&
          mode.value === "all" &&
          !props.metricFilter &&
          group.name.toLowerCase().includes(query.value.toLowerCase())),
    ),
);
const allExpanded = computed(() =>
  visible.value.some((card) => !collapsed.has(chatKey(card))),
);
const expandLabel = computed(() =>
  allExpanded.value ? "Collapse all" : "Expand all",
);
const toggle = (id: string) => {
  if (collapsed.has(id)) collapsed.delete(id);
  else collapsed.add(id);
  saveExpansion();
};
const toggleAll = () => {
  const collapse = allExpanded.value;
  for (const card of visible.value) {
    if (collapse) collapsed.add(chatKey(card));
    else collapsed.delete(chatKey(card));
  }
  hideTooltip();
  saveExpansion();
};
const legend = [
  ["green", "Pass / on / present"],
  ["amber", "Pending / partial"],
  ["red", "Fail / off / action needed"],
  ["gray", "Unknown / not applicable"],
] as const;
watch([query, mode, () => props.metricFilter], hideTooltip);
</script>
<style scoped>
.conversation-list__title {
  margin-block: var(--space-6) var(--space-4);
}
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
  padding: 0;
  list-style: none;
}
.conversation-list__cards {
  --masonry-columns: max(
    1,
    round(
      down,
      (100cqi + var(--masonry-gap)) /
        (var(--masonry-min-width) + var(--masonry-gap))
    )
  );
  display: grid;
  grid-template-columns: repeat(
    auto-fit,
    minmax(min(100%, var(--masonry-min-width)), 1fr)
  );
  grid-auto-flow: row;
  row-gap: var(--masonry-gap);
  column-gap: var(--masonry-gap);
  margin: 0;
  padding: 0;
  list-style: none;
}
.conversation-list__cards[data-masonry-ready] {
  grid-auto-rows: 1px;
  row-gap: 0;
}
.conversation-list__item {
  align-self: start;
  min-inline-size: 0;
}
@supports (
  grid-column: calc(mod(sibling-index(), round(down, 1px / 1px)) + 1)
) {
  .conversation-list__item {
    grid-column: calc(mod(sibling-index() - 1, var(--masonry-columns)) + 1);
  }
}
.conversation-list__cards[data-masonry-ready] > .conversation-list__item {
  grid-row-start: attr(data-masonry-row type(<integer>), auto);
  grid-row-end: span attr(data-masonry-span type(<integer>), 1);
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
  --masonry-min-width: 40rem;
  --masonry-gap: 1.25rem;
  container-type: inline-size;
  margin: 1.875rem 0 2.75rem;
}
.conversation-list__group-heading {
  display: flex;
  align-items: baseline;
  gap: var(--space-3);
  margin-block-end: var(--space-4);
  flex-wrap: wrap;
}
.conversation-list__group-toggle {
  min-inline-size: 2rem;
  min-block-size: 2rem;
}
.conversation-list__group-title {
  display: flex;
  align-items: center;
  gap: var(--space-1);
  font: 600 1.125rem/1.4 var(--font-sans, system-ui);
}
.conversation-list__group-icon {
  flex-shrink: 0;
  inline-size: 1.25rem;
  block-size: 1.25rem;
  margin-inline-end: var(--space-1);
}
.conversation-list__group-link {
  color: inherit;
  text-decoration: none;
}
</style>
