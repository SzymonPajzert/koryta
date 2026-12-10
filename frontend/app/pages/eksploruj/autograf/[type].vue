<template>
  <ClientOnly>
    <div class="pa-4">
      <h1 class="text-h4 mb-4">{{ heading }}</h1>

      <v-alert
        v-if="region && !company"
        type="warning"
        variant="tonal"
        class="mb-4"
        :icon="mdiCash"
      >
        <div class="d-flex align-center w-100">
          <v-btn
            href="https://zrzutka.pl/rd7ssx/pay"
            target="_blank"
            :color="external.zrzutka"
          >
            Zrzutka
            <v-img
              :width="30"
              aspect-ratio="16/9"
              cover
              src="@/assets/zrzutka.png"
            />
          </v-btn>
          <v-spacer />
          <div class="mr-8">
            Wesprzyj projekt na zrzutce, by przygotować podsumowania dla innych
            miast, podobie jak to dla
            <NuxtLink to="/entity/region/teryt1261">Krakowa</NuxtLink>
          </div>
          <v-spacer />
        </div>
      </v-alert>

      <ExploreLoginBanner
        v-if="!user && !isPartyStack"
        :hidden-count="hiddenCount"
      />

      <!-- „Partie w czasie” counts every published post on the site and
           takes only the category, from its own select; filters over people
           have nothing to narrow there. -->
      <FormEksplorujTabelaFilters
        v-if="!isPartyStack"
        v-model:visibility="filterVisibility"
        v-model:party="filterParty"
        v-model:election="filterElection"
        v-model:election-result="filterElectionResult"
        v-model:teryt="filterTeryt"
        v-model:company-teryt="filterCompanyTeryt"
        v-model:place="filterPlace"
        v-model:category="filterCategory"
        v-model:hide-voted="filterHideVoted"
        v-model:currently-employed="filterCurrentlyEmployed"
        v-model:min-employment-date="filterMinEmploymentDate"
        v-model:min-votes="filterMinVotes"
        :available-parties="availableParties"
        :available-regions="availableRegions"
        :available-companies="availableCompanies"
        :show-visibility="!!user"
        :heading="null"
        @clear="clearFilters"
      />

      <div class="d-flex flex-wrap align-center ga-2 mb-4 mt-6">
        <span class="mr-2 text-subtitle-1 font-weight-bold"
          >Wybierz wizualizację:</span
        >
        <!-- Stacked below md: the two labels side by side need about 830 px.
             `ink-sage`, not `primary`, which is a fill and 1.85:1 as text. -->
        <v-btn-toggle
          v-model="activeVisualisation"
          color="ink-sage"
          :direction="smAndDown ? 'vertical' : 'horizontal'"
          mandatory
          variant="outlined"
          density="comfortable"
        >
          <v-btn value="spolki-partie">Firmy wg powiązań politycznych</v-btn>
          <v-btn value="partie-w-czasie">Partie w czasie</v-btn>
        </v-btn-toggle>
      </div>

      <v-alert
        v-if="!isPartyStack && totalItems > DATA_LIMIT"
        type="info"
        variant="tonal"
        class="mb-6"
      >
        Zbyt wiele osób pasuje do aktualnych filtrów ({{ totalItems }}).
        Wizualizacja została ograniczona do pierwszych {{ DATA_LIMIT }} osób.
        Zawęź kryteria wyszukiwania, aby zobaczyć dokładniejsze dane.
      </v-alert>

      <v-progress-linear
        v-if="pending && !isPartyStack"
        indeterminate
        color="primary"
        class="mb-4"
      />

      <div v-if="activeVisualisation === 'spolki-partie' && !pending">
        <ExploreVisualisationCompanies
          :people="tableItems"
          :allowed-companies="allowedCompanyNames"
          :places="places"
        />
      </div>
      <ExploreVisualisationPartyStack
        v-else-if="isPartyStack"
        v-model:category="partyStackCategory"
        v-model:years="partyStackYears"
      />
    </div>
  </ClientOnly>
</template>

