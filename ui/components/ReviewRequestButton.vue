<script setup lang="ts">
import { computed, nextTick, ref, useId, watch } from "vue";
import { z } from "zod";
import { errorMessage, request } from "../client";
import type { Row } from "../contracts";

type Reviewer = {
  /** GitHub login verified against the repository. */
  login: string;
  /** Stable GitHub account ID. */
  id: number;
};
type Revision = {
  /** PR URL displayed when opening the dialog. */
  url: string;
  /** Recorded PR head shown when opening the dialog. */
  head: string;
};
const props = defineProps<{
  /** Selected PR and its last recorded revision. */
  row: Row;
}>();
const id = useId();
const dialog = ref<HTMLDialogElement>();
const trigger = ref<HTMLButtonElement>();
const cancel = ref<HTMLButtonElement>();
const login = ref("");
const selected = ref<Reviewer>();
const result = ref("");
const busy = ref(false);
const finished = ref(false);
const reviewed = ref<Revision>();
const cancelLabel = computed(() => (finished.value ? "Close" : "Cancel"));
const available = computed(
  () =>
    props.row.scope?.provider === "github" &&
    !!props.row.scope.account &&
    !!props.row.head &&
    !props.row.stale &&
    props.row.status === "Active",
);
const input = () => ({
  url: reviewed.value?.url,
  expectedHead: reviewed.value?.head,
  login: login.value.trim(),
});
const open = () => {
  selected.value = undefined;
  result.value = "";
  finished.value = false;
  login.value = "";
  reviewed.value = { url: props.row.url, head: props.row.head || "" };
  dialog.value?.showModal();
  void nextTick(() => cancel.value?.focus());
};
const close = () => {
  if (!busy.value) dialog.value?.close();
};
const cancelEvent = (event: Event) => {
  if (busy.value) event.preventDefault();
};
const lookup = async () => {
  if (busy.value || finished.value) return;
  selected.value = undefined;
  busy.value = true;
  result.value = "Checking the selected account and reviewer...";
  try {
    selected.value = await request(
      "/reviewer-lookup",
      z.object({ login: z.string(), id: z.number().int().positive() }),
      "POST",
      input(),
    );
    result.value =
      "Review the identity and notification below before confirming.";
  } catch (error) {
    result.value = errorMessage(error);
  } finally {
    busy.value = false;
  }
};
const submit = async () => {
  if (!selected.value || busy.value || finished.value) return;
  const revision = reviewed.value;
  if (
    !revision ||
    props.row.url !== revision.url ||
    props.row.head !== revision.head
  ) {
    result.value =
      "The selected PR changed. Close this dialog and review it again.";
    finished.value = true;
    return;
  }
  busy.value = true;
  result.value = "Requesting review through GitHub...";
  try {
    const receipt = await request(
      "/request-review",
      z.object({ verified: z.literal(true), login: z.string() }),
      "POST",
      {
        ...input(),
        reviewerId: selected.value.id,
        requestId: crypto.randomUUID(),
      },
    );
    result.value = `GitHub confirmed the review request for @${receipt.login}. This does not mean the review is complete.`;
  } catch (error) {
    result.value =
      errorMessage(error) +
      " No automatic retry will be made. Check GitHub before another attempt.";
  } finally {
    busy.value = false;
    finished.value = true;
  }
};
watch(
  () => [props.row.url, props.row.head],
  () => {
    if (dialog.value?.open && !busy.value) dialog.value.close();
  },
);
</script>
<template>
  <div class="review-request">
    <button v-if="available" ref="trigger" type="button" @click="open">
      Request human review
    </button>
    <p v-else class="review-request__unavailable">
      Human review requests are unavailable for this PR. Use the provider's PR
      page.
    </p>
    <dialog
      ref="dialog"
      :aria-labelledby="id + '-title'"
      :aria-describedby="id + '-description'"
      @cancel="cancelEvent"
      @close="trigger?.focus()"
    >
      <h2 :id="id + '-title'">Request a human review</h2>
      <p :id="id + '-description'">
        PR #{{ row.id }} · {{ row.title }}. GitHub account:
        {{ row.scope?.account }}. GitHub will notify the selected account.
        Confirm that it belongs to a person; GitHub user accounts can also
        represent automation. GitHub may reject requests if the connection lacks
        permission.
      </p>
      <form v-if="!selected && !finished" @submit.prevent="lookup">
        <label :for="id + '-login'">
          GitHub username
          <input
            :id="id + '-login'"
            v-model="login"
            required
            :disabled="busy"
          />
        </label>
        <button type="submit" :disabled="busy">Find reviewer</button>
      </form>
      <p v-if="selected">Selected reviewer: @{{ selected.login }}</p>
      <p role="status">{{ result }}</p>
      <div class="review-request__actions">
        <button ref="cancel" type="button" :disabled="busy" @click="close">
          {{ cancelLabel }}
        </button>
        <button
          v-if="selected && !finished"
          type="button"
          :disabled="busy"
          @click="submit"
        >
          Request review
        </button>
      </div>
    </dialog>
  </div>
</template>
<style scoped>
.review-request {
  padding: 0 var(--card-inset, 1.375rem) var(--space-4);
}
.review-request__unavailable {
  margin: 0;
  color: var(--gray);
  font-size: var(--card-detail-size, 0.75rem);
}
.review-request__actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: var(--space-3);
}
</style>
