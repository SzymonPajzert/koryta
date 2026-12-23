<template>
  <v-list-item
    height="64"
    link
    :subtitle="subtitle"
    :to="generateEntityUrl('person', person.id!, person.name)"
  >
    <template #title>{{ person.name }}<slot /></template>
    <template #append>
      <!-- A flex row, not a plain div: inline layout stood the chevron on
           the chip's text baseline, five pixels under the one in the rows
           without a party, so the column of arrows down the card was not
           a column. The chips sit in a wrapping box of their own, capped
           in width: three of them on one line - PSL, Polska 2050, SLD is
           a real person in Warszawa - are wider than the name's column
           can give up on a 320px phone, and the arrow was what went off
           the card. Wrapped they stack two lines inside the 64px row and
           the arrow stays where every other row has it. -->
      <div class="d-flex align-center ga-1">
        <div
          v-if="chips.length"
          class="d-flex flex-wrap justify-end ga-1 party-chips"
        >
          <party-chip
            v-for="chip in chips"
            :key="chip.party"
            :party="chip.party"
            :tie="chip.tie"
            class="party-chip"
          />
        </div>
        <v-icon
          class="flex-shrink-0"
          color="grey-darken-1"
          :icon="mdiChevronRight"
        />
      </div>
    </template>
  </v-list-item>
</template>

<script lang="ts" setup>
/** A person as one row of a list: the name, a line under it, the parties and
 * the way to their page. The slot is for a badge beside the name. */
import { mdiChevronRight } from "@mdi/js";
import { generateEntityUrl } from "~~/shared/slugs";
import { listedChips, type PartyFields } from "~~/shared/mainParty";

const props = defineProps<{
  person: { id?: string; name: string } & PartyFields;
  subtitle?: string;
}>();

const chips = computed(() => listedChips(props.person));
</script>

<style scoped>
/* Where the chips start wrapping: "PSL Polska 2050" (148px) is the widest pair
 * that still shares a line, and a third chip goes under them - two lines of
 * 24px inside the 64px row, and the name keeps the rest. Narrower is worse,
 * not better: at 7rem the same three chips took three lines, and the row does
 * not clip its append slot, so "SLD" was drawn on top of the next row. The
 * height cap is for that case - a fourth chip is cut off rather than bleeding
 * into the row below. */
.party-chips {
  max-width: 9.5rem;
  max-height: 3.25rem;
  overflow: hidden;
}

/* "Konfederacja", the widest party the site colours, is 110px and fits under
 * this whole; a longer one - "Bezpartyjni Samorządowcy" lands at exactly the
 * cap - ends in an ellipsis rather than taking the name's room. `PartyChip`
 * already clips its own text; this only gives it a width to clip at. */
.party-chip {
  max-width: 8rem;
}
</style>
