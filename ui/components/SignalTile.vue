<script setup lang="ts">
import { computed } from "vue";
import { reviewApprovalText } from "../../.github/extensions/scheduling-work/model.mjs";
import type { Chat, Color, Row, Signal, Snapshot, Tooltip } from "../contracts";
import { evidenceSource, statusClass } from "../presentation";
import { vTooltip } from "../tooltip";
import { useActions } from "../actions";
import PersonAvatar from "./PersonAvatar.vue";
import SafeLink from "./SafeLink.vue";
import SignalIcon from "./SignalIcon.vue";
import FixButton from "./FixButton.vue";
import ValueBar from "./ValueBar.vue";
const props = defineProps<{
  /** Verified pull request record being rendered. */
  row: Row;
  /** Readiness check key from the validated API contract. */
  signal: Signal;
  /** Human-readable accessible label for the control or observation. */
  label: string;
  /** Discovered conversation associated with this work. */
  chat: Chat;
  /** Stable parent identifier used to keep control IDs unique. */
  cardId: string;
  /** Latest validated dashboard snapshot. */
  state: Snapshot;
}>();
const actions = useActions();
const check = computed(() => props.row.checks[props.signal]);
const people = computed(() =>
  props.signal === "comments"
    ? props.row.commentAuthors || []
    : ["reviewers", "requested"].includes(props.signal)
      ? props.row.evidence?.reviewers || props.row.reviewers || []
      : [],
);
const status = computed(() => {
  if (check.value.color !== "gray") {
    if (props.signal === "reviewers" && props.row.evidence?.reviewers)
      return reviewApprovalText(props.row.evidence.reviewers);
    if (props.signal === "comments" && props.row.commentAuthors) {
      const count = props.row.commentAuthors.reduce(
        (sum, person) => sum + (person.count || 0),
        0,
      );
      return String(count) + " active comment" + (count === 1 ? "" : "s");
    }
  }
  return check.value.text;
});
const tip = computed<Tooltip>(() => {
  const observed = check.value.observedAt || props.row.observedAt;
  const fields: Tooltip["fields"] = [
    ["Status", check.value.text, check.value.color],
    ["Pull request", "#" + String(props.row.id)],
  ];
  if (observed) fields.push(["Observed", new Date(observed).toLocaleString()]);
  if (["reviewers", "requested"].includes(props.signal) && people.value.length)
    fields.push(
      ["Assigned", people.value.length],
      ["Required", people.value.filter((person) => person.required).length],
    );
  const entries: Tooltip["entries"] = people.value.map((person) => ({
    label: person.name,
    person,
    color: props.signal === "comments" ? "red" : person.color || "gray",
    detail:
      props.signal === "comments"
        ? String(person.count ?? "Unknown") + " active-thread comments"
        : (person.required ? "Required" : "Optional") +
          " · " +
          (person.verdict || "Review state not available"),
  }));
  if (props.signal === "build")
    entries.push(
      ...(props.row.evidence?.builds || []).map((build) => ({
        label: build.status,
        color: build.color,
        detail: build.name + " #" + String(build.id),
        url: build.url,
      })),
    );
  const note =
    props.signal === "requested"
      ? "Assigned means reviewers were added to a non-draft PR. It does not mean they have started reviewing or approved the latest iteration."
      : props.signal === "reviewers"
        ? "Colours count explicitly required reviewers: green when all approved, yellow when one remains, red when two or more remain or a reviewer requests changes. This is not an all-policies verdict."
        : "";
  return {
    source: "PR #" + String(props.row.id),
    title: props.label,
    fields,
    entries,
    note: [check.value.detail, note].filter(Boolean).join(" "),
    url: check.value.url || props.row.url,
  };
});
const parts = computed<
  {
    /** Semantic recorded status; unknown is distinct from passing. */
    color: Color;
    /** Recorded count, not an estimated completion percentage. */
    count: number;
    /** Human-readable accessible label for the control or observation. */
    label: string;
  }[]
