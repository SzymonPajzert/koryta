<template>
  <!-- The people of the 2025 pay panel, in the explorer's side column: the
       top ten, then everybody, found by name, company or party, each figure
       opening its document in place. -->
  <div ref="root" class="payc payc--side" data-testid="home-pay-side">
    <div class="payc__people">
      <div class="payc__people-head">
        <h3
          id="payc-people"
          ref="peopleHead"
          class="payc__h3 payc__people-title"
          tabindex="-1"
        >
          Najwięcej zarobili
        </h3>
      </div>
      <!-- Found by name or company from the start: a reader of the list
           comes for one person, and typing opens the whole list. Party
           filters and 50 a page once it is open; a party's list leaves out
           anybody whose party is not shown. -->
      <div class="payc__filters">
        <v-text-field
          v-model="query"
          :prepend-inner-icon="mdiMagnify"
          placeholder="Szukaj osoby lub spółki"
          aria-label="Szukaj osoby lub spółki"
          variant="outlined"
          density="comfortable"
          rounded="lg"
          clearable
          hide-details
          class="payc__search"
        />
        <!-- The site's party chips as the filter: a picked one wears a tick,
             the rest fade; picking one opens the whole list of its people. -->
        <div class="payc__party-filter" role="group" aria-label="Partia">
          <button
            v-for="party in filterParties"
            :key="party"
            type="button"
            class="payc__party-toggle"
            :class="{
              'payc__party-toggle--on': partyFilter === party,
              'payc__party-toggle--off': partyFilter && partyFilter !== party,
            }"
            :aria-pressed="partyFilter === party"
            @click="pickParty(party)"
          >
            <v-icon
              v-if="partyFilter === party"
              :icon="mdiCheck"
              size="16"
              class="payc__party-tick"
            />
            <PartyChip :party :paint="coalitionPartyPaint(party)" />
          </button>
        </div>
        <p v-if="all" class="payc__status" role="status">{{ status }}</p>
      </div>
      <ol class="payc__list" role="list">
        <HomePayRow
          v-for="row in shown"
          :key="row.person.id"
          :row
          :companies
          :open="opened.includes(row.person.id)"
          @toggle="toggle(row.person.id)"
          @pick="pickedId = row.person.id"
        />
      </ol>
      <div v-if="all && pages > 1" class="payc__pager">
        <v-btn
          variant="outlined"
          rounded="lg"
          height="44"
          class="text-none"
          :prepend-icon="mdiChevronLeft"
          :disabled="page === 0"
          @click="turn(-1)"
        >
          Poprzednie
        </v-btn>
        <span class="payc__range">
          {{ count(page * PAGE + 1) }}-{{
            count(Math.min((page + 1) * PAGE, listRows.length))
          }}
          z&nbsp;{{ count(listRows.length) }}
        </span>
        <v-btn
          variant="outlined"
          rounded="lg"
          height="44"
          class="text-none"
          :append-icon="mdiChevronRight"
          :disabled="page >= pages - 1"
          @click="turn(1)"
        >
          Następne
        </v-btn>
      </div>
      <v-btn
        v-if="!all"
        data-testid="home-pay-more"
        variant="outlined"
        rounded="lg"
        height="44"
        class="text-none payc__more"
        :append-icon="mdiChevronDown"
        @click="showAll"
      >
        Pokaż wszystkie {{ count(summary.people) }}
        {{ plural(summary.people, "osobę", "osoby", "osób") }}
      </v-btn>
      <v-btn
        v-else
        variant="text"
        rounded="lg"
        height="44"
        class="text-none payc__more"
        :append-icon="mdiChevronUp"
        @click="fold"
      >
        Zwiń listę
      </v-btn>
    </div>
  </div>
</template>

<script setup lang="ts">
import {
  mdiCheck,
  mdiChevronDown,
  mdiChevronLeft,
  mdiChevronRight,
  mdiChevronUp,
  mdiMagnify,
} from "@mdi/js";
import {
  coalitionPartyPaint,
  type CoalitionParty,
  type PayCompany,
  type PaySummary,
} from "~~/shared/coalitionPay";

const { summary } = defineProps<{ summary: PaySummary }>();

const COUNT = new Intl.NumberFormat("pl-PL");

function count(value: number): string {
  return COUNT.format(value);
}

function people(value: number): string {
  return `${count(value)}\u00a0${plural(value, "osoba", "osoby", "osób")}`;
}

const companies = computed(
  () =>
    new Map<string, PayCompany>(
      summary.companies.map((row) => [row.krs, row.company]),
    ),
);

const paidRows = computed(() => summary.rows.filter((row) => row.pay > 0));

const TOP = 10;
const PAGE = 50;
const all = ref(false);
const page = ref(0);
const query = ref<string | null>("");
const partyFilter = ref<CoalitionParty | null>(null);

/** The parties to filter by: those with people shown under them. */
const filterParties = computed(() => summary.parties.map((row) => row.party));

/** A name clicked opens the person's card, which the panel draws. */
const pickedId = usePayPick();

/** Lower case, without diacritics: „Łódź” is found by „lodz”. */
function searchable(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ł/g, "l")
    .replace(/Ł/g, "l")
    .toLowerCase();
}

/** Everybody, by 2025 pay, the unpaid at the end; narrowed by the search
 * and the party. */
