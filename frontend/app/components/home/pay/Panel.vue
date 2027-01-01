<template>
  <!-- The explorer's 2025 pay panel (board rounds zarobki-2025-r1 to r5,
       decisions on 2026-11-30): the total and its facts, the money drawn as
       a mosaic of people (a party bar on a phone), and the parties' sums.
       The people themselves are in the side column (HomePaySide). -->
  <section data-testid="home-pay" class="payc" aria-labelledby="payc-title">
    <header>
      <p class="payc__kicker">Ludzie koalicji w&nbsp;spółkach państwowych</p>
      <div class="payc__head">
        <h2 id="payc-title" class="payc__title">
          Ile politycy zarobili w&nbsp;2025&nbsp;roku w&nbsp;SSP
        </h2>
        <InfoBubble label="Ile politycy zarobili w 2025 roku w SSP">{{
          METHOD
        }}</InfoBubble>
      </div>
      <p class="payc__lead">{{ lead }}</p>
    </header>

    <div class="payc__grid">
      <div class="payc__top">
        <!-- „ok.”: about half the sum is estimated, and a sum with any
             estimate in it is printed as one, like every row under it. -->
        <p class="payc__figure">
          <span class="payc__unit">ok.</span>
          <span>{{ totalFigure }}</span>
          <span class="payc__unit">{{ totalUnit }}</span>
        </p>
        <p class="payc__caption">zarobili w&nbsp;2025 roku</p>
        <ul class="payc__facts" role="list">
          <li v-for="fact in facts" :key="fact.label">
            <span class="payc__fact-figure">{{ fact.figure }}</span>
            <span>{{ fact.label }}</span>
          </li>
        </ul>
      </div>

      <!-- The picture of the money, for the eye only: a screen reader gets
           the same people from the list under it, the parties from the
           table. -->
      <figure class="payc__map" aria-hidden="true">
        <!-- The mosaic from a computer's width; a phone gets the money as
             one bar cut by party, as tall as a line, not a screen of colour
             (decision on 2026-11-30). -->
        <HomePayMosaic class="payc__mosaic" :rows="paidRows" @pick="pick" />
        <HomePayPartyBar class="payc__partybar" :summary />
        <figcaption class="payc__map-caption">
          <span>Pole to osoba, jego wielkość to zarobki.</span>
        </figcaption>
      </figure>

      <div class="payc__parties">
        <h3 id="payc-parties" class="payc__h3">Według partii</h3>
        <!-- The count is of the people paid in 2025, so the average is the
             total over it, as a reader checking the sums expects. -->
        <table class="payc__table" aria-labelledby="payc-parties">
          <thead>
            <tr>
              <th scope="col"><span class="d-sr-only">partia</span></th>
              <th scope="col" class="payc__num">osoby</th>
              <th scope="col" class="payc__num">razem</th>
              <th scope="col" class="payc__num">średnio</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="line in summary.parties" :key="line.party">
              <th scope="row" class="payc__party">
                <span class="payc__chips">
                  <PartyChip
                    :party="line.party"
                    :paint="coalitionPartyPaint(line.party)"
                  />
                </span>
              </th>
              <td class="payc__num">{{ count(line.paid) }}</td>
              <td class="payc__num payc__strong">
                {{ line.paid ? bare(line.total) : "-" }}
              </td>
              <td class="payc__num">
                {{ line.paid ? bare(line.average) : "-" }}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <p class="payc__note">Stan na {{ asOf }}.</p>

    <!-- A tile or a name in the list clicked: who it is, the figure and its
         proof. -->
    <!-- Named on the overlay's root, which carries role="dialog"; the focus
         goes back to the name or tile that opened it. -->
    <v-bottom-sheet
      v-model="sheet"
      max-width="720"
      :aria-label="picked?.person.name"
      @after-leave="restoreFocus"
    >
      <v-card v-if="picked" rounded="t-xl" class="payc-sheet">
        <div class="payc-sheet__head">
          <div class="payc-sheet__who">
            <p class="payc-sheet__name">{{ picked.person.name }}</p>
            <div class="payc-sheet__chips">
              <PartyChip
                :party="picked.person.party"
                :paint="coalitionPartyPaint(picked.person.party)"
              />
            </div>
            <p class="payc-sheet__seat">
              <HomePaySeatLine :row="picked" />
            </p>
          </div>
          <v-btn
            :icon="mdiClose"
            variant="text"
            aria-label="Zamknij"
            @click="sheet = false"
          />
        </div>
        <!-- A name in the list can be someone unpaid in 2025: what the row
             says instead of a figure, and no proof. -->
        <p class="payc-sheet__pay">
          <template v-if="picked.pay > 0">
            {{ formatPay(picked.pay, picked.documented) }}
            <span>w&nbsp;2025</span>
          </template>
          <span v-else>{{ unpaidLabel(picked.person) }}</span>
        </p>
        <HomePayProof v-if="picked.pay > 0" :items="itemsOf(picked)" />
        <v-btn
          :to="picked.href"
          block
          variant="outlined"
          rounded="lg"
          height="48"
          class="text-none payc-sheet__profile"
          :append-icon="mdiChevronRight"
        >
          Zobacz profil
        </v-btn>
      </v-card>
    </v-bottom-sheet>
  </section>