>(() => {
  if (["reviewers", "requested"].includes(props.signal))
    return (["green", "red", "amber", "gray"] as const).map((color) => ({
      color,
      count: people.value.filter((person) => person.color === color).length,
      label: {
        green: "approved",
        red: "changes requested",
        amber: "pending",
        gray: "unknown",
      }[color],
    }));
  if (props.signal === "comments")
    return people.value.map((person, i) => ({
      color: i % 2 ? "amber" : "red",
      count: person.count || 0,
      label: person.name,
    }));
  if (props.signal === "build")
    return (["green", "amber", "red", "gray"] as const).map((color) => ({
      color,
      count:
        props.row.evidence?.builds?.filter((build) => build.color === color)
          .length || 0,
      label: {
        green: "passed",
        amber: "running",
        red: "unsuccessful",
        gray: "unknown",
      }[color],
    }));
  return [];
});
const total = computed(() =>
  parts.value.reduce((sum, part) => sum + part.count, 0),
);
const facesClass = computed(() =>
  props.signal === "comments"
    ? "signal-tile__comment-faces"
    : "signal-tile__reviewed",
);
const faces = computed(() => {
  const values =
    props.signal === "reviewers"
      ? props.row.reviewers || []
      : props.row.commentAuthors || [];
  return values.map((person) => ({
    person,
    classes: [
      props.signal === "comments"
        ? "signal-tile__comment-face"
        : "signal-tile__reviewed-person",
      statusClass(person.color),
    ],
    size:
      props.signal === "comments" ? ("comment" as const) : ("review" as const),
    label:
      person.name +
      " — " +
      (props.signal === "comments"
        ? String(person.count ?? "Unknown") + " active-thread comments"
        : person.verdict || "Review state unavailable"),
  }));
});
const visibleParts = computed(() => parts.value.filter((part) => part.count));
const partsLabel = computed(() =>
  visibleParts.value
    .map((part) => String(part.count) + " " + part.label)
    .join(", "),
);
const assignedLabel = computed(() =>
  people.value.length
    ? String(people.value.length) +
      " assigned · " +
      String(people.value.filter((person) => person.required).length) +
      " required"
    : "No assigned-reviewer detail available",
);
const threadsLabel = computed(() =>
  props.row.evidence?.threads?.other
    ? String(props.row.evidence.threads.other) + " other threads"
    : "No other threads",
);
const autoLabel = computed(
  () =>
    (check.value.text === "On"
      ? "Turn off auto-complete"
      : "Turn on auto-complete") +
    " for PR #" +
    String(props.row.id),
);
const autoDisabled = computed(
  () =>
    actions.busy ||
    props.row.stale ||
    check.value.stale ||
    !props.row.head ||
    props.row.status.toLowerCase() !== "active",
);
</script>
<template>
  <section
    class="signal-tile"
    :class="[
      statusClass(check.color),
      {
        'signal-tile--has-control':
          signal === 'build' || signal === 'autocomplete',
      },
    ]"
    :data-signal="signal"
    :aria-label="label"
  >
    <details class="signal-tile__details">
      <summary
        :id="cardId + '-' + signal"
        v-tooltip="tip"
        class="signal-tile__summary"
      >
        <span class="signal-tile__label"
          ><SignalIcon :kind="signal" /><span>{{ label }}</span></span
        >
        <span class="signal-tile__status"
          ><i class="radar-status__dot" aria-hidden="true"></i
          ><span
            >{{ status
            }}<sup
              ><SafeLink
                class="signal-tile__link"
                :href="evidenceSource(row, signal, state)"
                :aria-label="'Open evidence source for ' + label"
                >↗</SafeLink
              ></sup
            ></span
          ></span
        >
        <span
          v-if="signal === 'reviewers' || signal === 'comments'"
          :class="facesClass"
        >
          <span
            v-for="(face, index) in faces"
            :key="index"
            :class="face.classes"
            tabindex="0"
            :aria-label="face.label"
          >
            <PersonAvatar :person="face.person" :size="face.size" /><b
              v-if="signal === 'comments'"
              class="signal-tile__count"
              >{{ face.person.count }}</b
            >
          </span>
        </span>
        <span v-if="total" class="signal-tile__mini">
          <span role="img" :aria-label="partsLabel"
            ><ValueBar class="mini-track" :parts="visibleParts"
          /></span>
          <span v-if="signal !== 'comments'" class="signal-tile__mini-labels"
            ><span v-for="part in visibleParts" :key="part.label"
              >{{ part.count }} {{ part.label }}</span
            ></span
          >
        </span>
        <span v-if="signal === 'requested'" class="signal-tile__mini">{{
          assignedLabel
        }}</span>
        <span
          v-if="signal === 'comments' && row.evidence?.threads"
          class="signal-tile__mini"
          >{{ threadsLabel }}</span
        >
        <span
          v-if="
            signal === 'screenshots' &&
            Number.isFinite(row.evidence?.screenshotCount)
          "
          class="signal-tile__mini"
          >{{ row.evidence?.screenshotCount }} image references</span
        >
        <span
          v-if="signal === 'autocomplete' && row.evidence?.autoCompleteBy"
          class="signal-tile__mini"
          >Enabled by {{ row.evidence.autoCompleteBy }}</span
        >
      </summary>
      <div class="signal-tile__evidence">
        <p v-if="signal !== 'reviewers'">{{ check.detail }}</p>
        <SafeLink v-if="check.url" class="signal-tile__link" :href="check.url"
          >Open evidence source</SafeLink
        >
        <template v-if="signal === 'build'">
          <ul
            v-if="row.evidence?.builds?.length"
            class="signal-tile__pipeline-list"
          >
            <li
              v-for="build in row.evidence.builds"
              :key="build.id"
              class="signal-tile__item"
              :class="statusClass(build.color)"
            >
              <i class="radar-status__dot" aria-hidden="true"></i
              ><SafeLink class="signal-tile__link" :href="build.url"
                >{{ build.name }} · {{ build.status }} #{{ build.id }}</SafeLink
              >
            </li>
          </ul>
          <SafeLink class="signal-tile__link" :href="row.url + '?_a=policies'"
            >Check expiry / restart validation in ADO</SafeLink
          >
        </template>
      </div>
    </details>
    <FixButton
      v-if="signal === 'build'"
      :row="row"
      :chat="chat"
      :state="state"
      :card-id="cardId"
      kind="build"
    />
    <button
      v-if="signal === 'autocomplete'"
      :id="cardId + '-toggle'"
      class="signal-tile__toggle"
      type="button"
      :aria-label="autoLabel"
      :aria-pressed="check.text === 'On'"
      :disabled="!!autoDisabled"
      @click="
        actions.autocomplete(row, $event.currentTarget as HTMLButtonElement)
      "
    >
      <SignalIcon kind="power" />
    </button>
  </section>