<script setup lang="ts">
import { mdiCash } from "@mdi/js";
import { computed } from "vue";
import { useRoute, useRouter } from "vue-router";
import { useListWithStats } from "~/composables/entity/listWithStats";
import { hiddenTargetCount } from "~/utils/hiddenTargets";
import { useQueryFilters } from "~/composables/queryFilters";
import { external } from "~~/shared/colors";
import { parties } from "~~/shared/misc";
import {
  canonicalCategories,
  isKnownCategory,
} from "~~/shared/companyCategories";
import {
  partyStackCardProps,
  partyStackHeading,
} from "~~/shared/partyStackCard";
import type { PartyStackResponse } from "~~/server/api/stats/partyStack.get";
import { regionFilterOptions } from "~~/shared/teryt";
import type { Query } from "~~/server/api/nodes/index.get";
import { useCurrentUser } from "vuefire";
import { useDisplay } from "vuetify";

definePageMeta({ fullWidth: true, affineLink: "BYOEeL1iG0mvIR3yz2pOs" });

const route = useRoute();
const router = useRouter();

const DATA_LIMIT = 200;
const { setQuery, stringFilter, arrayFilter, choiceFilter, numberFilter } =
  useQueryFilters();

const activeVisualisation = computed({
  get: () => route.params.type as string,
  set: (val: string) => {
    router.push({ params: { type: val }, query: route.query });
  },
});

const user = useCurrentUser();
const { smAndDown } = useDisplay();

const isPartyStack = computed(
  () => activeVisualisation.value === "partie-w-czasie",
);

/** Every place and every region the site holds, for the companies view only:
 * its filters, its heading and the count of hidden people. Both are
 * unpaginated, and everything here renders behind `<ClientOnly>`, so a fetch
 * during the server render shipped them in every page's payload for nothing -
 * 14 MB of html on 2026-11-28, the places ~8 MB of it - and „Partie w czasie”
 * reads neither. */
const companiesOnly = {
  server: false,
  enabled: () => !isPartyStack.value,
};
const { entities: places } = useEntities(
  "place",
  {},
  { ...companiesOnly, key: "autograf-places" },
);
const { entities: regions } = useEntities(
  "region",
  {},
  { ...companiesOnly, key: "autograf-regions" },
);

const region = computed<[string, string] | undefined>(() => {
  const terytParam = route.query.teryt as string | undefined;
  if (terytParam) {
    for (const [id, region] of Object.entries(regions.value ?? {})) {
      if (region.teryt === terytParam) {
        return [id, region.name];
      }
    }
  }
  return undefined;
});

const company = computed<[string, string] | undefined>(() => {
  const id = filterPlace.value?.[0];
  const place = id ? places.value?.[id] : undefined;
  return id && place ? [id, place.name] : undefined;
});

/** „Partie w czasie” is national: no place to name. */
const heading = computed(() =>
  isPartyStack.value
    ? "Wizualizacje"
    : `Wizualizacje dla ${region.value?.[1] || company.value?.[1] || "danej lokalizacji"}`,
);

const filterVisibility = choiceFilter<"all" | "public" | "private">(
  "visibility",
  "all",
);
const filterParty = arrayFilter("party");
const electionParam = arrayFilter("election");
/** Emptied, it takes the result with it in the same write: two models written
 * in one tick both start from the url as it was, and the second would put the
 * first's election back - see `clearFilters` below. */
const filterElection = computed<string[] | null>({
  get: () => electionParam.value,
  set: (value) =>
    void setQuery(
      value?.length
        ? { election: value }
        : { election: undefined, electionResult: undefined },
      { reset: true },
    ),
});
const filterElectionResult = choiceFilter<"all" | "won" | "lost">(
  "electionResult",
  "all",
);
const filterTeryt = stringFilter("teryt");
const filterCompanyTeryt = stringFilter("companyTeryt");
/** The panel draws „Typ podmiotu”, „Zatrudnieni od” and „Min. wynik”
 * whatever this page binds, and `/api/nodes` honours all three here exactly as
 * it does on the table. Unbound they fell back to the bar's own `defineModel`
 * state, so picking „Szpitale” made the button read „Filtry (1)” while the
 * chart under it was still drawn from an unfiltered query. */
