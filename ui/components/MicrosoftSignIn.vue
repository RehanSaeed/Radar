<template>
  <section class="microsoft-sign-in" aria-label="Microsoft sign-in">
    <div class="microsoft-sign-in__controls">
      <button
        v-if="showSignIn"
        class="microsoft-sign-in__button"
        type="button"
        :disabled="signInDisabled"
        aria-describedby="microsoft-sign-in-description"
        @click="begin"
      >
        Sign in to Microsoft
      </button>
      <a
        v-if="authorizationUrl"
        class="microsoft-sign-in__link"
        :href="authorizationUrl"
        target="_blank"
        rel="noopener noreferrer"
        >Continue to Microsoft (opens in a new tab)</a
      >
      <button
        v-if="pending"
        class="microsoft-sign-in__button"
        type="button"
        :disabled="busy"
        @click="cancel"
      >
        Cancel sign-in
      </button>
      <button
        v-if="signedIn"
        class="microsoft-sign-in__button"
        type="button"
        :disabled="busy"
        @click="signOut"
      >
        Sign out of Radar's Microsoft connection
      </button>
    </div>
    <p
      id="microsoft-sign-in-description"
      class="microsoft-sign-in__description"
      role="status"
    >
      {{ status.message }}
    </p>
    <p class="microsoft-sign-in__description">
      This connection is separate from Azure DevOps MCP. Signing in here does
      not reconnect a disconnected MCP server. Personal Microsoft accounts are
      not supported; organization consent and access policies still apply.
    </p>
    <p v-if="error" class="microsoft-sign-in__error" role="alert">
      {{ error }}
    </p>
  </section>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { z } from "zod";
import { errorMessage, request } from "../client";

const emit = defineEmits<{
  /** Requests refreshing evidence after a Microsoft identity change. */
  changed: [];
}>();
const statusSchema = z.object({
  state: z.enum(["disabled", "signedOut", "pending", "signedIn"]),
  message: z.string(),
});
const authorizationSchema = z.object({
  authorizationUrl: z.url().refine((value) => {
    const url = new URL(value);
    return (
      url.protocol === "https:" && url.hostname === "login.microsoftonline.com"
    );
  }),
});
const status = ref<z.infer<typeof statusSchema>>({
  state: "disabled",
  message: "Checking Microsoft sign-in availability.",
});
const error = ref("");
const busy = ref(false);
const authorizationUrl = ref("");
const pending = computed(() => status.value.state === "pending");
const signedIn = computed(() => status.value.state === "signedIn");
const showSignIn = computed(() => !pending.value && !signedIn.value);
const signInDisabled = computed(
  () => busy.value || status.value.state !== "signedOut",
);
let timer: ReturnType<typeof setTimeout> | undefined;
let disposed = false;
const update = async () => {
  const previous = status.value.state;
  status.value = await request("/identity", statusSchema);
  if (!pending.value) authorizationUrl.value = "";
  if (previous === "pending" && signedIn.value) emit("changed");
  if (pending.value && !disposed)
    timer = setTimeout(() => {
      void observe();
    }, 1500);
};
const observe = async () => {
  try {
    await update();
  } catch (failure) {
    error.value = errorMessage(failure);
  }
};
const operate = async (action: () => Promise<void>) => {
  if (busy.value) return;
  busy.value = true;
  error.value = "";
  clearTimeout(timer);
  try {
    await action();
  } catch (failure) {
    error.value = errorMessage(failure);
  } finally {
    busy.value = false;
  }
};
const begin = () =>
  operate(async () => {
    const result = await request(
      "/identity/begin",
      authorizationSchema,
      "POST",
    );
    authorizationUrl.value = result.authorizationUrl;
    await update();
  });
const cancel = () =>
  operate(async () => {
    status.value = await request("/identity/cancel", statusSchema, "POST");
    authorizationUrl.value = "";
  });
const signOut = () =>
  operate(async () => {
    status.value = await request("/identity/sign-out", statusSchema, "POST");
    emit("changed");
  });
onMounted(() => {
  void observe();
});
onUnmounted(() => {
  disposed = true;
  clearTimeout(timer);
});
</script>
<style scoped>
.microsoft-sign-in {
  padding: var(--space-3) var(--space-5);
  border-block-end: 1px solid var(--line);
}
.microsoft-sign-in__controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-3);
}
.microsoft-sign-in__button,
.microsoft-sign-in__link {
  min-block-size: 2.75rem;
  padding: var(--space-2) var(--space-3);
  color: inherit;
}
.microsoft-sign-in__button {
  border: 1px solid var(--line);
  border-radius: 0.4375rem;
  background: var(--surface);
  font: inherit;
}
.microsoft-sign-in__button:disabled {
  cursor: not-allowed;
}
.microsoft-sign-in__description,
.microsoft-sign-in__error {
  margin-block: var(--space-2);
  font-size: 0.875rem;
}
.microsoft-sign-in__error {
  font-weight: 600;
}
</style>
