<template>
  <li class="prow">
    <div class="prow__line">
      <span class="prow__rank">{{ row.pay > 0 ? row.rank : "" }}</span>
      <div class="prow__who">
        <!-- The name opens the person's card, as their tile does (decision
             on 2026-11-30); a modified click is the browser's, a new tab of
             their page. -->
        <a
          :href="row.href"
          class="prow__name link-plain"
          aria-haspopup="dialog"
          @click="openCard"
        >
          {{ row.person.name }}
        </a>
        <PartyChip
          class="prow__chip"
          :party="row.person.party"
          :paint="coalitionPartyPaint(row.person.party)"
        />
      </div>
      <p class="prow__seat"><HomePaySeatLine :row /></p>
      <!-- The figure is the way to its proof: the document, or what the
           estimate rests on. The label says what the printed figure is: a
           sum with any estimate in it is an estimate. -->
      <button
        v-if="row.pay > 0"
        type="button"
        class="prow__pay"
        :aria-expanded="open"
        :aria-controls="open ? panelId : undefined"
        @click="emit('toggle')"
      >
        <span class="prow__amount">
          {{ formatPay(row.pay, row.documented) }}
        </span>
        <span class="prow__proof">
          {{ row.documented ? "Dokument" : "Szacunek" }}
          <v-icon :icon="mdiChevronDown" size="16" class="prow__chevron" />
        </span>
      </button>
      <span v-else class="prow__pay prow__pay--none">
        <span class="prow__amount prow__amount--none">{{ unpaid }}</span>
        <span class="prow__proof" aria-hidden="true" />
      </span>
    </div>
    <Transition name="prow-panel">
      <div v-if="open" :id="panelId" class="prow__panel">
        <HomePayProof :items />
      </div>
    </Transition>
  </li>
</template>

<script setup lang="ts">
import { mdiChevronDown } from "@mdi/js";
import {
  coalitionPartyPaint,
  formatPay,
  unpaidLabel,
  type PayCompany,
  type PayRow,
} from "~~/shared/coalitionPay";

const { row, companies } = defineProps<{
  row: PayRow;
  open: boolean;
  /** Every company by KRS, for the names of a person's other seats. */
  companies: Map<string, PayCompany>;
}>();

const emit = defineEmits<{
  toggle: [];
  /** The name clicked: the page opens the person's card. */
  pick: [];
}>();

function openCard(event: MouseEvent) {
  if (
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.shiftKey ||
    event.altKey
  )
    return;
  event.preventDefault();
  emit("pick");
}

const panelId = computed(() => `payc-proof-${row.person.id}`);

const items = computed(() =>
  row.person.seats
    .filter((seat) => seat.pay > 0)
    .sort((a, b) => b.pay - a.pay)
    .map((seat) => ({
      seat,
      company: companies.get(seat.krs) ?? row.company,
    })),
);

/** Why a person on the list has no 2025 figure: every seat came after the
 * year, or every one ended before it. */
const unpaid = computed(() => unpaidLabel(row.person));
</script>

<style scoped>
.prow {
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
}

/* The person over the seat, the figure beside both: the list lives in the
   explorer's side column on a computer and full width on a phone. */
.prow__line {
  align-items: center;
  column-gap: 12px;
  display: grid;
  grid-template-areas:
    "rank who pay"
    ". seat pay";
  grid-template-columns: 24px minmax(0, 1fr) auto;
  padding: 8px 0;
  row-gap: 2px;
}

.prow__rank {
  align-self: start;
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 13px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  grid-area: rank;
  line-height: 20px;
  padding-top: 1px;
  text-align: right;
}

.prow__who {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  grid-area: who;
  min-width: 0;
}

.prow__name {
  font-size: 15px;
  font-weight: 500;
  line-height: 20px;
  overflow-wrap: anywhere;
  padding: 1px 0;
  position: relative;
}

/* 44px to a finger, above and below the name: the meta line under it is
   not a control, so nothing else is under the larger target. */
.prow__name::after {
  content: "";
  inset: -11px 0;
  position: absolute;
}

.prow__name:focus-visible {
  border-radius: 2px;
  outline: 2px solid rgb(var(--v-theme-ink-strong));
  outline-offset: 2px;
}

.prow__chip {
  font-size: 12px;
}

.prow__seat {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 13px;
  grid-area: seat;
  line-height: 1.35;
  margin: 0;
  min-width: 0;
  overflow-wrap: anywhere;
}

.prow__pay {
  align-items: flex-end;
  align-self: center;
  border-radius: 8px;
  display: flex;
  flex-direction: column;
  grid-area: pay;
  justify-content: center;
  min-height: 44px;
  padding: 2px 8px;
  text-align: right;
}

button.prow__pay {
  color: inherit;
  cursor: pointer;
  transition: background-color 0.15s ease;
}

button.prow__pay[aria-expanded="true"] {
  background: rgb(var(--v-theme-surface-muted));
}

@media (hover: hover) {
  button.prow__pay:hover {
    background: rgb(var(--v-theme-surface-muted));
  }
}

button.prow__pay:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-strong));
  outline-offset: 1px;
}

button.prow__pay:active {
  transform: scale(0.97);
}

/* No figure: the reason stands where the figure would, in the figure's
   column, and the proof label's place is kept empty on a computer. */
.prow__pay--none {
  justify-self: end;
}

.prow__pay--none .prow__proof {
  display: none;
}

.prow__amount--none {
  color: rgb(var(--v-theme-ink-neutral));
}

.prow__amount {
  font-size: 15px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  line-height: 22px;
  white-space: nowrap;
}

.prow__proof {
  align-items: center;
  color: rgb(var(--v-theme-ink-info));
  display: inline-flex;
  font-size: 13px;
  font-weight: 500;
  gap: 2px;
  line-height: 18px;
}

.prow__chevron {
  transition: transform 0.15s cubic-bezier(0.23, 1, 0.32, 1);
}

[aria-expanded="true"] .prow__chevron {
  transform: rotate(180deg);
}

.prow__panel {
  padding: 4px 0 16px;
}

.prow-panel-enter-active {
  transition:
    opacity 0.2s cubic-bezier(0.23, 1, 0.32, 1),
    transform 0.2s cubic-bezier(0.23, 1, 0.32, 1);
}

.prow-panel-enter-from {
  opacity: 0;
  transform: translateY(-4px);
}

.prow-panel-leave-active {
  transition: opacity 0.12s ease-out;
}

.prow-panel-leave-to {
  opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
  .prow-panel-enter-from {
    transform: none;
  }

  button.prow__pay:active {
    transform: none;
  }
}
</style>
