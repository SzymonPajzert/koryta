<template>
  <ClientOnly>
    <div class="w-100 align-self-center">
      <div class="d-flex align-center flex-wrap ga-2 mb-2 mb-md-4">
        <h1 class="text-h6 text-md-h4">Eksploruj nowe osoby</h1>
        <v-spacer />
        <v-btn
          variant="text"
          size="small"
          class="text-none"
          :prepend-icon="mdiTable"
          to="/eksploruj/tabela?visibility=private&hideVoted=no_votes&sortBy=stats.votes.interesting&sortDesc=true"
        >
          Tabela
        </v-btn>
        <v-btn
          variant="text"
          size="small"
          class="text-none"
          :prepend-icon="mdiChartLine"
          to="/eksploruj/statystyki"
        >
          Statystyki
        </v-btn>
      </div>

      <!-- The job, in two sentences, above everything that does it.
           „Niejasne jest, co to znaczy, że osoba jest interesująca” is what an
           alpha tester said after working through this page: the steps below
           said what to click and the vote control said -5 to +5, and between
           them nothing said what the reader was being asked to decide. It is
           the first thing on the page now because somebody who does not know
           what the queue is for cannot get it from anywhere further down. -->
      <p class="text-body-2 mb-4 lede" data-testid="queue-brief">
        Kolejka pokazuje osoby, o których wiemy, że mają posadę w spółce albo
        instytucji publicznej. Twoje zadanie: sprawdzić, czy tę posadę tłumaczy
        polityka - partia, kampania, rodzina, znajomość z ratusza - i
        zagłosować. <strong>Głos w górę</strong> znaczy „moim zdaniem ta osoba
        powinna być oznaczona jako koryciarz”, <strong>głos w dół</strong> -
        „moim zdaniem nie powinna”. Niczego tym nie publikujesz: głosy i notatki
        układają kolejkę i to na nich pracuje redakcja.
      </p>

      <ExploreProgressBar hide-cta :query="progressQuery" class="mb-4" />

      <!-- Everything that decides who is in the queue, in one strip. The order
           toggle, the category and the score threshold used to sit on two rows
           either side of the progress bar, which read as three unrelated
           controls rather than as one filter. -->
      <v-card variant="outlined" class="pa-3 mb-4" data-testid="queue-filters">
        <div class="d-flex align-center flex-wrap ga-3">
          <!-- The labels shorten and the icons go on a phone: at 375px the
               full pair is 344px wide inside a 319px card, and the toggle
               does not wrap - the second button hung out over the edge. -->
          <v-btn-toggle
            v-model="filterOrder"
            mandatory
            divided
            variant="outlined"
            density="comfortable"
            class="order-toggle"
          >
            <v-btn
              value="recent"
              class="text-none"
              :prepend-icon="mdiClockFast"
            >
              <span class="label-long">Najnowsze zatrudnienia</span>
              <span class="label-short">Najnowsze</span>
            </v-btn>
            <v-btn
              value="votes"
              class="text-none"
              :prepend-icon="mdiStarOutline"
            >
              Najwyżej oceniane
            </v-btn>
          </v-btn-toggle>

          <v-spacer />

          <v-text-field
            v-if="orderRecent"
            v-model="minVotes"
            type="number"
            :min="0"
            label="Min. wynik"
            variant="outlined"
            density="compact"
            hide-details
            style="max-width: 170px"
          />

          <!-- Wide enough for a sector's chip and „Skarb Państwa” beside it. -->
          <FormCategorySelect
            v-model="filterCategory"
            density="compact"
            style="min-width: 200px; max-width: 380px"
          />

          <!-- Set by the cards on /pomoc, which is where most readers will
               meet it: each one hands out a task, and this is the filter that
               narrows the queue to the people that task is about. -->
          <v-select
            v-model="filterTier"
            :items="tierItems"
            label="Poziom trudności"
            variant="outlined"
            density="compact"
            hide-details
            clearable
            data-testid="queue-tier-filter"
            style="min-width: 200px; max-width: 300px"
          />
        </div>

        <div class="text-caption text-medium-emphasis mt-2">
          {{ queueDescription }}
          <template v-if="!pending && totalItems">
            W kolejce:
            {{ polishCounting(totalItems, "osoba", "osoby", "osób") }}.
          </template>
        </div>
      </v-card>

      <!-- What to do, as three steps rather than as five sentences. The list
           ticks itself off as the reader works, so the block is both the
           instructions and the progress through them - the long version is a
           click away for whoever needs it, and stays out of the way of
           everybody who has done this before. -->
      <v-card
        variant="outlined"
        class="steps mb-4"
        :class="{ 'steps--done': allActionsDone }"
        data-testid="explore-steps"
      >
        <div class="d-flex align-center flex-wrap ga-2 pa-3">
          <ol class="steps__list">
            <li
              v-for="(step, index) in steps"
              :key="step.key"
              class="step"
              :class="{ 'step--done': step.done }"
              :title="step.hint"
            >
              <v-icon
                v-if="index > 0"
                :icon="mdiChevronRight"
                size="16"
                class="step__sep"
                aria-hidden="true"
              />
              <span class="step__badge">
                <v-icon v-if="step.done" :icon="mdiCheck" size="14" />
                <template v-else>{{ index + 1 }}</template>
              </span>
              <span class="step__label">{{ step.label }}</span>
            </li>
          </ol>

          <span
            v-if="allActionsDone"
            class="d-flex align-center ga-1 ml-2 text-body-2 text-success font-weight-medium"
          >
            <v-icon :icon="mdiCheckCircle" size="18" />
            Gotowe
          </span>

          <v-spacer />

          <v-btn
            variant="text"
            size="small"
            class="text-none"
            :prepend-icon="mdiHelpCircleOutline"
            :append-icon="showInstructions ? mdiChevronUp : mdiChevronDown"
            @click="showInstructions = !showInstructions"
          >
            Jak to działa?
          </v-btn>

          <!-- Filled, not outlined. `primary` is sage, which as ink on white
               is 1.85:1 on this theme - the same reason `card/Employment.vue`
               keeps it for surfaces and never for text. As a fill it carries
               black type at 10:1, and this is the one button the page is
               built around. -->
          <v-btn
            variant="flat"
            class="text-none"
            :color="allActionsDone ? 'success' : 'primary'"
            :append-icon="mdiArrowRight"
            :loading="pending"
            data-testid="next-person"
            @click="nextPerson"
          >
            Następna osoba
          </v-btn>
        </div>

        <v-expand-transition>
          <div v-if="showInstructions" class="px-3 pb-3">
            <v-divider class="mb-3" />
            <!-- The long version reads across, in the same order and with the
                 same badges as the strip above it. Stacked under one another
                 the three paragraphs said nothing about which badge each one
                 explained, so the reader matched them up by counting. Not
                 `step`/`step--done`: those classes are how the strip is
                 asserted in tests/pages/eksploruj/nowe.test.ts, and reusing
                 them here would double every match. -->
            <ol class="steps__detail">
              <li
                v-for="(step, index) in steps"
                :key="step.key"
                class="detail"
                :class="{ 'detail--done': step.done }"
              >
                <div class="detail__head">
                  <span class="step__badge">
                    <v-icon v-if="step.done" :icon="mdiCheck" size="14" />
                    <template v-else>{{ index + 1 }}</template>
                  </span>
                  <strong>{{ step.label }}</strong>
                </div>
                {{ step.hint }}
              </li>
            </ol>
            <p class="text-caption text-medium-emphasis mb-0 mt-2">
              Kiedy skończysz, kliknij „Następna osoba”. Żaden krok nie jest
              obowiązkowy - jeśli o kimś nic nie ma, po prostu przejdź dalej.
            </p>
          </div>
        </v-expand-transition>
      </v-card>

      <!-- `table-card` is not styled by anything here any more; it is the
           handle tests/e2e/nowe_table_fits.spec.ts and explore_nowe.spec.ts
           reach the table through. -->
      <v-card class="table-card mb-4">
        <ExploreTable
          :page="page"
          :headers="headers"
          :items="tableItems"
          :total-items="totalItems"
          :pending="pending"
          :items-per-page="1"
          :sort-by="sortBy"
          disable-focus
          score-with-name
          hide-default-footer
          :no-data-text="noDataText"
          @action:explored="actionExplored = true"
          @action:voted="actionVoted = true"
        />
      </v-card>

      <!-- The person's own page, as /osoba draws it, rather than cards built
           for the queue. Those were kept up by hand beside the page and kept
           falling behind it: adding a relation, citing one, who held the seat
           before, the articles, the facts and the graph were all on the
           profile and none of them here.

           Its own `<Suspense>`, keyed by the person, as on
           /admin/notatki/kategoryzacja. The view awaits its reads, which makes
           it an async component, and a boundary of its own is what gives it a
           fallback rather than an empty space under the table until the next
           person has loaded. The key also starts each person from a fresh
           view, which reads its node once, when it is set up. -->
      <Suspense v-if="focusedPerson" :key="focusedPerson.id">
        <EntityDetailView
          :node="focusedPerson.id"
          type="person"
          data-testid="queue-person-page"
          @noted="actionNoted = true"
          @voted="actionVoted = true"
        />
        <template #fallback>
          <v-card
            class="d-flex align-center justify-center ga-2 py-8 text-caption text-medium-emphasis"
            data-testid="queue-person-loading"
          >
            <v-progress-circular indeterminate size="16" width="2" />
            Ładowanie strony osoby…
          </v-card>
        </template>
      </Suspense>
    </div>
  </ClientOnly>
