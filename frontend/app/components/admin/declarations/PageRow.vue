<template>
  <AdminExpandRow
    v-model:expanded="expanded"
    :row-id="`inna-data-${row.personId}`"
    class="dpage"
    :tone="tone"
    :label="toggleLabel"
    :data-person-id="row.personId"
    data-page-row
  >
    <template #summary>
      <AdminDeclarationsDateCompare
        class="arow-fixed"
        :reading="row.reading"
        :stored="row.birthDate"
      />
      <span class="arow-grow dpage__name">{{ row.name }}</span>
      <span class="arow-fixed text-medium-emphasis dpage__count">
        {{ countText }}
      </span>
      <span
        v-if="row.published"
        class="arow-tag dpage__tag bg-surface-success text-ink-success"
      >
        publiczna
      </span>
      <span class="arow-tag dpage__tag" :class="toneClasses(tone)">
        {{ declarationDifferenceLabels[difference] }}
      </span>
    </template>

    <AdminDeclarationsPageCrops
      :page="row"
      :now="now"
      :crop-busy="cropBusy"
      @crop="(...decided) => emit('crop', ...decided)"
    />
    <v-btn
      size="small"
      variant="text"
      :to="`/entity/person/${row.personId}`"
      :prepend-icon="mdiAccountOutline"
    >
      Strona osoby
    </v-btn>
  </AdminExpandRow>
</template>

<script setup lang="ts">
import { computed } from "vue";
import { mdiAccountOutline } from "@mdi/js";
import { polishCounting, polishCountingGenitive } from "~/composables/polish";
import {
  compareDeclarationDates,
  declarationDateText,
  declarationDifferenceLabels,
  declarationDifferenceTone,
  type CropDecision,
} from "~/utils/declarationsAdmin";
import { toneClasses } from "~/utils/jobStyle";
import type {
  AnotherDateRow,
  DeclarationReviewRow,
} from "~~/shared/declarations";

/** A person whose declarations give another birth date than their page, on
 * /admin/oswiadczenia. The line is the comparison: the date most of them give
 * against the page's, how many do, and whether everybody can see the page.
 * Open, it lists those declarations, each decided there. */
const props = defineProps<{
  row: AnotherDateRow;
  now: Date;
  /** The decision being sent on one of the row's crops. */
  cropBusy?: (id: string) => CropDecision | null;
}>();

const emit = defineEmits<{
  /** A decision on one of the crops, for the page to send. */
  crop: [crop: DeclarationReviewRow, decision: CropDecision, value?: string];
}>();

const expanded = defineModel<boolean>("expanded", { default: false });

const difference = computed(
  () =>
    compareDeclarationDates(props.row.reading, props.row.birthDate)?.kind ??
    "day",
);
const tone = computed(() => declarationDifferenceTone(difference.value));

/** „3 oświadczenia” where none gives the page's date, „1 z 3 oświadczeń”
 * where some do. */
const countText = computed(() => {
  const { different, same } = props.row;
  return same === 0
    ? polishCounting(different, "oświadczenie", "oświadczenia", "oświadczeń")
    : `${different} z ${polishCountingGenitive(different + same, "oświadczenia", "oświadczeń")}`;
});

/** The line as a sentence, for the toggle's accessible name. */
const toggleLabel = computed(() => {
  const { row } = props;
  return `${row.name}, strona ${row.published ? "publiczna" : "szkic"}: ${countText.value} z datą ${declarationDateText(row.reading)}, na stronie ${declarationDateText(row.birthDate)}, ${declarationDifferenceLabels[difference.value]}`;
});
</script>

<style scoped>
.dpage__name {
  font-size: 0.875rem;
}

.dpage__count {
  font-size: 0.75rem;
}

/* On a phone the line breaks in two, as a crop's does: the dates and how many
 * declarations give them, then whose page it is and the tags. The empty item
 * ordered between the halves forces the break. */
@media (max-width: 599.98px) {
  .dpage :deep(.arow__toggle) {
    flex-wrap: wrap;
    row-gap: 2px;
    min-width: 0;
  }

  .dpage :deep(.arow__toggle)::after {
    content: "";
    order: 1;
    flex-basis: 100%;
  }

  .dpage__count {
    margin-inline-start: auto;
  }

  .dpage__name,
  .dpage__tag {
    order: 2;
  }

  .dpage__name {
    flex: 1 1 0;
    padding-inline-start: 28px;
    white-space: normal;
    overflow-wrap: anywhere;
  }
}
</style>
