<template>
  <div class="microsoft-sign-in" role="group" aria-label="Microsoft sign-in">
    <button
      v-if="showSignIn"
      v-tooltip="signInTip"
      class="microsoft-sign-in__primary"
      type="button"
      aria-label="Sign in to Microsoft"
      :aria-disabled="signInDisabled"
      @click="begin"
    >
      Sign in
    </button>
    <a
      v-if="authorizationUrl"
      v-tooltip="continueTip"
      class="microsoft-sign-in__primary"
      :href="authorizationUrl"
      target="_blank"
      rel="noopener noreferrer"
      >Continue to Microsoft<span class="u-visually-hidden">
        (opens in a new tab)</span
      ></a
    >
    <button
      v-if="pending"
      v-tooltip="pendingTip"
      class="microsoft-sign-in__secondary"
      type="button"
      :aria-disabled="busy"
      @click="cancel"
    >
      Cancel sign-in
    </button>
    <div v-if="signedIn" class="microsoft-sign-in__account">
      <button
        v-tooltip="accountTip"
        class="microsoft-sign-in__avatar"
        type="button"
        :aria-label="'Microsoft account: ' + person.name"
        @click="revealSignOut"
      >
        <PersonAvatar :person="person" />
      </button>
      <button
        ref="signOutButton"
        v-tooltip="signOutTip"
        class="microsoft-sign-in__primary microsoft-sign-in__sign-out"
        type="button"
        :aria-disabled="busy"
        @click="signOut"
      >
        Sign out
      </button>
    </div>
    <p class="u-visually-hidden" role="status">{{ status.message }}</p>
    <p v-if="error" class="microsoft-sign-in__error" role="alert">
      {{ error }}
    </p>
  </div>
</template>
<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from "vue";
import { z } from "zod";
import { errorMessage, request } from "../client";
import type { Person, Tooltip } from "../contracts";
import { vTooltip } from "../tooltip";

const emit = defineEmits<{
  /** Requests refreshing evidence after a Microsoft identity change. */
  changed: [];
}>();
const statusSchema = z.object({
  state: z.enum(["disabled", "signedOut", "pending", "signedIn"]),
  message: z.string(),
  account: z
    .object({
      name: z.string(),
      username: z.string().nullable(),
      avatarUrl: z.string(),
    })
    .nullish(),
});
const authorizationSchema = z.object({
  authorizationUrl: z.url().refine((value) => {
    const url = new URL(value);
    return (
      url.protocol === "https:" && url.hostname === "login.microsoftonline.com"
    );
  }),
  opened: z.boolean(),
  openError: z.string().optional(),
});
const status = ref<z.infer<typeof statusSchema>>({
  state: "disabled",
  message: "Checking Microsoft sign-in availability.",
});
const error = ref("");
const busy = ref(false);
const authorizationUrl = ref("");
const opened = ref(false);
const pending = computed(() => status.value.state === "pending");
const signedIn = computed(() => status.value.state === "signedIn");
const showSignIn = computed(() => !pending.value && !signedIn.value);
const signInDisabled = computed(
  () => busy.value || status.value.state !== "signedOut",
);
const signOutButton = ref<HTMLButtonElement>();
const person = computed<Person>(() => ({
  name: status.value.account?.name ?? "Microsoft account",
  avatarUrl: status.value.account?.avatarUrl,
}));
const accounts =
  "Work or school accounts from any organization. Personal Microsoft accounts are not supported.";
const connection =
  "Separate from Azure DevOps MCP. Signing in here does not reconnect a disconnected MCP server.";