</template>

<script setup lang="ts">
import {
  mdiArrowRight,
  mdiChartLine,
  mdiCheck,
  mdiCheckCircle,
  mdiChevronDown,
  mdiChevronRight,
  mdiChevronUp,
  mdiClockFast,
  mdiHelpCircleOutline,
  mdiStarOutline,
  mdiTable,
} from "@mdi/js";
import { ref, computed, shallowRef, watch, type Ref } from "vue";
import { queryKey, useListWithStats } from "~/composables/entity/listWithStats";
import { useQueryFilters } from "~/composables/queryFilters";
import {
  queueTiers,
  queueTierCopy,
  type QueueTier,
} from "~~/shared/queueTiers";
import { polishCounting } from "~/composables/polish";
import { voteMeaning } from "~/composables/votes";
import { canonicalCategories } from "~~/shared/companyCategories";
import type { PersonRich } from "~~/shared/model";
import type { Query } from "~~/server/api/nodes/index.get";

definePageMeta({
  affineLink: "BYOEeL1iG0mvIR3yz2pOs",
  middleware: "auth",
  maxWidth: 1300,
});
// `high`: the person's page under the table names the tab after the person,
// and the tab is the queue's.
useHead(
  {
    title: "Eksploruj Nowe",
  },
  { tagPriority: "high" },
);

