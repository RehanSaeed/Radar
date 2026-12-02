<template>
  <div class="copy-pr-link">
    <ActionButton
      :id="id + '-copy-pr-link'"
      label="Copy PR link"
      kind="copy"
      inline
      :reason="reason"
      :tip="tip"
      @activate="copy"
    />
    <span
      class="copy-pr-link__feedback"
      :class="{ 'copy-pr-link__feedback--error': failed }"
      role="status"
      >{{ feedback }}</span
    >
  </div>
</template>
<script setup lang="ts">
import { computed, ref, useId } from "vue";
import type { Tooltip } from "../contracts";
import { errorMessage } from "../client";
const props = defineProps<{
  /** Exact recorded URL of the selected pull request, never a conversation URL. */
  url?: string | null;
}>();
const id = useId();
const pending = ref(false);
const feedback = ref("");
const failed = ref(false);
const reason = computed(() =>
  !props.url
    ? "No PR URL is available."
    : !window.isSecureContext ||
        typeof navigator.clipboard === "undefined" ||
        typeof navigator.clipboard.writeText !== "function"
      ? "Clipboard access is unavailable in this canvas or browser. Copy the PR link manually."
      : pending.value
        ? "Copying PR link..."
        : "",
);
const tip = computed<Tooltip>(() => ({
  source: "PR action",
  title: "Copy PR link",
  fields: [["Clipboard", reason.value || "Copy the selected PR's exact URL"]],
  note: "Requires clipboard permission in this canvas or browser. If denied, allow clipboard access and retry, or copy the PR link manually.",
}));
const copy = async () => {
  if (reason.value || !props.url) return;
  pending.value = true;
  failed.value = false;
  feedback.value = "Copying PR link...";
  try {
    await navigator.clipboard.writeText(props.url);
    feedback.value = "PR link copied.";
  } catch (error) {
    failed.value = true;
    feedback.value =
      "Could not copy PR link: " +
      errorMessage(error) +
      " Allow clipboard access and retry, or copy the PR link manually.";
  } finally {
    pending.value = false;
  }
};
</script>
<style scoped>
.copy-pr-link {
  display: flex;
  flex: none;
  align-items: center;
  margin-inline-start: auto;
  max-inline-size: 100%;
}
.copy-pr-link__feedback {
  max-inline-size: 15rem;
  font-size: var(--card-detail-size, 0.75rem);
  overflow-wrap: anywhere;
}
.copy-pr-link__feedback:not(:empty) {
  margin-inline-start: var(--space-1);
}
.copy-pr-link__feedback--error {
  color: var(--red);
}
@media (forced-colors: active) {
  .copy-pr-link__feedback--error {
    color: CanvasText;
  }
}
</style>