</template>

<script setup lang="ts">
import { mdiChevronRight, mdiClose } from "@mdi/js";
import {
  PAY_AS_OF,
  formatMillions,
  formatPay,
  formatThousands,
  coalitionPartyPaint,
  unpaidLabel,
  type PayCompany,
  type PayRow,
  type PaySummary,
} from "~~/shared/coalitionPay";

const { summary } = defineProps<{ summary: PaySummary }>();

const METHOD =
  "Osoby związane z partiami koalicji, które od 13.12.2023 weszły do zarządu lub rady spółki z udziałem państwa albo dostały prokurę. Kwoty brutto za 2025 rok; z oświadczeń majątkowych tak, jak je wpisano: dochód, czasem netto. Z dokumentów: sprawozdania spółek o wynagrodzeniach, oświadczenia majątkowe i uchwały o wynagrodzeniach. Reszta, oznaczona „ok.”, to szacunki: z widełek w uchwałach, z oświadczenia innej osoby z tego samego organu albo z podobnych posad.";

/** The entries Rzeczpospolita printed: one man twice, 218 people, but 219
 * is the number everybody quotes (decision on 2026-11-30). */
const RZ_PRINTED = 219;

const COUNT = new Intl.NumberFormat("pl-PL");

function count(value: number): string {
  return COUNT.format(value);
}

/** Glues a figure to its unit, so a line never ends on „39 tys.” with the
 * „zł” alone under it. */
function nb(text: string): string {
  return text.replace(/ /g, "\u00a0");
}

/** Keeps a one-letter word („i”, „w”, „z”) off the end of a line, as Polish
 * type does; twice, for two in a row. */
function glue(text: string): string {
  const once = (value: string) =>
    value.replace(/(^|\s)([aiouwzAIOUWZ]) /g, "$1$2\u00a0");
  return once(once(text));
}

/** „18,3 mln”, „181 tys.”: the party table's columns, where the „zł” of
 * every cell would only crowd a phone's width. */
function bare(value: number): string {
  const figure =
    value >= 1_000_000 ? formatMillions(value) : formatThousands(value);
  return nb(figure.replace(/\s*zł$/, ""));
}

const lead = computed(() =>
  glue(
    `Rzeczpospolita podała ${RZ_PRINTED} nazwisk. Mamy ${count(summary.people)} i ich zarobki.`,
  ),
);

const totalParts = computed(() => {
  // The formatters glue a figure to its unit with no-break spaces.
  const [figure = "", ...unit] = formatMillions(summary.total).split(/\s+/);
  return { figure, unit: unit.join("\u00a0") };
});
const totalFigure = computed(() => totalParts.value.figure);
const totalUnit = computed(() => totalParts.value.unit);

