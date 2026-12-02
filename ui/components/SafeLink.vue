<template>
  <a v-if="url" :href="url" target="_blank" rel="noopener noreferrer"
    ><slot
  /></a>
  <span v-else><slot /></span>
</template>
<script setup lang="ts">
import { computed } from "vue";
import { safeUrl } from "../presentation";
const props = defineProps<{
  /** Evidence destination; unsafe protocols render as inert text. */
  href?: string | null;
}>();
const url = computed(() => safeUrl(props.href));
</script>