const listRows = computed(() => {
  // Every word somewhere in the name or a company: „Szymon Midera” finds
  // Szymon Krzysztof Midera, „Midera Szymon” too.
  const words = searchable(query.value ?? "")
    .split(/\s+/)
    .filter(Boolean);
  return summary.rows.filter((row) => {
    if (partyFilter.value && row.person.party !== partyFilter.value)
      return false;
    if (!words.length) return true;
    const names = [
      row.person.name,
      ...row.person.seats.map(
        (seat) => companies.value.get(seat.krs)?.name ?? "",
      ),
    ].map(searchable);
    return words.every((word) => names.some((name) => name.includes(word)));
  });
});

const pages = computed(() => Math.ceil(listRows.value.length / PAGE));

/** The top ten by rank, so a tie at the cut is shown whole. */
const top = computed(() => paidRows.value.filter((row) => row.rank <= TOP));

const shown = computed(() =>
  all.value
    ? listRows.value.slice(page.value * PAGE, (page.value + 1) * PAGE)
    : top.value,
);

/** What the search and the filter found, said aloud as it changes. */
const status = computed(() => {
  const count = listRows.value.length;
  const where = partyFilter.value ? ` w ${partyFilter.value}` : "";
  if (!count) return `Nikogo nie znaleziono${where}.`;
  return query.value?.trim() || partyFilter.value ? people(count) : "";
});

watch([query, partyFilter], () => {
  page.value = 0;
});

// Typing in the search opens the whole list it searches.
watch(query, (value) => {
  if (value?.trim()) all.value = true;
});

/** A party's people, the whole list of them; the same party again clears
 * the filter. */
function pickParty(party: CoalitionParty) {
  partyFilter.value = partyFilter.value === party ? null : party;
  if (partyFilter.value) all.value = true;
}

/** The proofs open in the list, none to start with (decision on
 * 2026-11-30). */
const opened = ref<string[]>([]);

function toggle(id: string) {
  opened.value = opened.value.includes(id)
    ? opened.value.filter((open) => open !== id)
    : [...opened.value, id];
}

const root = ref<HTMLElement>();
const peopleHead = ref<HTMLElement>();

/** Opens the whole list in place, its first page; the focus goes to the
 * first name past the top ten, where the reader carries on, without moving
 * the page or raising a phone's keyboard. */
async function showAll() {
  const seen = top.value.length;
  all.value = true;
  await nextTick();
  const rows = root.value?.querySelectorAll<HTMLElement>(".payc__list > li");
  rows?.[seen]?.querySelector<HTMLElement>("a")?.focus({ preventScroll: true });
}

/** Back to the top ten, and to their heading: the place the reader was is
 * gone with the rows. */
async function fold() {
  // The top ten are everybody's: the search and the party go with the list.
  query.value = "";
  partyFilter.value = null;
  all.value = false;
  page.value = 0;
  await nextTick();
  peopleHead.value?.scrollIntoView({ block: "start" });
  peopleHead.value?.focus({ preventScroll: true });
}

/** The next or the previous 50, read from their heading. */
async function turn(step: number) {
  page.value = Math.min(Math.max(0, page.value + step), pages.value - 1);
  await nextTick();
  peopleHead.value?.scrollIntoView({ block: "start" });
  peopleHead.value?.focus({ preventScroll: true });
}
</script>

<style scoped>
.payc {
  color: rgb(var(--v-theme-ink-strong));
}

.payc__filters {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 16px;
  margin-top: 12px;
}

.payc__search {
  flex: 1 1 280px;
  max-width: 420px;
}

.payc__party-filter {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  font-size: 14px;
  gap: 0 4px;
}

/* A thumb's 44px around each chip; the chip itself stays the site's. */
.payc__party-toggle {
  align-items: center;
  border-radius: 8px;
  display: inline-flex;
  gap: 2px;
  min-height: 44px;
  padding: 0 4px;
  transition: opacity 0.15s ease;
}

.payc__party-toggle:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-strong));
  outline-offset: -2px;
}

.payc__party-toggle--off {
  opacity: 0.45;
}

.payc__party-toggle--off:hover {
  opacity: 0.8;
}

.payc__party-tick {
  color: rgb(var(--v-theme-ink-strong));
}

.payc__status {
  color: rgb(var(--v-theme-ink-neutral));
  flex-basis: 100%;
  font-size: 15px;
  margin: 0;
  min-height: 1px;
}

.payc__pager {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 8px 12px;
  justify-content: space-between;
  margin-top: 16px;
}

.payc__pager .v-btn {
  letter-spacing: 0;
}

.payc__range {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}

/* A phone: the range on its own line, the two buttons sharing the next. */
@media (max-width: 599.98px) {
  .payc__range {
    flex-basis: 100%;
    order: -1;
    text-align: center;
  }

  .payc__pager .v-btn {
    flex: 1 1 0;
  }
}

.payc__h3 {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.005em;
  line-height: 1.3;
  margin: 0;
}

/* Under the panel on a phone; under the tabs in the side column. */
.payc__people {
  margin-top: 32px;
}

@media (min-width: 960px) {
  .payc__people {
    margin-top: 16px;
  }
}

.payc__people-head {
  align-items: baseline;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 16px;
  justify-content: space-between;
}

/* Where „Zwiń listę” leaves the reader: clear of the sticky top bar. */
.payc__people-title {
  scroll-margin-top: 88px;
}

.payc__people-title:focus:not(:focus-visible) {
  outline: none;
}

.payc__list {
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
  list-style: none;
  margin: 8px 0 0;
  padding: 0;
}

.payc__more {
  letter-spacing: 0;
  margin-top: 16px;
  width: 100%;
}

@media (min-width: 600px) and (max-width: 959.98px) {
  .payc__more {
    width: auto;
  }
}
</style>
