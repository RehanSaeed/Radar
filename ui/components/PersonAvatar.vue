<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  avatarFailures,
  avatarImage,
  avatarRetry,
  errorMessage,
} from "../client";
import type { Person } from "../contracts";
const props = defineProps<{
  /** Recorded person identity and optional avatar from the validated snapshot. */
  person: Person;
  /** Portrait treatment; reviewers expose inherited semantic status borders. */
  size?: "review" | "comment";
}>();
const image = ref(""),
  error = ref("");
const title = computed(
  () => props.person.name + (error.value ? " — " + error.value : ""),
);
watch(
  () => [props.person.avatarUrl, avatarRetry.value] as const,
  async ([source], previous) => {
    if (previous?.[0] === source && !error.value) return;
    image.value = "";
    error.value = "";
    if (!source) return;
    try {
      const value = await avatarImage(source);
      avatarFailures.delete(source);
      if (props.person.avatarUrl === source) image.value = value;
    } catch (reason) {
      const message = errorMessage(reason);
      avatarFailures.set(source, message);
      if (props.person.avatarUrl === source) error.value = message;
    }
  },
  { immediate: true },
);
const imageFailed = async () => {
  const source = props.person.avatarUrl;
  if (!source) return;
  image.value = "";
  const message = "Avatar image could not be displayed.";
  error.value = message;
  avatarFailures.set(source, message);
  try {
    await avatarImage.invalidate(source);
  } catch (reason) {
    const detail = message + " Cache removal failed: " + errorMessage(reason);
    avatarFailures.set(source, detail);
    if (props.person.avatarUrl === source) error.value = detail;
  }
};
</script>
<template>
  <span class="person-avatar" :class="'person-avatar--' + size" :title="title">
    <SignalIcon kind="person" />
    <img
      v-if="image"
      class="person-avatar__image"
      :src="image"
      alt=""
      referrerpolicy="no-referrer"
      decoding="async"
      @error="imageFailed"
    />
  </span>
</template>
<style scoped>
.person-avatar {
  inline-size: 1.875rem;
  block-size: 1.875rem;
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: var(--surface);
  font-size: 0.625rem;
  font-weight: 600;
  overflow: hidden;
  position: relative;
  flex: none;
}
.person-avatar .person-avatar__image {
  position: absolute;
  inline-size: 100%;
  block-size: 100%;
  object-fit: cover;
}
.person-avatar--review {
  inline-size: 2rem;
  block-size: 2rem;
  border: 2px solid var(--status, var(--line));
}
.person-avatar--comment {
  inline-size: 2.125rem;
  block-size: 2.125rem;
}
</style>
