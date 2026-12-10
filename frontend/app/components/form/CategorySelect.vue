<template>
  <v-select
    ref="field"
    :model-value="picked"
    :items="ITEMS"
    label="Typ podmiotu"
    variant="outlined"
    hide-details
    clearable
    multiple
    chips
    closable-chips
    :list-props="{ density: 'compact' }"
    :menu-props="{
      contentClass: 'category-list',
      maxHeight: listHeight,
      // A click beside the list closes it and does nothing more. Let
      // through, a click on „Wyczyść” or a link would race the choice the
      // closing applies, and lose.
      scrim: 'transparent',
    }"
    @update:model-value="pick"
    @update:menu="toggle"
  >
    <template #chip="{ props: chipProps, item }">
      <v-chip
        v-bind="openingTheList(chipProps)"
        :prepend-icon="categoryIcon(item.value)"
        :close-icon="mdiClose"
        :close-label="`Usuń: ${item.title}`"
      />
    </template>
  </v-select>
</template>

<script setup lang="ts">
/** „Typ podmiotu”: which categories of companies to show the people of, in
 * the table's filter panel and over the queue on /eksploruj/nowe. Sectors add
 * up, and what follows them on the list - the owner, the status - narrows them
 * (`categoryGroups`).
 *
 * What is ticked applies when the list closes (decision on 2026-10-28): every
 * choice is a read of the people it finds, and the ones on the way to the
 * choice wanted would be read for nothing. */

import { mdiClose } from "@mdi/js";
import {
  computed,
  nextTick,
  ref,
  useTemplateRef,
  watch,
  type ComponentPublicInstance,
} from "vue";
import {
  canonicalCategories,
  companyCategories,
  isSector,
} from "~~/shared/companyCategories";
import { categoryIcon } from "~/utils/categoryIcons";

const model = defineModel<string[] | null>();

const firstNarrowing = companyCategories.find(
  (category) => !isSector(category.value),
)?.value;

const ITEMS = companyCategories.map(({ title, value }) => ({
  title,
  value,
  props: value === firstNarrowing ? { "data-narrows": "" } : undefined,
}));

/** What is ticked, from the first change until the filter has taken it. */
const draft = ref<string[]>();
const picked = computed(() => draft.value ?? model.value ?? []);
watch(model, () => {
  draft.value = undefined;
});

let listOpen = false;

function pick(values: string[]) {
  draft.value = canonicalCategories(values);
  if (!listOpen) apply();
  // One chip more can be one line more of the field.
  else void nextTick(fitList);
}

function toggle(open: boolean) {
  listOpen = open;
  if (open) fitList();
  else apply();
}

function apply() {
  const values = draft.value;
  if (!values) return;
  if (values.join() === canonicalCategories(model.value ?? []).join()) {
    draft.value = undefined;
    return;
  }
  model.value = values.length > 0 ? values : null;
}

/** A chip's props, with a press on it let through to the field, whose list it
 * then opens. Vuetify keeps every press on a chip to itself, and one chip
 * covers the middle of the field, where a reader presses. Its x stays its own. */
function openingTheList(chipProps: Record<string, unknown>) {
  const keep = chipProps.onMousedown as (event: MouseEvent) => void;
  return {
    ...chipProps,
    onMousedown: (event: MouseEvent) => {
      if ((event.target as Element).closest(".v-chip__close")) keep(event);
    },
  };
}

/** How tall Vuetify lets a list be: six rows of thirteen. */
const VUETIFY_HEIGHT = 310;
const listHeight = ref(VUETIFY_HEIGHT);
const field = useTemplateRef<ComponentPublicInstance>("field");

/** Lets the list fill the room under the field, so that „Skarb Państwa”, its
 * eleventh row, is in sight where it can be. No taller: the list would slide
 * over the field and hide what is ticked. Where even Vuetify's height does
 * not fit there, it opens over the field instead. */
function fitList() {
  const box = field.value?.$el.getBoundingClientRect();
  if (!box) return;
  const under = window.innerHeight - box.bottom - 16;
  const over = box.top - 16;
  listHeight.value = Math.max(under, Math.min(over, VUETIFY_HEIGHT));
}
</script>

<!-- Not scoped: the list is in an overlay, outside this component's element. -->
<style>
/* A line, and air on both sides of it, over the first row that narrows. */
.category-list [data-narrows] {
  margin-top: 17px;
}
.category-list [data-narrows]::before {
  content: "";
  position: absolute;
  inset: -9px 0 auto;
  border-top: thin solid rgba(var(--v-border-color), var(--v-border-opacity));
}
</style>
