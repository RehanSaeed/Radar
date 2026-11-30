<script setup lang="ts">
import { ref, watch } from "vue";
import { avatarFailures, avatarImage, errorMessage } from "../client";
import type { Person } from "../contracts";
import SignalIcon from "./SignalIcon.vue";
const props = defineProps<{ person: Person }>();
const image = ref(""),
  error = ref("");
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
  <span class="avatar" :title="person.name + (error ? ' — ' + error : '')">
    <SignalIcon kind="person" />
    <img
      v-if="image"
      :src="image"
      alt=""
      referrerpolicy="no-referrer"
      decoding="async"
    />
  </span>
</template>