</template>
<style scoped>
.signal-tile {
  padding: var(--space-4);
  background: color-mix(in srgb, var(--status) 17%, var(--canvas-background));
  min-inline-size: 0;
}
.signal-tile {
  display: flex;
  flex-direction: column;
  position: relative;
}
.signal-tile .signal-tile__details {
  flex: 1;
}
.signal-tile.signal-tile--has-control .signal-tile__label {
  padding-inline-end: 1.875rem;
}
.signal-tile__toggle {
  position: absolute;
  inset-block-start: 0.625rem;
  inset-inline-end: 0.625rem;
  inline-size: 1.75rem;
  block-size: 1.75rem;
  display: grid;
  place-items: center;
  padding: var(--space-1);
  background: transparent;
  border-color: transparent;
  border-radius: 0.3125rem;
  --signal-icon-size: 1.0625rem;
}
.signal-tile__toggle:hover:not(:disabled) {
  background: var(--canvas-background);
  border-color: var(--line);
}
.signal-tile__mini {
  margin-block-start: var(--space-3);
  font-size: 0.6875rem;
  color: var(--text-color-muted, #59636e);
}
.signal-tile__mini-labels {
  display: flex;
  gap: 0.5625rem;
  flex-wrap: wrap;
  line-height: 1.6;
}
.signal-tile__pipeline-list {
  display: grid;
  gap: 0.375rem;
  padding: 0;
  margin: 0.625rem 0 0;
  list-style: none;
  font-size: 0.6875rem;
}
.signal-tile__pipeline-list .signal-tile__item {
  display: flex;
  gap: 0.375rem;
  align-items: baseline;
}
.signal-tile__pipeline-list .signal-tile__link {
  overflow-wrap: anywhere;
}
.signal-tile__pipeline-list .radar-status__dot {
  inline-size: 0.4375rem;
  block-size: 0.4375rem;
  flex-basis: 0.4375rem;
  margin-inline-end: 0;
}
.signal-tile .signal-tile__summary {
  cursor: pointer;
  list-style: none;
  display: block;
}
.signal-tile .signal-tile__summary::-webkit-details-marker {
  display: none;
}
.signal-tile__label {
  display: flex;
  align-items: center;
  gap: 0.4375rem;
  font-size: 0.75rem;
  margin-block-end: var(--space-2);
}
.signal-tile__status {
  display: flex;
  align-items: center;
  font-size: 0.875rem;
  font-weight: 600;
}
.signal-tile__evidence {
  font-size: 0.75rem;
  color: var(--gray);
  white-space: pre-wrap;
  margin: 0.625rem 0 0.1875rem;
  overflow-wrap: anywhere;
}
.signal-tile__evidence .signal-tile__link {
  display: block;
  margin-block-start: var(--space-2);
}
.signal-tile__reviewed {
  display: flex;
  flex-wrap: wrap;
  gap: 0.4375rem;
  margin-block-start: 0.625rem;
}
.signal-tile__reviewed-person {
  display: inline-flex;
  align-items: center;
  gap: 0.3125rem;
  font-size: 0.6875rem;
}
.signal-tile__comment-faces {
  display: flex;
  flex-wrap: wrap;
  gap: 0.6875rem;
  margin-block-start: var(--space-3);
}
.signal-tile__comment-face {
  position: relative;
  display: inline-flex;
}
.signal-tile__comment-face .signal-tile__count {
  position: absolute;
  inset-inline-end: -0.3125rem;
  inset-block-end: -0.1875rem;
  min-inline-size: 1.0625rem;
  padding: 0 var(--space-1);
  background: var(--canvas-background);
  color: var(--canvas-text);
  border: 1px solid var(--line);
  border-radius: 0.5625rem;
  font-size: 0.625rem;
  line-height: 1rem;
  text-align: center;
}
</style>
