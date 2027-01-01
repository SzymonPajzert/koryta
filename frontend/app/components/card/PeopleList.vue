<template>
  <v-card
    v-if="props.region"
    border
    class="pt-2 mt-2 mx-auto"
    max-width="400"
    rounded="lg"
  >
    <v-card-title class="d-flex align-start pe-2">
      <!-- Takes the focus when a powiat is picked, as the row it was picked
           from is gone. No control, so no ring round it. -->
      <h3
        ref="name"
        tabindex="-1"
        class="text-h6 text-wrap flex-grow-1"
        style="outline: none; scroll-margin-top: 88px"
      >
        {{ props.region.name }}
      </h3>
      <v-btn
        :icon="mdiClose"
        variant="text"
        size="small"
        class="my-n1"
        aria-label="Wróć do listy powiatów"
        title="Wróć do listy powiatów"
        data-testid="people-list-close"
        @click="emit('close')"
      />
    </v-card-title>
    <v-divider />

    <!-- As many rows as are coming, so the card does not grow under them. -->
    <template v-if="loading">
      <template v-for="row in expected" :key="row">
        <!-- Hidden: each loader is an alert of its own to a screen reader. -->
        <v-skeleton-loader
          type="list-item-two-line"
          height="64"
          aria-hidden="true"
        />
        <v-divider />
      </template>
    </template>
    <v-card-text v-else-if="people.length === 0">
      Nie znaleźliśmy jeszcze osób w tym regionie.
    </v-card-text>
    <template v-for="person in people" v-else :key="person.name">
      <v-list-item
        height="64"
        link
        :title="person.name"
        :subtitle="subtitle(person)"
        :to="generateEntityUrl('person', person.id!, person.name)"
      >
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
              v-if="listedChips(person).length"
              class="d-flex flex-wrap justify-end ga-1 party-chips"
            >
              <party-chip
                v-for="chip in listedChips(person)"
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

      <v-divider />
    </template>

    <v-list-item
      height="64"
      link
      title="Zobacz cały region"
      :subtitle="totalLabel"
      :to="`/eksploruj/tabela?teryt=${String(props.region.teryt).padStart(4, '0')}`"
    >
      <template #append>
        <v-icon
          class="align-self-center"
          color="grey-darken-1"
          :icon="mdiChevronRight"
        />
      </template>
    </v-list-item>
  </v-card>
</template>

<script lang="ts" setup>
import { mdiChevronRight, mdiClose } from "@mdi/js";
import { computed, nextTick, useTemplateRef, watch } from "vue";
import { useCurrentUser } from "vuefire";
import type { Powiat } from "~/composables/entity/regions";
import type { PersonRich } from "~~/shared/model";
import { useListWithStats } from "~/composables/entity/listWithStats";
import { polishCounting, yearsOfWork } from "~/composables/polish";
import type { Query } from "~~/server/api/nodes/index.get";
import { generateEntityUrl } from "~~/shared/slugs";
import { listedChips } from "~~/shared/mainParty";

const props = defineProps<{
  region: Powiat | undefined;
}>();

/** The reader unpicked the powiat. */
const emit = defineEmits<{ close: [] }>();

const name = useTemplateRef<HTMLElement>("name");
watch(
  () => props.region,
  async (region) => {
    if (!region) return;
    await nextTick();
    const head = name.value;
    // A row tapped near the top of a phone leaves the name over the screen.
    if (head && head.getBoundingClientRect().top < 64)
      head.scrollIntoView({ block: "start" });
    head?.focus({ preventScroll: true });
  },
);

const SHOWN = 9;
/** `people` leaves out the drafts a signed-in reader's list has too. */
const user = useCurrentUser();
const expected = computed(() =>
  user.value
    ? SHOWN
    : Math.min(SHOWN, Math.max(1, props.region?.people ?? SHOWN)),
);

function subtitle(person: Partial<PersonRich>) {
  if (person.experience) {
    return yearsOfWork(person.experience);
  }
  if (person.stats?.nodeGroupSize) {
    return `${person.stats.nodeGroupSize} powiązanych osób`;
  }
  return "";
}

const apiQuery = computed(() => {
  return {
    type: "person",
    limit: SHOWN,
    page: 1,
    teryt: props.region?.id ? props.region.id : undefined,
    sortBy: "experience",
    sortDesc: "true",
  } as Query;
});

const {
  tableItems: people,
  totalItems,
  pending: loading,
} = await useListWithStats(apiQuery, "people-list-data", {
  enabled: () => !!props.region,
});

/** Counted from the same query that fills the list above, not from the map's
 * `region.people`. That stat is precomputed over approved people and approved
 * edges only, so for a signed-in user - who sees unapproved ones too - it
 * promised fewer rows than both this card and the table it links to. */
const totalLabel = computed(() =>
  loading.value
    ? ""
    : `(${polishCounting(totalItems.value, "powiązanie", "powiązania", "powiązań")})`,
);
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
