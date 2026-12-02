<template>
  <dialog
    ref="dialog"
    :aria-labelledby="titleId"
    :aria-describedby="descriptionId"
    @cancel="cancelEvent"
    @close="actions.close"
  >
    <template v-if="actions.dialog">
      <h2 :id="titleId">{{ actions.dialog.title }}</h2>
      <p :id="descriptionId">{{ actions.dialog.description }}</p>
      <label
        v-if="actions.dialog.mergeMethod"
        class="confirmation-dialog__merge-method"
        :for="mergeMethodId"
      >
        Merge method
        <select
          :id="mergeMethodId"
          v-model="actions.dialog.mergeMethod"
          :disabled="actions.busy || actions.dialog.finished"
        >
          <option value="merge">Create a merge commit</option>
          <option value="squash">Squash and merge</option>
          <option value="rebase">Rebase and merge</option>
        </select>
      </label>
      <ul
        v-if="actions.dialog.items"
        class="confirmation-dialog__estimate-items"
      >
        <li v-for="item in actions.dialog.items" :key="item.url || item.id">
          <SafeLink :href="item.url"
            >#{{ item.id }} ·
            {{ item.title || "Metadata unavailable" }}</SafeLink
          >
        </li>
      </ul>
      <details v-if="actions.dialog.prompt">
        <summary>Request text</summary>
        <pre class="confirmation-dialog__estimate-prompt">{{
          actions.dialog.prompt
        }}</pre>
      </details>
      <p role="status">{{ actions.dialog.result }}</p>
      <div class="confirmation-dialog__dialog-actions">
        <button
          ref="cancel"
          type="button"
          :disabled="actions.busy"
          @click="dialog?.close()"
        >
          {{ cancelLabel }}
        </button>
        <button
          v-if="!actions.dialog.finished"
          class="confirmation-dialog__primary"
          :class="{
            'confirmation-dialog__primary--ado':
              actions.dialog.provider === 'azure-devops',
          }"
          type="button"
          :disabled="actions.busy"
          @click="actions.confirm"
        >
          {{ actions.dialog.confirmLabel }}
        </button>
      </div>
    </template>
  </dialog>
</template>
<script setup lang="ts">
import { computed, onMounted, ref, useId } from "vue";
import { useActions } from "../actions";
const actions = useActions();
const dialog = ref<HTMLDialogElement>();
const cancel = ref<HTMLButtonElement>();
const id = useId();
const titleId = id + "-title";
const descriptionId = id + "-description";
const mergeMethodId = id + "-merge-method";
const cancelLabel = computed(() =>
  actions.dialog?.finished ? "Close" : "Cancel",
);
onMounted(() => {
  dialog.value?.showModal();
  cancel.value?.focus();
});
const cancelEvent = (event: Event) => {
  if (actions.busy) event.preventDefault();
};
</script>
<style scoped>
.confirmation-dialog__merge-method {
  display: grid;
  gap: var(--space-2);
}
.confirmation-dialog__estimate-items {
  max-block-size: 10rem;
  overflow: auto;
  padding-inline-start: 1.375rem;
  font-size: 0.75rem;
}
.confirmation-dialog__estimate-prompt {
  max-block-size: 12.5rem;
  overflow: auto;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  font-size: 0.6875rem;
}
.confirmation-dialog__dialog-actions {
  display: flex;
  gap: var(--space-3);
  justify-content: flex-end;
  margin-block-start: 1.25rem;
}
.confirmation-dialog__primary {
  background: #1f883d;
  color: #fff;
  border-color: #1f883d;
}
.confirmation-dialog__primary--ado {
  background: var(--ado-action-background);
  border-color: var(--ado-action-background);
  color: var(--ado-action-text);
  border-radius: 0.125rem;
}
</style>