const page = ref(1);
const showInstructions = useCookie<boolean>("show-explore-new-instructions", {
  default: () => true,
});
const { setQuery, stringFilter, arrayFilter, choiceFilter, numberFilter } =
  useQueryFilters({
    // A filter changes who heads the queue, so it drops the person the url
    // named and the new head takes their place.
    resetOnChange: ["osoba"],
  });
const filterCategory = arrayFilter("category", canonicalCategories);
/** Read from the url and nowhere else - the page has no control for it. It is
 * how /eksploruj/szpitale asks for the people sitting on a hospital board now
 * rather than everybody who ever did, and it only means anything next to a
 * `category`, `place` or `companyTeryt` for `selected` to narrow. */
const filterCurrentlyEmployed = stringFilter("currentlyEmployed");

/** Who is on screen, so the back button returns to the person before and a
 * reload or a link opens the same one. Only read through this: its setter
 * would drop the value it sets, `osoba` being what a filter change resets.
 * The writes are `setQuery`'s, below `apiQuery`. */
const shownParam = stringFilter("osoba");
const shownId = computed(() => shownParam.value || undefined);

/** Where „Następna osoba” is: `waiting` for the queue to answer the click,
 * then `navigating` while the answer goes into the url. */
const advance = ref<"idle" | "waiting" | "navigating">("idle");

