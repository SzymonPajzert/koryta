<template>
  <!-- Where a figure comes from, seat by seat: the crop of the document with
       its title and the way to the whole document, or what an estimate rests
       on. Every 2025 figure on the page opens one of these (decision on
       2026-11-29). -->
  <div class="proof">
    <div v-for="item in items" :key="keyOf(item.seat)" class="proof__item">
      <p v-if="items.length > 1" class="proof__seat">
        <span>{{ glue(`${item.company.name} · ${item.seat.role}`) }}</span>
        <span class="proof__seat-pay">
          {{ formatPay(item.seat.pay, isDocumented(item.seat)) }}
        </span>
      </p>

      <div class="proof__text">
        <p v-if="!isDocumented(item.seat)" class="proof__estimate">
          <strong>Szacunek</strong> {{ glue(estimateBasis(item.seat)) }}.
        </p>
        <p
          v-if="item.seat.evidence || isDocumented(item.seat)"
          class="proof__title"
        >
          {{
            glue(
              item.seat.evidence?.title ??
                sentence(PAY_BASES[item.seat.basis].label),
            )
          }}
        </p>
        <p v-if="item.seat.evidence?.reading" class="proof__reading">
          {{ glue(sentence(item.seat.evidence.reading)) }}
        </p>
        <p v-if="pending(item.seat)" class="proof__pending">
          {{ pending(item.seat) }}
        </p>
      </div>

      <!-- The site's crop reader, as on /oswiadczenia: the crop whole where
           the panel is wide enough to read it so, else as tall as its print
           is legible and moved along, opened at its right end, where a pay
           table's total and a declaration's amount are. -->
      <div v-if="cropOf(item.seat)" class="proof__crop">
        <OswiadczeniaCrop
          :src="cropOf(item.seat)!"
          :width="item.seat.evidence!.width ?? CROP_WIDTH"
          :height="item.seat.evidence!.height ?? CROP_HEIGHT"
          :alt="item.seat.evidence!.title"
          :min-height="readable(item.seat)"
          :readable-height="readable(item.seat)"
          :shown="0.45"
          :max-scale="1"
          :start="prose(item.seat) ? 'start' : 'end'"
          @error="failed.add(keyOf(item.seat))"
        />
      </div>

      <!-- Under the crop on a phone, so the proof comes before the way out;
           beside the title on a computer. -->
      <div v-if="item.seat.evidence" class="proof__actions">
        <v-btn
          :href="item.seat.evidence.url"
          target="_blank"
          rel="noopener"
          color="primary"
          variant="flat"
          rounded="lg"
          class="text-none proof__btn"
          :append-icon="mdiOpenInNew"
          :text="openLabel(item.seat.evidence.url)"
        />
        <v-btn
          v-if="item.seat.evidence.page"
          :href="item.seat.evidence.page"
          target="_blank"
          rel="noopener"
          variant="text"
          rounded="lg"
          class="text-none proof__btn"
          :append-icon="mdiOpenInNew"
          text="Źródło"
        />
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { mdiOpenInNew } from "@mdi/js";
import { payCropUrl } from "~~/shared/payEvidence";
import {
  PAY_BASES,
  formatPay,
  isDocumented,
  type PayCompany,
  type PaySeat,
} from "~~/shared/coalitionPay";

defineProps<{
  /** The person's seats with pay in 2025, largest first. */
  items: { seat: PaySeat; company: PayCompany }[];
}>();

/** Crops that did not load: their seat says the crop is still to come. */
const failed = reactive(new Set<string>());

function keyOf(seat: PaySeat): string {
  return `${seat.krs}-${seat.role}-${seat.start}`;
}

/** The job cuts crops 1200px wide; a strip of a page is about 370 tall. */
const CROP_WIDTH = 1200;
const CROP_HEIGHT = 370;

/** How tall a crop is drawn at the least: a strip of a page at about 200px,
 * a whole page at about half its size, so its print stays legible on a phone
 * (the reader pans what is wider than the column). */
function readable(seat: PaySeat): number {
  return Math.max(200, 0.5 * (seat.evidence?.height ?? CROP_HEIGHT));
}