const facts = computed(() => [
  {
    figure: count(summary.people),
    label: plural(summary.people, "osoba", "osoby", "osób"),
  },
  { figure: count(summary.paid), label: glue("z pensją w 2025") },
  { figure: count(summary.onBoard), label: "wciąż na stanowisku" },
  {
    figure: `${Math.round(summary.documentedShare * 100)}%`,
    label: glue("kwoty z dokumentów"),
  },
]);

const companies = computed(
  () =>
    new Map<string, PayCompany>(
      summary.companies.map((row) => [row.krs, row.company]),
    ),
);

const paidRows = computed(() => summary.rows.filter((row) => row.pay > 0));

const asOf = computed(() => PAY_AS_OF.split("-").reverse().join("."));

function itemsOf(row: PayRow) {
  return row.person.seats
    .filter((seat) => seat.pay > 0)
    .sort((a, b) => b.pay - a.pay)
    .map((seat) => ({
      seat,
      company: companies.value.get(seat.krs) ?? row.company,
    }));
}

/** The card's person, set by a tile here or a name in the side list
 * (`usePayPick`). `picked` keeps the row while the sheet slides away. */
const pickedId = usePayPick();
const picked = ref<PayRow | null>(null);
const sheet = ref(false);

// Closed whenever the panel is set up or goes: a card left open by its
// „Zobacz profil” would otherwise stay picked, and picking the same person
// back on the home page would change nothing.
pickedId.value = null;
onBeforeUnmount(() => {
  pickedId.value = null;
});

/** What had the focus when the card opened: the name or the tile. */
let returnTo: HTMLElement | null = null;

watch(pickedId, (id) => {
  if (!id) {
    sheet.value = false;
    return;
  }
  returnTo =
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null;
  picked.value = summary.rows.find((row) => row.person.id === id) ?? null;
  sheet.value = picked.value !== null;
});

watch(sheet, (open) => {
  if (!open) pickedId.value = null;
});

function restoreFocus() {
  returnTo?.focus({ preventScroll: true });
  returnTo = null;
}

function pick(row: PayRow) {
  pickedId.value = row.person.id;
}
</script>

<style scoped>
.payc {
  color: rgb(var(--v-theme-ink-strong));
}

.payc__kicker {
  color: rgb(var(--v-theme-ink-sage));
  font-size: 13px;
  font-weight: 500;
  letter-spacing: 0.01em;
  margin: 0 0 4px;
}

/* The title inline, so the (i) follows its last word rather than taking
   a line of its own on a phone. In the steps of the other panels' titles
   (home/Heading.vue), under the page's headline. */
.payc__head {
  font-size: 20px;
  line-height: 1.15;
  text-wrap: balance;
}

.payc__head :deep(.sec-head__info) {
  margin-left: 6px;
}

.payc__title {
  display: inline;
  font-size: inherit;
  font-weight: 700;
  letter-spacing: -0.01em;
  line-height: inherit;
  margin: 0;
}

.payc__lead {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 15px;
  line-height: 1.5;
  margin: 8px 0 0;
  max-width: 60ch;
  text-wrap: pretty;
}

/* A phone: the total, the mosaic, then the parties. A computer: the total
   over the parties in a ledger column, the mosaic beside both. */
.payc__grid {
  display: grid;
  gap: 24px;
  grid-template-areas:
    "top"
    "map"
    "parties";
  grid-template-columns: minmax(0, 1fr);
  margin-top: 24px;
}

.payc__top {
  grid-area: top;
}

.payc__map {
  grid-area: map;
  margin: 0;
}

.payc__parties {
  grid-area: parties;
}

.payc__figure {
  align-items: baseline;
  display: flex;
  flex-wrap: wrap;
  font-size: 52px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  gap: 0 8px;
  letter-spacing: -0.03em;
  line-height: 1;
  margin: 0;
}

