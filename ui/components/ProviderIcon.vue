<script setup lang="ts">
import { computed } from "vue";
const props = defineProps<{
  /** Repository host whose icon appears before the repository name. */
  provider: "github" | "ado";
}>();
const icons = {
  github: {
    label: "GitHub",
    viewBox: "0 0 16 16",
    path: "M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z",
  },
  ado: {
    label: "Azure DevOps",
    viewBox: "0 0 24 24",
    path: "M0 8.877 2.247 5.91l8.405-3.416V.022l7.37 5.393L2.966 8.338v8.225L0 15.707zm24-4.45v14.651l-5.753 4.9-9.303-3.057v3.056l-5.978-7.416 15.057 1.798V5.415z",
  },
};
const icon = computed(() => icons[props.provider]);
</script>
<template>
  <svg
    class="provider-icon"
    :viewBox="icon.viewBox"
    fill="currentColor"
    role="img"
    :aria-label="icon.label"
  >
    <path :d="icon.path" />
  </svg>
</template>
<style scoped>
.provider-icon {
  flex: none;
  inline-size: 1.25rem;
  block-size: 1.25rem;
}
</style>