/** A resolution's paragraph reads from its start; a pay table's figure and a
 * declaration's amount sit at the right end of the marked line. */
function prose(seat: PaySeat): boolean {
  return seat.basis === "uchwała" || seat.basis === "widełki";
}

function cropOf(seat: PaySeat): string | undefined {
  const crop = seat.evidence?.crop;
  return crop && !failed.has(keyOf(seat)) ? payCropUrl(crop) : undefined;
}

/** What is still missing from a document's proof. An estimate with no
 * document has nothing to wait for. */
function pending(seat: PaySeat): string | undefined {
  if (!seat.evidence)
    return isDocumented(seat) ? "Wycinek i link dodamy wkrótce." : undefined;
  if (failed.has(keyOf(seat))) return "Wycinek się nie wczytał.";
  return seat.evidence.crop ? undefined : "Wycinek dodamy wkrótce.";
}

/** A financial statement in the RDF has no address of its own: its link is
 * the RDF search, where the KRS number in the title finds the company. */
function openLabel(url: string): string {
  return url.startsWith("https://rdf-przegladarka.ms.gov.pl/")
    ? "Szukaj sprawozdania"
    : "Otwórz dokument";
}

function sentence(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Keeps a one-letter word („i”, „w”, „z”) off the end of a line, as Polish
 * type does; twice, for two in a row. */
function glue(text: string): string {
  const once = (value: string) =>
    value.replace(/(^|\s)([aiouwzAIOUWZ]) /g, "$1$2\u00a0");
  return once(once(text));
}

/** „z widełek w uchwale” out of „szacunek z widełek w uchwale”: the word
 * „Szacunek” is set apart in front of it. */
function estimateBasis(seat: PaySeat): string {
  const label = PAY_BASES[seat.basis].label;
  return label.startsWith("szacunek ")
    ? label.slice("szacunek ".length)
    : label;
}
</script>

<style scoped>
/* A muted desk the document lies on, so the crop reads as paper. */
.proof {
  background: rgb(var(--v-theme-surface-muted));
  border-radius: 10px;
  container: proof / inline-size;
  display: grid;
  gap: 20px;
  grid-template-columns: minmax(0, 1fr);
  padding: 16px;
}

/* A phone: what the document is, the crop, then the way to the whole. */
.proof__item {
  display: grid;
  grid-template-areas:
    "seat"
    "text"
    "crop"
    "actions";
  grid-template-columns: minmax(0, 1fr);
}

/* The seat heads its item, at the row's size: the parts of the row's figure
   read as its parts, the document's title under each. */
.proof__seat {
  align-items: baseline;
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
  display: flex;
  flex-wrap: wrap;
  font-size: 15px;
  font-weight: 600;
  gap: 4px 12px;
  grid-area: seat;
  justify-content: space-between;
  margin: 0 0 10px;
  padding-bottom: 8px;
}

.proof__seat-pay {
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  margin-left: auto;
  white-space: nowrap;
}

.proof__text {
  grid-area: text;
  min-width: 0;
}

.proof__title,
.proof__estimate {
  font-size: 15px;
  line-height: 1.4;
  margin: 0;
  text-wrap: pretty;
}

.proof__title {
  font-weight: 700;
}

.proof__estimate + .proof__title {
  margin-top: 6px;
}

.proof__reading,
.proof__pending {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 13px;
  line-height: 1.45;
  margin: 2px 0 0;
}

/* The strip runs to the panel's edges on a phone. */
.proof__crop {
  grid-area: crop;
  margin: 12px -16px 0;
}

.proof__actions {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  grid-area: actions;
  margin-top: 12px;
}

.proof__btn {
  letter-spacing: 0;
  min-height: 44px;
}

/* Wide enough for the whole crop: the way to the document beside the
   title, the crop under both. */
@container proof (min-width: 880px) {
  .proof__item {
    column-gap: 24px;
    grid-template-areas:
      "seat seat"
      "text actions"
      "crop crop";
    grid-template-columns: minmax(0, 1fr) auto;
  }

  .proof__actions {
    align-self: start;
    margin-top: 0;
  }

  .proof__crop {
    margin: 12px 0 0;
  }
}
</style>
