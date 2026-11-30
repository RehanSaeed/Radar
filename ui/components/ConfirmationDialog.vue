<script setup lang="ts">
import { onMounted, ref } from "vue";
import { useActions } from "../actions";
import SafeLink from "./SafeLink.vue";
const actions = useActions();
const dialog = ref<HTMLDialogElement>();
const cancel = ref<HTMLButtonElement>();
onMounted(() => {
  dialog.value?.showModal();
  cancel.value?.focus();
});
function cancelEvent(event: Event) {
  if (actions.busy) event.preventDefault();
}
</script>
<template>
  <dialog
    ref="dialog"
    aria-labelledby="confirmationTitle"
    aria-describedby="confirmationDescription"
    @cancel="cancelEvent"
    @close="actions.close"
  >
    <template v-if="actions.dialog">
      <h2 id="confirmationTitle">{{ actions.dialog.title }}</h2>
      <p id="confirmationDescription">{{ actions.dialog.description }}</p>
      <ul v-if="actions.dialog.items" class="estimate-items">
        <li v-for="item in actions.dialog.items" :key="item.url || item.id">
          <SafeLink :href="item.url"
            >#{{ item.id }} ·
            {{ item.title || "Metadata unavailable" }}</SafeLink
          >
        </li>
      </ul>
      <details v-if="actions.dialog.prompt">
        <summary>Request text</summary>
        <pre class="estimate-prompt">{{ actions.dialog.prompt }}</pre>
      </details>
      <p role="status">{{ actions.dialog.result }}</p>
      <div class="dialog-actions">
        <button
          ref="cancel"
          type="button"
          :disabled="actions.busy"
          @click="dialog?.close()"
        >
          {{ actions.dialog.finished ? "Close" : "Cancel" }}
        </button>
        <button
          v-if="!actions.dialog.finished"
          class="primary"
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
