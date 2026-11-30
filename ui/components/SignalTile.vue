<script setup lang="ts">
import { computed } from "vue";
import { reviewApprovalText } from "../../.github/extensions/scheduling-work/model.mjs";
import type { Chat, Row, Signal, Snapshot, Tooltip } from "../contracts";
import { evidenceSource } from "../presentation";
import { vTooltip } from "../tooltip";
import { useActions } from "../actions";
import Avatar from "./Avatar.vue";
import SafeLink from "./SafeLink.vue";
import SignalIcon from "./SignalIcon.vue";
import FixButton from "./FixButton.vue";
const props = defineProps<{
  row: Row;
  signal: Signal;
  label: string;
  chat: Chat;
  cardId: string;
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
      return count + " active comment" + (count === 1 ? "" : "s");
    }
  }
  return check.value.text;
});
const tip = computed<Tooltip>(() => {
  const observed = check.value.observedAt || props.row.observedAt;
  const fields: Tooltip["fields"] = [
    ["Status", check.value.text, check.value.color],
    ["Pull request", "#" + props.row.id],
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
        ? person.count + " active-thread comments"
        : (person.required ? "Required" : "Optional") +
          " · " +
          (person.verdict || "Review state not available"),
  }));
  if (props.signal === "build")
    entries.push(
      ...(props.row.evidence?.builds || []).map((build) => ({
        label: build.status,
        color: build.color,
        detail: build.name + " #" + build.id,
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
    source: "PR #" + props.row.id,
    title: props.label,
    fields,
    entries,
    note: [check.value.detail, note].filter(Boolean).join(" "),
    url: check.value.url || props.row.url,
  };
});
const parts = computed(() => {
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
    class="check"
    :class="[
      check.color,
      { 'has-control': signal === 'build' || signal === 'autocomplete' },
    ]"
    :data-signal="signal"
    :aria-label="label"
  >
    <details>
      <summary :id="cardId + '-' + signal" v-tooltip="tip">
        <span class="check-label"
          ><SignalIcon :kind="signal" /><span>{{ label }}</span></span
        >
        <span class="check-status"
          ><i class="dot" aria-hidden="true"></i
          ><span
            >{{ status
            }}<sup
              ><SafeLink
                :href="evidenceSource(row, signal, state)"
                :aria-label="'Open evidence source for ' + label"
                >↗</SafeLink
              ></sup
            ></span
          ></span
        >
        <span
          v-if="signal === 'reviewers' || signal === 'comments'"
          :class="signal === 'comments' ? 'comment-faces' : 'reviewed'"
        >
          <span
            v-for="(person, index) in signal === 'reviewers'
              ? row.reviewers || []
              : row.commentAuthors || []"
            :key="index"
            :class="[
              signal === 'comments' ? 'comment-face' : 'reviewed-person',
              person.color,
            ]"
            tabindex="0"
            :aria-label="
              person.name +
              ' — ' +
              (signal === 'comments'
                ? person.count + ' active-thread comments'
                : person.verdict)
            "
          >
            <Avatar :person="person" /><b v-if="signal === 'comments'">{{
              person.count
            }}</b>
          </span>
        </span>
        <span v-if="total" class="mini">
          <span
            class="mini-track"
            role="img"
            :aria-label="
              parts
                .filter((part) => part.count)
                .map((part) => part.count + ' ' + part.label)
                .join(', ')
            "
            ><span
              v-for="part in parts.filter((part) => part.count)"
              :key="part.label"
              :class="part.color"
              :style="{ width: (part.count / total) * 100 + '%' }"
            ></span
          ></span>
          <span v-if="signal !== 'comments'" class="mini-labels"
            ><span
              v-for="part in parts.filter((part) => part.count)"
              :key="part.label"
              >{{ part.count }} {{ part.label }}</span
            ></span
          >
        </span>
        <span v-if="signal === 'requested'" class="mini">{{
          people.length
            ? people.length +
              " assigned · " +
              people.filter((person) => person.required).length +
              " required"
            : "No assigned-reviewer detail available"
        }}</span>
        <span
          v-if="signal === 'comments' && row.evidence?.threads"
          class="mini"
          >{{
            row.evidence.threads.other
              ? row.evidence.threads.other + " other threads"
              : "No other threads"
          }}</span
        >
        <span
          v-if="
            signal === 'screenshots' &&
            Number.isFinite(row.evidence?.screenshotCount)
          "
          class="mini"
          >{{ row.evidence?.screenshotCount }} image references</span
        >
        <span
          v-if="signal === 'autocomplete' && row.evidence?.autoCompleteBy"
          class="mini"
          >Enabled by {{ row.evidence.autoCompleteBy }}</span
        >
      </summary>
      <div class="evidence">
        <p v-if="signal !== 'reviewers'">{{ check.detail }}</p>
        <SafeLink v-if="check.url" :href="check.url"
          >Open evidence source</SafeLink
        >
        <template v-if="signal === 'build'">
          <ul v-if="row.evidence?.builds?.length" class="pipeline-list">
            <li
              v-for="build in row.evidence.builds"
              :key="build.id"
              :class="build.color"
            >
              <i class="dot" aria-hidden="true"></i
              ><SafeLink :href="build.url"
                >{{ build.name }} · {{ build.status }} #{{ build.id }}</SafeLink
              >
            </li>
          </ul>
          <SafeLink :href="row.url + '?_a=policies'"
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
      class="check-toggle"
      type="button"
      :aria-label="
        (check.text === 'On'
          ? 'Turn off auto-complete'
          : 'Turn on auto-complete') +
        ' for PR #' +
        row.id
      "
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
