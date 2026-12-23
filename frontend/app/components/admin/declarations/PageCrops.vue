<template>
  <section class="dcrops" aria-label="Wycinki z inną datą" data-page-crops>
    <h3 class="dcrops__subhead">Wycinki z inną datą</h3>
    <v-skeleton-loader v-if="loading" type="list-item-two-line" />
    <p v-else-if="error" class="dcrops__error" data-page-crops-error>
      {{ error }}
      <v-btn size="small" variant="text" @click="load">Spróbuj ponownie</v-btn>
    </p>
    <AdminRowList v-else-if="crops?.length">
      <AdminDeclarationsReviewRow
        v-for="crop in crops"
        :key="crop.id"
        v-model:expanded="openCrops[crop.id]"
        kind="different"
        :row="crop"
        :page-id="page.personId"
        :decidable="crop.decidable"
        :now="now"
        :busy="cropBusy?.(crop.id) ?? null"
        @settle="(value: string) => emit('crop', crop, 'settle', value)"
        @unreadable="emit('crop', crop, 'unreadable')"
        @withdraw="emit('crop', crop, 'withdraw')"
      />
    </AdminRowList>
  </section>
</template>

<script setup lang="ts">
import { reactive, ref, watch } from "vue";
import { authRequest } from "~/composables/auth";
import type { CropDecision } from "~/utils/declarationsAdmin";
import type { DeclarationReviewRow, HeldCropRow } from "~~/shared/declarations";

/** The crops that give a page another birth date, in the page's open row on
 * /admin/oswiadczenia, each with its decisions. */
const props = defineProps<{
  /** The page's row: a new object each time the lists are read again, after a
   * decision on one of these most likely, and the crops are read with it. */
  page: { personId: string };
  now: Date;
  /** The decision being sent on a crop. */
  cropBusy?: (id: string) => CropDecision | null;
}>();

const emit = defineEmits<{
  /** A decision on a crop, for the page to send. */
  crop: [crop: DeclarationReviewRow, decision: CropDecision, value?: string];
}>();

/** Null until they are read. */
const crops = defineModel<HeldCropRow[] | null>("crops", { default: null });
const loading = ref(false);
const error = ref<string | null>(null);
/** The crops open, each by itself; the only one starts open. */
const openCrops = reactive<Record<string, boolean>>({});

async function load() {
  loading.value = crops.value === null;
  error.value = null;
  try {
    const read = await authRequest<HeldCropRow[]>(
      `/api/declarations/publications/${encodeURIComponent(props.page.personId)}/crops`,
      { method: "GET" },
    );
    const [only, ...others] = read;
    if (only && others.length === 0) openCrops[only.id] ??= true;
    crops.value = read;
  } catch {
    error.value = "Nie udało się wczytać wycinków.";
  } finally {
    loading.value = false;
  }
}

watch(() => props.page, load, { immediate: true });
</script>

<style scoped>
.dcrops {
  margin-bottom: 12px;
}

.dcrops__subhead {
  margin: 0 0 8px;
  font-size: 0.8125rem;
  font-weight: 600;
}

.dcrops__error {
  margin: 0 0 12px;
  font-size: 0.875rem;
  text-wrap: pretty;
}
</style>