.payc__unit {
  font-size: 22px;
  font-weight: 500;
  letter-spacing: 0;
}

.payc__caption {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 15px;
  margin: 6px 0 0;
}

/* The facts two by two on a phone, so the mosaic starts on the first
   screen; a ledger with the figures in one column on a computer. */
.payc__facts {
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
  column-gap: 16px;
  display: grid;
  font-size: 15px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  list-style: none;
  margin: 16px 0 0;
  padding: 0;
}

.payc__facts li {
  align-items: baseline;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
  display: flex;
  gap: 6px;
  line-height: 1.35;
  padding: 6px 0;
}

.payc__fact-figure {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  text-align: right;
}

.payc__map-caption {
  color: rgb(var(--v-theme-ink-neutral));
  display: none;
  flex-wrap: wrap;
  font-size: 13px;
  gap: 2px 16px;
  line-height: 1.4;
  margin-top: 6px;
}

/* The mosaic from a computer's width, the party bar under it. */
.payc__mosaic {
  display: none;
}

@media (min-width: 960px) {
  .payc__mosaic {
    display: block;
  }

  .payc__partybar {
    display: none;
  }

  .payc__map-caption {
    display: flex;
  }
}

.payc__h3 {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.005em;
  line-height: 1.3;
  margin: 0;
}

.payc__table {
  border-collapse: collapse;
  font-size: 15px;
  margin-top: 8px;
  width: 100%;
}

.payc__table th,
.payc__table td {
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
  padding: 5px 0;
}

.payc__table thead th {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 12px;
  font-weight: 500;
  padding-top: 0;
}

.payc__party {
  font-weight: 400;
  text-align: left;
}

.payc__chips {
  display: inline-flex;
  flex-wrap: wrap;
  font-size: 13px;
  gap: 4px;
  line-height: 18px;
  vertical-align: middle;
}

.payc__table .payc__num {
  font-variant-numeric: tabular-nums;
  padding-left: 10px;
  text-align: right;
  white-space: nowrap;
}

.payc__strong {
  font-weight: 700;
}

.payc__note {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 13px;
  margin: 20px 0 0;
}

.payc-sheet {
  max-height: 88vh;
  overflow-y: auto;
  padding: 12px 16px 20px;
}

.payc-sheet__head {
  align-items: flex-start;
  display: flex;
  gap: 8px;
  justify-content: space-between;
}

.payc-sheet__who {
  min-width: 0;
}

.payc-sheet__name {
  font-size: 18px;
  font-weight: 700;
  line-height: 1.3;
  margin: 4px 0 0;
}

.payc-sheet__chips {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  font-size: 12px;
  gap: 6px;
  margin-top: 6px;
}

.payc-sheet__seat {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 13px;
  margin: 6px 0 0;
}

.payc-sheet__pay {
  font-size: 28px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  letter-spacing: -0.01em;
  margin: 12px 0;
}

.payc-sheet__pay span {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 15px;
  font-weight: 400;
  letter-spacing: 0;
}

.payc-sheet__profile {
  letter-spacing: 0;
  margin-top: 16px;
}

@media (min-width: 600px) {
  .payc__head {
    font-size: 24px;
  }
}

@media (min-width: 960px) {
  .payc__head {
    font-size: 32px;
  }
}

/* In the explorer's column from 1280 px: the total and its facts beside the
   parties' table, the mosaic under both, as wide as the column. Narrower,
   the table has no room beside the total. */
@media (min-width: 1280px) {
  .payc__grid {
    column-gap: 40px;
    grid-template-areas:
      "top parties"
      "map map";
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    margin-top: 24px;
    row-gap: 32px;
  }

  .payc__figure {
    font-size: 64px;
  }

  .payc__unit {
    font-size: 26px;
  }

  .payc__facts li {
    display: grid;
    gap: 12px;
    grid-template-columns: 3.25rem minmax(0, 1fr);
  }

  .payc__facts {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
