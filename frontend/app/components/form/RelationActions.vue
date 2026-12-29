<template>
  <v-card-actions class="flex-wrap">
    <v-switch
      v-if="isAdmin && !isTrialAdmin"
      v-model="publish"
      class="relation-publish ms-4 me-2"
      label="Opublikuj od razu"
      color="ink-sage"
      density="compact"
      hide-details="auto"
      :disabled="!publishable"
      :messages="publishable ? [] : ['Jedna ze stron to szkic.']"
      data-testid="relation-publish"
    />
    <div class="d-flex ga-2 ms-auto">
      <slot />
    </div>
  </v-card-actions>
</template>

<script setup lang="ts">
/** The foot of a dialog that adds a relation: its buttons, and for an admin
 * past their trial the switch that puts the relation on the site as it is
 * added. */
import { watch } from "vue";
import { useAuthState } from "~/composables/auth";

const props = defineProps<{
  /** Whether neither end picked so far is a draft: /api/edges/create
   * publishes a relation only between two live pages. */
  publishable: boolean;
}>();

const publish = defineModel<boolean>({ required: true });

const { isAdmin, isTrialAdmin } = useAuthState();

watch(
  () => props.publishable,
  (publishable) => {
    if (!publishable) publish.value = false;
  },
);
</script>

<style scoped>
/* Wide enough for its label, so on a phone it is the buttons that wrap. */
.relation-publish {
  flex: 1 1 200px;
}
/* Vuetify hangs the track out 4px, off the line the fields start on. */
.relation-publish :deep(.v-selection-control__wrapper) {
  margin-inline-start: 4px;
}
/* The reason it is off is there to be read, so not at the disabled opacity. */
.relation-publish :deep(.v-input__details) {
  opacity: var(--v-medium-emphasis-opacity);
}
</style>