/** Which end of the queue to work through.
 *
 * `recent` is the default: somebody who started a job last month is worth
 * looking at while it is still news, and the pipeline's own rating is enough to
 * tell an interesting one from the rest. `votes` is the older behaviour - the
 * highest rated first, however long ago they were hired.
 */
const filterOrder = choiceFilter<"recent" | "votes">("order", "recent");
const orderRecent = computed(() => filterOrder.value === "recent");

/** The aggregate score a person needs to show up in `recent`. For somebody
 * nobody has voted on, three is a publication chance of 50% or more: 3,279 of
 * the 25,024 unpublished people with no vote cleared it on 2026-12-09, so the
 * queue stays a shortlist rather than everyone ever ingested. */
const DEFAULT_MIN_VOTES = 3;
const filterMinVotes = numberFilter("minVotes");

/** Which difficulty tier the queue is narrowed to - see shared/queueTiers.ts.
 *
 * The cards on /pomoc link straight in here with one of these set, so a reader
 * who picked a task arrives at exactly the people it describes. */
const filterTier = numberFilter("tier");
/** The same value, once it has been checked against the tiers that exist.
 *
 * `tier` arrives from the url, so it can be any integer somebody types. A
 * number that is not a tier asks for nobody, and the queue would answer with
 * an empty list and a description of a level that does not exist - so it is
 * dropped here and the queue reads as unfiltered. */
const activeTier = computed<QueueTier | null>(
  () => queueTiers.find((tier) => tier === filterTier.value) ?? null,
);
const tierItems = queueTiers.map((tier) => ({
  title: `${tier}. ${queueTierCopy[tier].title}`,
  value: tier,
}));

/** The score floor, which a chosen tier turns off.
 *
 * The floor is there to keep an *unfiltered* queue from being all ~25,000
 * unpublished people. A tier is already a shortlist - 681 people in tier 1 -
 * and one picked deliberately off /pomoc is a reader saying which task they
 * want, not which of its people are highly rated. Leaving the floor on would
 * hide most of what the card just promised them. */
const defaultMinVotes = computed(() =>
  activeTier.value == null ? DEFAULT_MIN_VOTES : 0,
);
/** Kept out of the url while it equals the default, like every other filter
 * here. Clearing the field therefore reads back as the default rather than as
 * "no minimum" - the two are the same absent-from-the-url state. */
const minVotes = computed<number, number | string | null>({
  get: () => filterMinVotes.value ?? defaultMinVotes.value,
  set: (value) => {
    // The text field hands back a string, and an empty one once it is cleared.
    const parsed =
      typeof value === "number"
        ? value
        : Number.parseInt(String(value ?? ""), 10);
    filterMinVotes.value =
      !Number.isFinite(parsed) || parsed === defaultMinVotes.value
        ? null
        : parsed;
  },
});

/** Who the queue is showing, in one line under the controls that decide it. */
const queueDescription = computed(() => {
  const base = orderRecent.value
    ? `Osoby, które zaczęły pracę najpóźniej, z wynikiem co najmniej ${minVotes.value} i bez głosu od żadnej osoby.`
    : "Osoby z najwyższym wynikiem, bez głosu od żadnej osoby.";
  const tier = activeTier.value;
  if (tier == null) return base;
  return `${base} Tylko poziom ${tier}: ${queueTierCopy[tier].what}`;
});