const filterCategory = arrayFilter("category", canonicalCategories);
const { filterPlace, legacyKrs, availableCompanies } = usePlaceFilter(
  places,
  arrayFilter,
  setQuery,
);
const filterCurrentlyEmployed = choiceFilter<"all" | "any" | "selected">(
  "currentlyEmployed",
  "all",
);
const filterHideVoted = choiceFilter<"all" | "no_votes" | "has_votes">(
  "hideVoted",
  "all",
);
const filterMinEmploymentDate = stringFilter("minEmploymentDate");

/** „Partie w czasie” names its parameters in Polish (decision on 2026-11-27):
 * `kategoria`, and the years `od` and `do`. The companies view keeps the
 * `category` every other /eksploruj filter reads. */
const partyStackCategory = stringFilter("kategoria");
const yearFrom = numberFilter("od");
const yearTo = numberFilter("do");
/** Both ends in one write: two writes in one tick both start from the url as
 * it was, and the second would put the first's end back. */
const partyStackYears = computed<[number, number] | null>({
  get: (): [number, number] | null =>
    yearFrom.value == null && yearTo.value == null
      ? null
      : [yearFrom.value ?? 0, yearTo.value ?? 9999],
  set: (value: [number, number] | null) =>
    void setQuery(
      {
        od: value ? String(value[0]) : undefined,
        do: value ? String(value[1]) : undefined,
      },
      { replace: true },
    ),
});
const filterMinVotes = numberFilter("minVotes");

/** The category „Partie w czasie” is cut to; null for one it does not know,
 * which draws every institution. */
const knownCategory = computed(() => {
  const category = partyStackCategory.value;
  return category && isKnownCategory(category) ? category : null;
});

/** Facebook takes og:url as the post's link and reads the preview from there,
 * so a link keeps its category and years. The canonical stays bare. */
const siteUrl = useSiteConfig().url || useRequestURL().origin;
const partyStackUrl = computed(() => {
  if (!isPartyStack.value) return null;
  const query = new URLSearchParams();
  if (knownCategory.value) query.set("kategoria", knownCategory.value);
  if (yearFrom.value != null) query.set("od", String(yearFrom.value));
  if (yearTo.value != null) query.set("do", String(yearTo.value));
  const params = query.toString();
  return params && `${siteUrl.replace(/\/$/, "")}${route.path}?${params}`;
});
// Not in `useSeoMeta`: an undefined og:url there removes the one every page has.
useHead({
  meta: () =>
    partyStackUrl.value
      ? [{ property: "og:url", content: partyStackUrl.value }]
      : [],
});

/** A shared link to „Partie w czasie” is named after the chart it shows. */
useSeoMeta({
  title: () =>
    isPartyStack.value
      ? partyStackHeading(partyStackCategory.value)
      : "Eksploruj - Wizualizacje",
  // A text for both views: left undefined, it takes the site's own description
  // off the page.
  description: () =>
    isPartyStack.value
      ? "Ile osób z każdej partii było w danym miesiącu na stanowisku."
      : "Ile osób w każdej firmie ma powiązania polityczne i z którymi partiami.",
  twitterCard: "summary_large_image",
});

/** The bar's „Wyczyść” asks the page to do this rather than doing it itself:
 * each filter above is a writable computed over `route.query` and each write
 * starts from the query as it is now, so clearing them one by one would end
 * with the last write reinstating everything the others had just removed.
 *
 * `parties` and `krs` have no control of their own but are in the list all the
 * same: they are the spellings an older link uses for `party` and `place`, and
 * leaving them behind would clear the chips and none of the filtering. Paging
 * is absent because this page has none - it always asks for the first
 * DATA_LIMIT rows. */
const clearFilters = () =>
  void setQuery({
    category: undefined,
    teryt: undefined,
    companyTeryt: undefined,
    party: undefined,
    parties: undefined,
    election: undefined,
    electionResult: undefined,
    place: undefined,
    krs: undefined,
    currentlyEmployed: undefined,
    visibility: undefined,
    hideVoted: undefined,
    minEmploymentDate: undefined,
    minVotes: undefined,
  });