const signInTip = computed<Tooltip>(() => ({
  role: "tooltip",
  source: "Microsoft sign-in",
  title: "Sign in to Microsoft",
  accent: signInDisabled.value ? "gray" : "green",
  fields: [
    ["Status", status.value.message],
    ["Accounts", accounts],
    [
      "Access",
      "Delegated Azure DevOps access. Your organization may require administrator consent.",
    ],
    ["MCP", connection],
  ],
  note: "Microsoft handles your password and MFA. Radar never sees or stores your password.",
}));
const pendingTip = computed<Tooltip>(() => ({
  role: "tooltip",
  source: "Microsoft sign-in",
  title: "Finish signing in",
  accent: "amber",
  fields: [
    ["Status", status.value.message],
    [
      "Next",
      "Microsoft sign-in opens in your default browser. Complete sign-in and MFA there, then return to Radar. If no browser window appeared, use Continue to Microsoft.",
    ],
  ],
  note: "Cancel sign-in closes this attempt without changing any saved account.",
}));
const continueTip = computed<Tooltip>(() => ({
  ...pendingTip.value,
  title: opened.value
    ? "Didn't open? Continue to Microsoft"
    : "Continue to Microsoft",
}));
const accountTip = computed<Tooltip>(() => ({
  role: "tooltip",
  source: "Microsoft account",
  title: person.value.name,
  accent: "green",
  fields: [
    ["Account", status.value.account?.username ?? "Not provided"],
    ["Status", "Signed in", "green"],
    ["Accounts", accounts],
    ["MCP", connection],
  ],
  note: "Hover, focus or select your avatar to show Sign out.",
}));
const signOutTip = computed<Tooltip>(() => ({
  role: "tooltip",
  source: "Microsoft account",
  title: "Sign out",
  accent: "gray",
  fields: [
    ["Account", status.value.account?.username ?? person.value.name],
    [
      "Effect",
      "Removes Radar's saved Microsoft sign-in from this device. Azure DevOps MCP and other apps stay signed in.",
    ],
  ],
}));
const revealSignOut = () => {
  signOutButton.value?.focus();
};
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
const begin = () => {
  if (signInDisabled.value) return Promise.resolve();
  return operate(async () => {
    const result = await request(
      "/identity/begin",
      authorizationSchema,
      "POST",
    );
    authorizationUrl.value = result.authorizationUrl;
    opened.value = result.opened;
    await update();
    if (result.openError) error.value = result.openError;
  });
};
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
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-2);
}
.microsoft-sign-in__primary,
.microsoft-sign-in__secondary {
  display: inline-flex;
  align-items: center;
  min-block-size: 2.75rem;
  padding: var(--space-2) var(--space-4);
  border: 1px solid transparent;
  border-radius: 0.4375rem;
  font: inherit;
  font-size: 0.875rem;
  font-weight: 600;
  text-decoration: none;
  cursor: pointer;
}
.microsoft-sign-in__primary {
  background: var(--ado-action-background);
  color: var(--ado-action-text);
}
.microsoft-sign-in__primary:hover {
  background: var(--ado-action-hover);
}
.microsoft-sign-in__secondary {
  border-color: var(--line);
  background: var(--surface);
  color: inherit;
}
.microsoft-sign-in__primary[aria-disabled="true"],
.microsoft-sign-in__secondary[aria-disabled="true"] {
  border-color: var(--line);
  background: var(--surface);
  color: var(--gray);
  cursor: not-allowed;
}
.microsoft-sign-in__primary:focus-visible,
.microsoft-sign-in__secondary:focus-visible,
.microsoft-sign-in__avatar:focus-visible {
  outline: 2px solid var(--refresh-accent);
  outline-offset: 2px;
}
.microsoft-sign-in__account {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
.microsoft-sign-in__avatar {
  display: inline-grid;
  place-items: center;
  min-inline-size: 2.75rem;
  min-block-size: 2.75rem;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: none;
  color: inherit;
  cursor: pointer;
}
.microsoft-sign-in__sign-out {
  display: none;
}
.microsoft-sign-in__account:hover .microsoft-sign-in__sign-out,
.microsoft-sign-in__account:focus-within .microsoft-sign-in__sign-out {
  display: inline-flex;
}
@media (hover: none) {
  .microsoft-sign-in__sign-out {
    display: inline-flex;
  }
}
.microsoft-sign-in__error {
  flex-basis: 100%;
  max-inline-size: 24rem;
  margin: 0;
  color: var(--red);
  font-size: 0.75rem;
  font-weight: 600;
}
@media (forced-colors: active) {
  .microsoft-sign-in__primary,
  .microsoft-sign-in__secondary {
    border-color: ButtonText;
    background: ButtonFace;
    color: ButtonText;
  }
  .microsoft-sign-in__primary[aria-disabled="true"],
  .microsoft-sign-in__secondary[aria-disabled="true"] {
    border-color: GrayText;
    color: GrayText;
  }
}
</style>