// The card stack is paged in memory rather than through the url.
watch([filterCategory, filterOrder, minVotes, activeTier], () => {
  page.value = 1;
});

const actionExplored = ref(false);
const actionNoted = ref(false);
const actionVoted = ref(false);

/** The three things a reader is here to do, in the order the page lays them
 * out, each with the sentence that used to be a bullet in the instructions
 * panel. `done` is what ticks the step off in the strip. */
const steps = computed(() => [
  {
    key: "explore",
    label: "Eksploruj",
    done: actionExplored.value,
    hint:
      "Kliknij „Eksploruj” w wierszu tabeli - otworzą się wyszukiwarki z " +
      "informacjami o tej osobie. Szukasz jednego: czy coś łączy ją z " +
      "polityką. Jeśli nic się nie otwiera, wyłącz blokowanie wyskakujących " +
      "okien.",
  },
  {
    key: "note",
    label: "Notatka",
    done: actionNoted.value,
    hint:
      "Zapisz w sekcji „Notatki” to, co znalazłeś/aś, razem z linkiem do " +
      "źródła - pod nagłówkiem „Notatki” są przykłady, jak taka notatka " +
      "wygląda. Nawet „szukałem/am i nic nie ma” jest coś warte: następna " +
      "osoba nie zacznie od zera.",
  },
  {
    key: "vote",
    label: "Głos",
    done: actionVoted.value,
    // What the arrows assert, in the same words `voteCategoryConfig` gives the
    // control itself - the reader should not find one wording in the
    // instructions and another in the tooltip.
    hint: `${voteMeaning("interesting")} Głosy układają kolejkę dla wszystkich.`,
  },
]);

const allActionsDone = computed(() => steps.value.every((step) => step.done));

watch(allActionsDone, (done) => {
  if (done) {
    showInstructions.value = false;
  }
});

/** Move on, by a random handful of places rather than by one.
 *
 * Several people work through the same queue at once, and stepping by exactly
 * one would put all of them on the same person. At least one, though: the
 * random step used to round rather than floor, so a tenth of the clicks left
 * the reader on the person they had just finished with.
 */
function nextPerson() {
  advance.value = "waiting";
  page.value += 1 + Math.floor(Math.random() * 5);
}

/** The column the api sorts on. Both modes read top-down, so the direction is
 * always descending. In `votes` mode the key names a column this table no
 * longer draws - the total moved under the name - which costs nothing: every
 * header here is `sortable: false`, so there is no arrow to put anywhere and
 * the value is only ever passed on to the api. */
const sortKey = computed(() =>
  orderRecent.value ? "latestEmploymentStart" : "stats.votes.interesting",
);

const sortBy = computed(() => [{ key: sortKey.value, order: "desc" as const }]);

/** „12”, not the „12.4” `shared/stats.ts` computes.
 *
 * The tenth is false precision - it comes off edge dates that are missing a
 * day here and a month there - and printed as it arrives it also puts a dot
 * where Polish writes a comma. explore/Table.vue rounds the same figure for
 * the caption it draws under the companies, but it suppresses that caption on
 * a page which declares a „Lata pracy” column of its own, and it has no
 * `item.experience` slot - so this column was reaching Vuetify's default cell
 * and printing „12.4” after the caption had stopped.
 *
 * „poniżej roku” under one year, because rounding turns four months of work
 * into „0” - a row claiming the person has never worked anywhere. Nothing at
 * all when the total is missing, which is how the rest of the row prints what
 * it does not know.
 */
function experienceYears(experience: number | undefined) {
  if (!experience) return "";
  if (experience < 1) return "poniżej roku";
  return String(Math.round(experience));
}

