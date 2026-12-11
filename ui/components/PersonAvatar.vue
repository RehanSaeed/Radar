<template>
  <span class="person-avatar" :class="classes" :title="title">
    <span class="person-avatar__initials" aria-hidden="true">{{
      initials
    }}</span>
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
<script setup lang="ts">
import { computed, ref, watch } from "vue";
import {
  avatarFailures,
  avatarImage,
  avatarRetry,
  directAvatar,
  directAvatarFailures,
  errorMessage,
  loadableAvatar,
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
const tones = 6;
const initials = computed(() => {
  const words = props.person.name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1
      ? [words[0], words.at(-1) ?? ""].map((word) => word.charAt(0))
      : [words[0]?.slice(0, 2) ?? ""];
  return letters.join("").toUpperCase() || "?";
});
const classes = computed(() => {
  let hash = 0;
  for (const character of props.person.name)
    hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0;
  return [
    "person-avatar--" + (props.size ?? "default"),
    "person-avatar--tone-" + String(hash % tones),
  ];
});
const title = computed(
  () => props.person.name + (error.value ? " — " + error.value : ""),
);
/** Direct sources in display order: the MCP avatar link, then Gravatar. */
const nextDirectAvatar = () =>
  [props.person.avatarUrl, props.person.avatarFallbackUrl]
    .filter((source) => directAvatar(source))
    .find((source) => !directAvatarFailures.has(source)) ?? "";
watch(
  () =>
    [
      props.person.avatarUrl,
      avatarRetry.value,
      props.person.avatarFallbackUrl,
    ] as const,
  async ([source, , fallback], previous) => {
    if (previous?.[0] === source && previous?.[2] === fallback && !error.value)
      return;
    image.value = "";
    error.value = "";
    if (directAvatar(source) || directAvatar(fallback)) {
      image.value = nextDirectAvatar();
      return;
    }
    if (!loadableAvatar(source)) return;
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
  if (directAvatar(image.value)) {
    directAvatarFailures.add(image.value);
    image.value = nextDirectAvatar();
    return;
  }
  const source = props.person.avatarUrl;
  if (!loadableAvatar(source)) return;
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
<style scoped>
.person-avatar {
  inline-size: 1.875rem;
  block-size: 1.875rem;
  display: inline-grid;
  place-items: center;
  border-radius: 50%;
  border: 1px solid var(--line);
  background: color-mix(
    in srgb,
    var(--person-avatar-tone, var(--gray)) 22%,
    var(--surface)
  );
  color: var(--canvas-text);
  font-size: 0.625rem;
  font-weight: 600;
  overflow: hidden;
  position: relative;
  flex: none;
}
.person-avatar__initials {
  line-height: 1;
  letter-spacing: 0.02em;
}
.person-avatar--tone-0 {
  --person-avatar-tone: var(--avatar-tone-0);
}
.person-avatar--tone-1 {
  --person-avatar-tone: var(--avatar-tone-1);
}
.person-avatar--tone-2 {
  --person-avatar-tone: var(--avatar-tone-2);
}
.person-avatar--tone-3 {
  --person-avatar-tone: var(--avatar-tone-3);
}
.person-avatar--tone-4 {
  --person-avatar-tone: var(--avatar-tone-4);
}
.person-avatar--tone-5 {
  --person-avatar-tone: var(--avatar-tone-5);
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
@media (forced-colors: active) {
  .person-avatar {
    background: Canvas;
    color: CanvasText;
  }
}
</style>
