<script setup lang="ts">
import { useId } from "vue";
import type { Group } from "../contracts";
const props = defineProps<{
  /** Available coordination-group identities and their human-readable names. */
  groups: Pick<Group, "id" | "name">[];
}>();
/** Null selects all current and subsequently discovered groups. */
const selected = defineModel<string[] | null>({ required: true });
const id = useId();
const inputId = (groupId: string) => id + "-" + encodeURIComponent(groupId);
const toggle = (groupId: string, event: Event) => {
  const input = event.currentTarget;
  if (!(input instanceof HTMLInputElement))
    throw new Error("Group selection requires a native checkbox.");
  const next = new Set(selected.value || props.groups.map((group) => group.id));
  if (input.checked) next.add(groupId);
  else next.delete(groupId);
  selected.value = [...next];
};
</script>
<template>
  <fieldset class="group-selector">
    <legend class="group-selector__legend">
      Projects / coordination groups
    </legend>
    <div class="group-selector__options">
      <button
        type="button"
        :aria-pressed="selected === null"
        @click="selected = null"
      >
        All groups
      </button>
      <label
        v-for="group in groups"
        :key="group.id"
        class="group-selector__option"
        :for="inputId(group.id)"
      >
        <input
          :id="inputId(group.id)"
          class="group-selector__checkbox"
          type="checkbox"
          :value="group.id"
          :checked="selected === null || selected.includes(group.id)"
          @change="toggle(group.id, $event)"
        />
        {{ group.name }}
      </label>
    </div>
  </fieldset>
</template>
<style scoped>
.group-selector {
  border: 0;
  border-block-start: 1px solid var(--line);
  padding: 1.125rem 0 0;
  margin: 1.375rem 0 0;
}
.group-selector__legend {
  display: flex;
  flex-wrap: wrap;
  gap: 0.9375rem;
  margin: var(--space-3) 0 var(--space-5);
  padding: 0 var(--space-2) 0 0;
  font-size: 0.75rem;
  font-weight: 600;
}
.group-selector__options {
  display: flex;
  flex-wrap: wrap;
  gap: 0.625rem;
  align-items: center;
}
.group-selector__option {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  padding: 0.375rem 0.625rem;
  border: 1px solid var(--line);
  border-radius: 0.375rem;
  font-size: 0.75rem;
}
.group-selector__checkbox {
  min-inline-size: 0;
  flex: none;
}
</style>
