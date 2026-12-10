<template>
  <v-menu location="bottom start" offset="6">
    <template #activator="{ props: menu }">
      <button
        type="button"
        class="party-add"
        v-bind="menu"
        aria-label="Dodaj partię"
        title="Dodaj partię"
        :disabled
        data-testid="party-tag-add"
      >
        +
      </button>
    </template>
    <v-card class="party-add__menu" data-testid="party-tag-add-menu">
      <button
        v-for="party in left"
        :key="party"
        type="button"
        class="party-add__choice"
        :data-testid="`party-tag-add-${party}`"
        @click="emit('add', party)"
      >
        <PartyChip :party />
      </button>
    </v-card>
  </v-menu>
</template>

<script setup lang="ts">
import { parties } from "~~/shared/misc";

const { held } = defineProps<{
  /** The parties the person has a tag of already. */
  held: string[];
  disabled?: boolean;
}>();
const emit = defineEmits<{ add: [party: string] }>();

const left = computed(() => parties.filter((party) => !held.includes(party)));
</script>

<style scoped>
.party-add {
  align-self: center;
  border: 1.5px solid rgba(var(--v-theme-on-surface), 0.24);
  border-radius: 0.3rem;
  color: rgba(var(--v-theme-on-surface), 0.6);
  cursor: pointer;
  font: inherit;
  padding: calc(0.1rem - 1.5px) calc(0.5rem - 1.5px);
}

.party-add:hover,
.party-add[aria-expanded="true"] {
  border-color: rgba(var(--v-theme-on-surface), 0.6);
  color: rgba(var(--v-theme-on-surface), 0.87);
}

.party-add:focus-visible,
.party-add__choice:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-neutral));
  outline-offset: 2px;
}

.party-add__menu {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 320px;
  padding: 12px;
}

.party-add__choice {
  border-radius: 0.3rem;
  cursor: pointer;
  display: inline-flex;
}

.party-add__choice:hover {
  box-shadow: 0 0 0 2px rgba(var(--v-theme-on-surface), 0.28);
}
</style>
