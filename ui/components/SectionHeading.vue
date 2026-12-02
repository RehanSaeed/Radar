<template>
  <div class="section-heading">
    <div class="u-eyebrow">{{ eyebrow }}</div>
    <h2 :id="headingId" class="section-heading__title">
      {{ title }} <slot name="suffix" />
    </h2>
    <p v-if="$slots.default" class="section-heading__description"><slot /></p>
  </div>
</template>
<script setup lang="ts">
import type { VNode } from "vue";
defineProps<{
  /** Heading ID used by the owning section's accessible label. */
  headingId: string;
  /** Short chapter or provenance label above the heading. */
  eyebrow: string;
  /** Visible second-level heading, without markup. */
  title: string;
}>();
defineSlots<{
  /** Optional explanatory paragraph below the heading. */
  default?(): VNode[];
  /** Optional count or supplementary heading content. */
  suffix?(): VNode[];
}>();
</script>
<style scoped>
.section-heading {
  margin: 3rem 0 1.125rem;
}
.section-heading__title {
  font:
    600 1.875rem/1.2 Georgia,
    "Times New Roman",
    serif;
  letter-spacing: -0.025em;
  margin: 0.3125rem 0 var(--space-3);
}
.section-heading__description {
  max-inline-size: 48.75rem;
  color: var(--gray);
}
</style>