const allowedCompanyNames = computed(() => {
  if (!filterPlace.value || filterPlace.value.length === 0) return null;
  return filterPlace.value
    .map((id) => places.value?.[id]?.name)
    .filter((name): name is string => !!name);
});

const availableRegions = computed(() =>
  regionFilterOptions(Object.values(regions.value ?? {})),
);

const availableParties = computed(() => {
  return [
    { title: "Brak partii", value: "__NONE__" },
    ...parties.map((p) => ({ title: p, value: p })),
  ];
});

const hiddenCount = computed(() => {
  let stats;
  if (region.value) {
    stats = regions.value?.[region.value[0]]?.stats;
  } else if (company.value) {
    stats = places.value?.[company.value[0]]?.stats;
  }

  return hiddenTargetCount(stats);
});

const apiQuery = computed(
  () =>
    ({
      type: "person",
      limit: DATA_LIMIT,
      page: 1,
      parties:
        filterParty.value && filterParty.value.length > 0
          ? filterParty.value
          : undefined,
      visibility:
        filterVisibility.value !== "all" ? filterVisibility.value : undefined,
      election:
        filterElection.value && filterElection.value.length > 0
          ? filterElection.value
          : undefined,
      // Only beside an election: on its own it narrows nothing, and the api
      // would ignore it anyway.
      electionResult:
        filterElection.value?.length && filterElectionResult.value !== "all"
          ? filterElectionResult.value
          : undefined,
      place:
        filterPlace.value && filterPlace.value.length > 0
          ? filterPlace.value
          : undefined,
      // See `eksploruj/tabela.vue`: an old link has to filter before the place
      // list that maps it onto node ids arrives.
      krs: legacyKrs.value ?? undefined,
      teryt: filterTeryt.value || undefined,
      companyTeryt: filterCompanyTeryt.value || undefined,
      category: filterCategory.value ?? undefined,
      minEmploymentDate: filterMinEmploymentDate.value || undefined,
      minVotes: filterMinVotes.value ?? undefined,
      hideVoted:
        filterHideVoted.value !== "all" ? filterHideVoted.value : undefined,
      currentlyEmployed:
        filterCurrentlyEmployed.value !== "all"
          ? filterCurrentlyEmployed.value
          : undefined,
    }) as Query,
);

// „Partie w czasie” draws from its own endpoint: the 200 people and their
// graph would be two requests and their reads for nothing on screen. Not in
// the server render either, for the reason the places are not. `lazy`, so the
// page opens with its progress bar rather than leaving the reader on the page
// they came from until both requests are back.
const { tableItems, totalItems, pending } = await useListWithStats(
  apiQuery,
  "wizualizacje-data",
  { enabled: () => !isPartyStack.value, server: false, lazy: true },
);

/** How long the server render waits for the stack before it gives up on the
 * card. The count is cached for the day, but a cold instance scans every post
 * first, and a platform that waits too long on the page shows no preview at
 * all, where without the chart it still shows the site's card. */
const CARD_WAIT_MS = 2500;

function within<T>(promise: Promise<T>, ms: number): Promise<T | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ms);
  });
  return Promise.race([promise.catch(() => null), timeout]).finally(() =>
    clearTimeout(timer),
  );
}

// The picture a link to „Partie w czasie” unfurls into: the stack, cut to the
// link's category and years. Server only, after every other await here, and
// read once: a crawler takes the head of the first response and nothing else.
if (import.meta.server && isPartyStack.value) {
  const known = knownCategory.value;
  const stack = await within(
    $fetch<PartyStackResponse>("/api/stats/partyStack", {
      query: known ? { category: known } : {},
    }),
    CARD_WAIT_MS,
  );
  const card =
    stack && partyStackCardProps(stack, partyStackYears.value, known);
  if (card) {
    defineOgImageComponent("PartyStackCard", card, {
      width: 1200,
      height: 630,
      alt: `${card.heading}, ${card.years} - koryta.pl`,
    });
  }
}
</script>
