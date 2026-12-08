<template>
  <nav id="top" class="radar-navigation" aria-label="Page navigation">
    <a class="radar-navigation__brand radar-navigation__link" href="#overview">
      <img :src="radarIcon" width="32" height="32" alt="" />
      Radar
    </a>
    <ul class="radar-navigation__links">
      <li v-for="link in navigation" :key="link.id">
        <a
          class="radar-navigation__link"
          :href="'#' + link.id"
          :aria-current="link.current"
          @click="currentSection = link.id"
          >{{ link.label }}</a
        >
      </li>
    </ul>
    <RefreshControls
      :loaded="loaded"
      :enabled="enabled"
      :refreshing="refreshing"
      :saving="saving"
      :timestamp="timestamp"
      :activity-freshness="activityFreshness"
      @toggle="emit('toggle')"
      @refresh="emit('refresh')"
    />
    <MicrosoftSignIn @changed="emit('refresh')" />
  </nav>
</template>
<script setup lang="ts">
import { computed } from "vue";
import radarIcon from "../../.github/extensions/radar/radar.png?inline";
defineProps<{
  /** Whether the saved dashboard has loaded. */
  loaded: boolean;
  /** Persisted automatic polling preference. */
  enabled: boolean;
  /** Whether a snapshot refresh is in progress. */
  refreshing: boolean;
  /** Whether the polling preference is being saved. */
  saving: boolean;
  /** Current snapshot freshness, cache and cooldown information. */
  timestamp: string;
  /** Current live chat activity observation or failure. */
  activityFreshness: string;
}>();
/** Section currently selected by navigation or the page intersection observer. */
const currentSection = defineModel<string>("currentSection", {
  required: true,
});
const emit = defineEmits<{
  /** Requests persisting the automatic polling preference. */
  toggle: [];
  /** Requests an explicit dashboard refresh. */
  refresh: [];
}>();
const navigation = computed(() =>
  [
    ["overview", "Contributions"],
    ["chats", "Projects & Sessions"],
    ["work", "Work Items"],
  ].map(([id, label]) => ({
    id,
    label,
    current: currentSection.value === id ? ("location" as const) : undefined,
  })),
);
</script>
<style scoped>
.radar-navigation {
  position: sticky;
  inset-block-start: 0;
  z-index: 10;
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
  align-items: center;
  padding: var(--space-2) var(--space-5);
  border-block-end: 1px solid var(--line);
  background: var(--canvas-background);
  font-size: 0.75rem;
}
.radar-navigation__brand {
  font-weight: 600;
  color: inherit;
  margin-inline-end: auto;
  gap: var(--space-2);
  font-size: 1rem;
}
.radar-navigation__links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-1);
  list-style: none;
  margin: 0;
  padding: 0;
}
.radar-navigation__link {
  display: inline-flex;
  align-items: center;
  min-block-size: 2.75rem;
  padding: var(--space-2);
  border-radius: 0.4375rem;
  text-decoration: none;
  color: inherit;
}
.radar-navigation__link:hover,
.radar-navigation__link[aria-current] {
  background: var(--surface);
}
.radar-navigation__link[aria-current] {
  font-weight: 600;
  text-decoration: underline;
  text-underline-offset: 0.3125rem;
}
@media (max-width: 64rem) {
  .radar-navigation {
    position: static;
  }
}
</style>