/** Five columns, against the eleven this page used to declare - and it is the
 * card they have to fit inside, 1248px at a 1280 viewport, that decides how
 * many there is room for.
 *
 * "Osoba" and "Historia" are the merged pair /eksploruj/tabela draws; the cells
 * live in the shared explore/Table.vue, so this list has to name the same keys
 * or Vuetify falls back to stringifying an array of objects into the row.
 *
 * Three columns went for good. "Notatki" was a count of the notes the
 * NoteEditor twenty centimetres below prints in full, other people's included.
 * "Widoczność" was a constant: the queue hardcodes `visibility: "private"`,
 * which the api resolves with the same `pageIsPublic` predicate the chip
 * prints, so every row read "Szkic" - and it cost 142px of the budget.
 * "Głosy łącznie" is the one that is not dead - it is the key the `votes`
 * order sorts on and the number `minVotes` filters against - so it moved under
 * the name instead (`score-with-name` above) rather than going away.
 *
 * Nothing reactive left in here, so it is a plain array: `Widoczność` was the
 * only entry that depended on who was signed in, and this page is behind the
 * auth middleware anyway. */
const headers = [
  { title: "Osoba", key: "name", sortable: false },
  { title: "Historia", key: "latestEmploymentStart", sortable: false },
  {
    title: "Lata pracy",
    key: "experience",
    // Vuetify runs `value` over the row and prints what it returns; without it
    // the cell falls through to `item.experience` as it arrives.
    value: (item: PersonRich) => experienceYears(item.experience),
    sortable: false,
    align: "center" as const,
    // Level with the name, which a phone's row starts from.
    cellProps: { class: "pt-3 pt-md-0" },
  },
  {
    title: "Twój głos",
    key: "userVote",
    sortable: false,
    align: "center" as const,
  },
  { title: "Eksploruj", key: "explore", sortable: false },
];

// Sorting on `latestEmploymentStart` leaves out the people who have no
// employment edge to date at all - none of the 3,279 at the default score or
// above on 2026-12-09.
// That is the point of the mode rather than a gap in it: "hired recently" has
// nothing to say about somebody with no known job.
const apiQuery = computed(
  () =>
    ({
      type: "person",
      limit: 1,
      page: page.value,
      sortBy: sortKey.value,
      sortDesc: "true",
      visibility: "private",
      hideVoted: "no_votes",
      category: filterCategory.value ?? undefined,
      currentlyEmployed:
        (filterCurrentlyEmployed.value as Query["currentlyEmployed"]) ||
        undefined,
      minVotes: orderRecent.value ? minVotes.value : undefined,
      queueTier: activeTier.value ?? undefined,
    }) as Query,
);

/** The bar counts the same people it always did: everybody the reader could be
 * asked to check, narrowed only by the filters that say who that is. The score
 * threshold decides the order of the queue, not its scope, so folding it in
 * would silently redefine "sprawdzono N z M" the moment the page loads - and
 * the denominator would move again every time somebody nudged the threshold. */
const progressQuery = computed(() => ({
  ...apiQuery.value,
  minVotes: undefined,
}));

// Same as /eksploruj/tabela: the template is a single <ClientOnly>, so nothing
// this returns is rendered on the server.
// Which region each employer sits in, so the row's „Eksploruj” can put the
// person in their local context.
const { companyLocations } = useCompanyLocations();

/** The queue's rows, once the queue is set up below. A ref, so that the
 * lookup, which is set up first, can read them when they arrive. */
const queueRowsRef = shallowRef<Ref<PersonRich[]>>();
const queueHeadId = computed(() => queueRowsRef.value?.value[0]?.id);

/** Somebody the url names whom the queue is not on: reached with the back
 * button, a reload or a link. Read on their own, and drawn instead of the
 * queue. */
const lookupId = computed(() => {
  if (advance.value === "navigating") return undefined;
  const id = shownId.value;
  return id && id !== queueHeadId.value ? id : undefined;
});

