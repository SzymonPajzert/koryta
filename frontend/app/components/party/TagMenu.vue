<template>
  <!-- A party tag a signed-in reader can correct: the tag is the button, and
       the menu draws it as each answer would leave it. The chips are given
       no note, whose tap would take the menu's. -->
  <v-menu location="bottom start" offset="6">
    <template #activator="{ props: menu }">
      <button
        type="button"
        class="party-tag"
        v-bind="menu"
        :title="note"
        :disabled
        :data-testid="`party-tag-${party}`"
      >
        <PartyChip :party :tie note="" />
      </button>
    </template>
    <v-list class="py-1" density="compact" data-testid="party-tag-menu">
      <v-list-item
        v-for="choice in choices"
        :key="choice.key"
        :data-testid="`party-tag-${choice.key}`"
        @click="choice.picked || emit('set', choice.key === 'own')"
      >
        <div class="party-tag__choice">
          <PartyChip :party :tie="choice.tie" note="" />
          <span class="text-body-2">{{ choice.says }}</span>
          <v-icon
            v-if="choice.picked"
            class="ms-auto"
            :icon="mdiCheck"
            size="18"
          />
        </div>
        <!-- Why the tag is pale, which its own hover says elsewhere. -->
        <p
          v-if="choice.picked && note"
          class="party-tag__note text-caption text-medium-emphasis"
        >
          {{ note }}
        </p>
      </v-list-item>
      <v-divider class="my-1" />
      <v-list-item data-testid="party-tag-remove" @click="emit('remove')">
        <span class="text-body-2 text-error">Usuń partię</span>
      </v-list-item>
    </v-list>
  </v-menu>
</template>

<script setup lang="ts">
import { mdiCheck } from "@mdi/js";
import { TAG_NAMES } from "~~/shared/partyTags";

const {
  party,
  tie = undefined,
  note = undefined,
} = defineProps<{
  party: string;
  /** How the person is tied to the party, where it is not their own. */
  tie?: "backing" | "connected";
  /** Why the tag is pale. */
  note?: string;
  disabled?: boolean;
}>();

const emit = defineEmits<{
  /** The party is the person's own, or only a tie. */
  set: [own: boolean];
  remove: [];
}>();

const choices = computed(() => [
  { key: "own", tie: undefined, says: TAG_NAMES.own, picked: !tie },
  {
    key: "tie",
    tie: tie ?? ("connected" as const),
    says: TAG_NAMES.tie,
    picked: !!tie,
  },
]);
</script>

<style scoped>
.party-tag {
  align-self: center;
  border-radius: 0.3rem;
  cursor: pointer;
  display: inline-flex;
  font: inherit;
  letter-spacing: inherit;
  max-width: 100%;
  position: relative;
}

/* Inside the tag's edge: the title row clips what stands out of it. */
.party-tag::after {
  border-radius: inherit;
  content: "";
  inset: 0;
  pointer-events: none;
  position: absolute;
}

.party-tag:hover::after,
.party-tag[aria-expanded="true"]::after {
  box-shadow: inset 0 0 0 2px rgba(var(--v-theme-on-surface), 0.4);
}

.party-tag:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-neutral));
  outline-offset: -2px;
}

.party-tag__choice {
  align-items: center;
  display: flex;
  gap: 10px;
  min-width: 200px;
  padding-block: 3px;
}

.party-tag__note {
  max-width: 230px;
}
</style>
