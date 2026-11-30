<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { avatarFailures, avatarImage, errorMessage } from "../client";
import type { Person } from "../contracts";
import SignalIcon from "./SignalIcon.vue";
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
  () => props.person.avatarUrl,
  async (source) => {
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