// Both at once rather than one after the other. Arriving back from another
// page, the url names somebody the queue is not on, and waiting for the queue
// before asking for them would double the wait.
//
// `lazy`, both: the page opens with the table loading rather than leaving the
// reader on the page they came from until the queue has answered.
const [queue, lookup] = await Promise.all([
  useListWithStats(apiQuery, "nowe-data", {
    server: false,
    lazy: true,
    companyLocations,
  }),
  useListWithStats(
    computed(() => ({ type: "person", limit: 1, id: lookupId.value }) as Query),
    "nowe-shown",
    {
      server: false,
      lazy: true,
      companyLocations,
      enabled: () => !!lookupId.value,
    },
  ),
]);
const {
  tableItems: queueRows,
  totalItems,
  pending: queuePending,
  status: queueStatus,
  answeredQuery,
} = queue;
const { tableItems: lookupRows, pending: lookupPending } = lookup;
queueRowsRef.value = queueRows;

/** The rows on hand answer the queue as it is asked now, not as it was asked
 * before the last click or filter change. */
const queueAnswered = computed(
  () => answeredQuery.value === queryKey(apiQuery.value),
);

const tableItems = computed<PersonRich[]>(() => {
  if (!lookupId.value) return queueRows.value;
  // Not the rows of whoever was looked up before, while this one loads.
  return lookupRows.value.filter((row) => row.id === lookupId.value);
});
const pending = computed(
  () =>
    advance.value === "waiting" ||
    (lookupId.value ? lookupPending.value : queuePending.value),
);
const noDataText = computed(() => {
  if (lookupId.value) return "Tej osoby nie ma już w bazie.";
  // No company need be in all the categories picked. With somebody in the
  // queue, the reader has been through them all.
  if (filterCategory.value && !totalItems.value) {
    return "Nikt w kolejce nie pasuje do filtrów.";
  }
  return "Brak danych do wyświetlenia. Prawdopodobnie przejrzałeś wszystkie nowe powiązania.";
});

const focusedPerson = computed<PersonRich | undefined>(
  () => tableItems.value[0],
);

// Whoever the queue answers with goes into the url: as a new history entry
// after „Następna osoba”, and in place of the address while it names nobody -
// on arrival, and after a filter dropped the person it named.
watch(
  [queueAnswered, queueHeadId, shownId],
  () => {
    if (!queueAnswered.value) return;
    const head = queueHeadId.value;
    if (advance.value === "waiting") {
      advance.value = "navigating";
      void Promise.resolve(setQuery({ osoba: head })).finally(() => {
        advance.value = "idle";
      });
    } else if (advance.value === "idle" && !shownId.value && head) {
      void setQuery({ osoba: head }, { replace: true });
    }
  },
  { immediate: true },
);

// A back or forward press, or a filter change, while the queue was still
// answering: the reader went somewhere else, so the answer must not move
// them on.
watch(shownId, () => {
  if (advance.value === "waiting") advance.value = "idle";
});

// A failed fetch answers nothing. The reader stays where they were and can
// click again.
watch(queueStatus, (status) => {
  if (status === "error" && advance.value === "waiting") {
    advance.value = "idle";
  }
});

// The steps tick off per person, so a new one starts them again.
watch(
  () => focusedPerson.value?.id,
  () => {
    actionExplored.value = false;
    actionNoted.value = false;
    actionVoted.value = false;
  },
);
</script>

<style scoped>
/* No `overflow: visible` on the table card here, deliberately. /eksploruj/tabela
   deletes every scroll container between its sticky `<th>` and the page so the
   header can stick to the app bar, and pays for it with a second, unscoped rule
   putting `overflow-x: auto` on <html> - a whole page that scrolls sideways.
   This page copied the first half and not the second. With nothing left to
   scroll it and nothing left to clip it, the table painted at its min-content
   width straight out over the page background past the card's right edge, which
   is what was reported from a 2844px screen; on a 1280 laptop Vuetify's
   `html { overflow-x: hidden }` swallowed the same overhang instead, taking the
   vote control and the "Eksploruj" button - steps 3 and 1 of this page's own
   three - off canvas with no scrollbar anywhere to reach them.

   There was never anything to buy: the queue renders one row with the footer
   hidden, so a header that sticks has nothing to stick over. Vuetify's own
   `overflow: auto` on `.v-table__wrapper` stays, and whatever does not fit
   scrolls inside the card. */

