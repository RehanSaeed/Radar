<template>
  <span v-if="showFaces" :class="facesClass">
    <span
      v-for="(face, index) in faces"
      :key="index"
      :class="face.classes"
      tabindex="0"
      :aria-label="face.label"
    >
      <PersonAvatar :person="face.person" :size="face.size" /><b
        v-if="signal === 'comments'"
        class="signal-breakdown__count"
        >{{ face.person.count }}</b
      >
    </span>
  </span>
  <span v-if="total" class="signal-breakdown__mini">
    <span role="img" :aria-label="partsLabel"
      ><ValueBar class="mini-track" :parts="visibleParts"
    /></span>
    <span v-if="signal !== 'comments'" class="signal-breakdown__mini-labels"
      ><span v-for="part in visibleParts" :key="part.label"
        >{{ part.count }} {{ part.label }}</span
      ></span
    >
  </span>
  <span v-if="signal === 'requested'" class="signal-breakdown__mini">{{
    assignedLabel
  }}</span>
  <span
    v-if="signal === 'comments' && row.evidence?.threads"
    class="signal-breakdown__mini"
    >{{ threadsLabel }}</span
  >
  <span
    v-if="
      signal === 'screenshots' && Number.isFinite(row.evidence?.screenshotCount)
    "
    class="signal-breakdown__mini"
    >{{ row.evidence?.screenshotCount }} image references</span
  >
  <span
    v-if="signal === 'autocomplete' && row.evidence?.autoCompleteBy"
    class="signal-breakdown__mini"
    >Enabled by {{ row.evidence.autoCompleteBy }}</span
  >
</template>
<script setup lang="ts">
import { computed } from "vue";
import type { Person, Row, Signal } from "../contracts";
import type { SignalPart } from "../signal-evidence";
import { statusClass } from "../presentation";
const props = defineProps<{
  /** PR evidence supplying recorded portraits and thread metadata. */
  row: Row;
  /** Signal selecting the appropriate evidence display. */
  signal: Signal;
  /** Assigned reviewers or comment authors used by this signal. */
  people: Person[];
  /** Recorded counts grouped for the mini evidence bar. */
  parts: SignalPart[];
}>();
const facesClass = computed(() =>
  props.signal === "comments"
    ? "signal-breakdown__comment-faces"
    : "signal-breakdown__reviewed",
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
        ? "signal-breakdown__comment-face"
        : "signal-breakdown__reviewed-person",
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
const showFaces = computed(
  () =>
    ["reviewers", "comments"].includes(props.signal) && faces.value.length > 0,
);
const visibleParts = computed(() => props.parts.filter((part) => part.count));
const total = computed(() =>
  props.parts.reduce((sum, part) => sum + part.count, 0),
);
const partsLabel = computed(() =>
  visibleParts.value
    .map((part) => String(part.count) + " " + part.label)
    .join(", "),
);
const assignedLabel = computed(() =>
  props.row.scope?.provider === "github"
    ? String(props.people.length) + " outstanding review requests"
    : props.people.length
      ? String(props.people.length) +
        " assigned · " +
        String(props.people.filter((person) => person.required).length) +
        " required"
      : "No assigned-reviewer detail available",
);
const threadsLabel = computed(() =>
  props.row.evidence?.threads?.other
    ? String(props.row.evidence.threads.other) + " other threads"
    : "No other threads",
);
</script>
<style scoped>
.signal-breakdown__mini {
  display: grid;
  gap: var(--space-1);
  font-size: var(--card-detail-size, 0.75rem);
  line-height: var(--card-line-height, 1.5);
  color: var(--text-color-muted, #59636e);
}
.signal-breakdown__mini-labels {
  display: flex;
  gap: var(--space-1) var(--space-2);
  flex-wrap: wrap;
}
.signal-breakdown__reviewed {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
.signal-breakdown__reviewed-person {
  display: inline-flex;
  align-items: center;
  gap: 0.3125rem;
  font-size: 0.6875rem;
}
.signal-breakdown__comment-faces {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  padding-block-end: var(--space-1);
}
.signal-breakdown__comment-face {
  position: relative;
  display: inline-flex;
}
.signal-breakdown__comment-face .signal-breakdown__count {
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
