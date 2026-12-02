<template>
  <div class="build-evidence">
    <ul v-if="row.evidence?.builds?.length" class="build-evidence__pipelines">
      <li
        v-for="build in row.evidence.builds"
        :key="build.id"
        class="build-evidence__item"
        :class="statusClass(build.color)"
      >
        <i class="radar-status__dot" aria-hidden="true"></i
        ><SafeLink class="build-evidence__link" :href="build.url"
          >{{ build.name }} · {{ build.status }} #{{ build.id }}</SafeLink
        >
      </li>
    </ul>
    <SafeLink class="build-evidence__policies" :href="row.url + '?_a=policies'"
      >Check expiry / restart validation in ADO</SafeLink
    >
  </div>
</template>
<script setup lang="ts">
import type { Row } from "../contracts";
import { statusClass } from "../presentation";
defineProps<{
  /** Verified PR with recorded builds and its source policies URL. */
  row: Row;
}>();
</script>
<style scoped>
.build-evidence__pipelines {
  display: grid;
  gap: 0.375rem;
  padding: 0;
  margin: 0.625rem 0 0;
  list-style: none;
  font-size: 0.6875rem;
}
.build-evidence__item {
  display: flex;
  gap: 0.375rem;
  align-items: baseline;
}
.build-evidence__link {
  display: block;
  margin-block-start: var(--space-2);
  overflow-wrap: anywhere;
}
.build-evidence__item .radar-status__dot {
  inline-size: 0.4375rem;
  block-size: 0.4375rem;
  flex-basis: 0.4375rem;
  margin-inline-end: 0;
}
.build-evidence__policies {
  display: block;
  margin-block-start: var(--space-2);
}
</style>