/* ---- the queue filters ---- */

.label-short {
  display: none;
}

@media (max-width: 599px) {
  .label-long {
    display: none;
  }

  .label-short {
    display: inline;
  }

  /* Both labels shorten as far as they can and the pair still needs the room
     the icons take. The clock and the star say the same thing as the words
     next to them, so they are what goes. */
  .order-toggle :deep(.v-btn__prepend) {
    display: none;
  }
}

/* The brief. Full-strength ink rather than the `text-medium-emphasis` the rest
   of the page's captions carry: it is the one paragraph on this page that has
   to be read, and it sits above the fold on a phone. */
.lede {
  line-height: 1.6;
}

/* Two columns from the md breakpoint up, rather than one 78ch column with half
   the page empty beside it - „tekst w instrukcji ma ograniczoną szerokość, inną
   niż okno i wygląda to dziwnie”. The cap was there to keep a readable measure,
   and a column of this page's 1300px is still about the 78ch it used to be, so
   the paragraph now reaches the same edges as the cards above and below it
   without any line getting longer. */
@media (min-width: 960px) {
  .lede {
    column-count: 2;
    column-gap: 40px;
  }
}

/* ---- the three steps ---- */

.steps--done {
  border-color: rgba(var(--v-theme-success), 0.5);
}

.steps__list {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 6px;
  list-style: none;
  margin: 0;
  padding: 0;
}

.step {
  align-items: center;
  color: rgba(var(--v-theme-on-surface), 0.87);
  display: flex;
  font-size: 0.875rem;
  gap: 6px;
  line-height: 1.4;
}

.step__sep {
  color: rgba(var(--v-theme-on-surface), 0.3);
  margin-right: 2px;
}

/* The number, and the tick that replaces it. Same box either way, so the row
   does not shift as the reader works through it. */
.step__badge {
  align-items: center;
  background: rgba(var(--v-theme-on-surface), 0.08);
  border-radius: 50%;
  color: rgba(var(--v-theme-on-surface), 0.6);
  display: inline-flex;
  flex: 0 0 auto;
  font-size: 0.75rem;
  font-weight: 700;
  height: 22px;
  justify-content: center;
  width: 22px;
}

.step--done .step__badge,
.detail--done .step__badge {
  background: rgb(var(--v-theme-success));
  color: rgb(var(--v-theme-on-success));
}

.step--done .step__label {
  color: rgba(var(--v-theme-on-surface), 0.55);
}

/* One column per step, side by side in the strip's order. `auto-fit` rather
   than a fixed three: the panel is open by default, so it has to survive a
   375px phone as well as a 1300px page, and the columns fold to two and then
   to one on their own. `min(240px, 100%)` keeps that fold from overflowing a
   card narrower than a column's minimum. The numbering lives in the badges
   now, hence no list marker and no room reserved for one. */
.steps__detail {
  color: rgba(var(--v-theme-on-surface), 0.7);
  display: grid;
  font-size: 0.8125rem;
  gap: 12px 24px;
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
  line-height: 1.55;
  list-style: none;
  margin: 0;
  padding: 0;
}

.detail__head {
  align-items: center;
  color: rgba(var(--v-theme-on-surface), 0.87);
  display: flex;
  gap: 6px;
  margin-bottom: 2px;
}

/* Fades with the step it explains, the same way the strip's label does. */
.detail--done,
.detail--done .detail__head {
  color: rgba(var(--v-theme-on-surface), 0.55);
}
</style>
