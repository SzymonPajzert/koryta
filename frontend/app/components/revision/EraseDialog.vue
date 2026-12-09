<template>
  <v-dialog v-model="open" max-width="480" scrollable>
    <v-card data-testid="erase-dialog">
      <v-card-title class="text-wrap">
        Zatwierdzenie usunie
        {{ polishCounting(erased.length, "pole", "pola", "pól") }}
      </v-card-title>
      <v-card-subtitle v-if="targetName" class="text-wrap pb-2">
        {{ targetName }}
      </v-card-subtitle>
      <v-card-text class="px-4 pt-2">
        <dl class="erase-dialog__fields text-body-2" data-testid="erase-fields">
          <div v-for="change in erased" :key="change.field">
            <dt class="text-medium-emphasis">{{ change.label }}</dt>
            <dd>{{ change.from }}</dd>
          </div>
        </dl>
      </v-card-text>
      <v-card-actions>
        <v-spacer />
        <v-btn variant="text" :disabled="loading" @click="open = false">
          Anuluj
        </v-btn>
        <v-btn
          color="error"
          :loading="loading"
          data-testid="erase-confirm"
          @click="emit('confirm')"
        >
          {{ publish ? "Opublikuj i usuń" : "Zatwierdź i usuń" }}
        </v-btn>
      </v-card-actions>
    </v-card>
  </v-dialog>
</template>

<script setup lang="ts">
/** The fields an approval would take off the entry, shown before it does.
 *
 * /api/revisions/approve refuses such an approval with a 409 that names them
 * (decision on 2026-11-18): the review row compares a proposal with the
 * approved version, so a field that reached the entry after the proposal was
 * filed never shows there. The caller asks again with `overwriteNewer` on the
 * confirm and closes this when that succeeds, which is why `loading` comes in
 * as a prop.
 */
import { polishCounting } from "~/composables/polish";
import type { RevisionChange } from "~~/shared/revisionChanges";

defineProps<{
  /** As the 409 lists them: each with what the entry holds now in `from`. */
  erased: RevisionChange[];
  loading?: boolean;
  /** The approval would publish the entry too. */
  publish?: boolean;
  /** The entry the revision is filed against. */
  targetName?: string | null;
}>();

const emit = defineEmits<{ confirm: [] }>();

const open = defineModel<boolean>({ required: true });
</script>

<style scoped>
.erase-dialog__fields {
  display: grid;
  gap: 8px;
}

/* Enough to know a description by; the dialog is about which fields go. */
.erase-dialog__fields dd {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
  line-clamp: 3;
  overflow: hidden;
  overflow-wrap: anywhere;
}
</style>
