<template>
  <v-card
    v-if="!props.region"
    border
    class="pt-2 mt-2 mx-auto"
    max-width="400"
    rounded="lg"
  >
    <v-card-title>{{ emptyState.title }}</v-card-title>
    <v-card-text>
      <span class="d-none d-md-inline">{{ emptyState.wide }}</span>
      <span class="d-md-none">{{ emptyState.narrow }}</span>
    </v-card-text>
  </v-card>
  <v-card v-else border class="pt-2 mt-2 mx-auto" max-width="400" rounded="lg">
    <v-card-title class="d-flex align-center ga-2">
      <span class="flex-grow-1 text-wrap">{{ props.region.name }}</span>
      <v-btn
        :icon="mdiClose"
        variant="text"
        size="small"
        aria-label="Odznacz powiat"
        title="Odznacz"
        data-testid="people-list-close"
        @click="emit('close')"
      />
    </v-card-title>
    <v-divider />

    <template v-if="loading">
      <v-progress-circular indeterminate />
    </template>
    <v-card-text v-else-if="people.length === 0">
      Nie znaleźliśmy jeszcze osób w tym regionie.
    </v-card-text>
    <template v-for="person in people" v-else :key="person.name">
      <PersonListItem :person="person" :subtitle="subtitle(person)" />

      <v-divider />
    </template>

    <v-list-item
      height="64"
      link
      title="Zobacz cały region"
      :subtitle="totalLabel"
      :to="{
        path: '/eksploruj/tabela',
        query: {
          teryt: String(props.region.teryt).padStart(4, '0'),
          ...LONGEST_WORK_FIRST,
        },
      }"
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
import { computed } from "vue";
import type { Powiat } from "~/composables/entity/regions";
import type { PersonRich } from "~~/shared/model";
import { useListWithStats } from "~/composables/entity/listWithStats";
import { polishCounting } from "~/composables/polish";
import type { Query } from "~~/server/api/nodes/index.get";

const props = defineProps<{
  region: Powiat | undefined;
}>();

/** The reader unpicked the powiat. */
const emit = defineEmits<{ close: [] }>();

/** What the card says before a region has been picked.
 *
 * One wording now: the card used to be mounted beside the party treemap too and
 * needed a second one there, because telling a reader to pick a region off a
 * map that was not on the screen was a lie. That panel is gone, and the chart
 * panel that replaced it puts its own controls in this column rather than this
 * card.
 *
 * Byte-for-byte what it was - tests/e2e/map_stats.spec.ts waits for "Wybierz
 * region z mapy" to disappear as its proof that a powiat was picked. */
const emptyState = {
  title: "Analizuj powiązania",
  wide: "Wybierz region z mapy po lewej stronie, by zobaczyć powiązane osoby.",
  narrow: "Wybierz region z mapy na górze, by zobaczyć powiązane osoby.",
};

function subtitle(person: Partial<PersonRich>) {
  if (person.experience) {
    return `${person.experience} lat pracy`;
  }
  if (person.stats?.nodeGroupSize) {
    return `${person.stats.nodeGroupSize} powiązanych osób`;
  }
  return "";
}

/** The order of the card's rows, and of the table its last row opens, which
 * otherwise lists the same powiat in the database's own order. */
const LONGEST_WORK_FIRST = { sortBy: "experience", sortDesc: "true" } as const;

const apiQuery = computed(() => {
  return {
    type: "person",
    limit: 9,
    page: 1,
    teryt: props.region?.id ? props.region.id : undefined,
    ...LONGEST_WORK_FIRST,
  } as Query;
});

const {
  tableItems: people,
  totalItems,
  pending: loading,
} = await useListWithStats(apiQuery, "people-list-data");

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
