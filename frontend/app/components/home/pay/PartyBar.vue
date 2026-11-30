<template>
  <!-- The total as one bar cut by party, each cut solid for what documents
       show and hatched for what is estimated: the phone's picture of the
       money, where the mosaic would be a block of colour taller than the
       screen (board round zarobki-2025-r1, decision on 2026-11-30). The
       party table under it is the same data in words. -->
  <div class="pbar" aria-hidden="true">
    <div class="pbar__bar">
      <span
        v-for="seg in segments"
        :key="seg.key"
        class="pbar__seg"
        :style="{ flexGrow: seg.total, '--fill': seg.fill }"
      >
        <span
          v-if="seg.documented"
          class="pbar__part"
          :style="{ flexGrow: seg.documented }"
        />
        <span
          v-if="seg.estimated"
          class="pbar__part pbar__part--est"
          :style="{ flexGrow: seg.estimated }"
        />
      </span>
    </div>
    <div class="pbar__labels">
      <span
        v-for="seg in segments"
        :key="seg.key"
        class="pbar__label"
        :class="{ 'pbar__label--none': !seg.fits }"
        :style="{ flexGrow: seg.total }"
      >
        <strong>{{ seg.label }}</strong>
        {{ Math.round(seg.share * 100) }}%
      </span>
    </div>
    <p class="pbar__legend">
      <span class="pbar__key">
        <span class="pbar__swatch" />
        z dokumentów
      </span>
      <span class="pbar__key">
        <span class="pbar__swatch pbar__swatch--est" />
        szacowane
      </span>
    </p>
  </div>
</template>

<script setup lang="ts">
import { coalitionPartyPaint, type PaySummary } from "~~/shared/coalitionPay";

const { summary } = defineProps<{ summary: PaySummary }>();

/** The narrowest phone's bar, 320 less the page's insets. */
const NARROWEST = 288;

const segments = computed(() =>
  summary.parties
    .filter((row) => row.total > 0)
    .map((row) => {
      const label = row.party;
      const share = summary.total ? row.total / summary.total : 0;
      return {
        key: row.party,
        label,
        total: row.total,
        documented: row.documentedTotal,
        estimated: row.total - row.documentedTotal,
        // As the mosaic and the chips paint them.
        fill: coalitionPartyPaint(row.party).background,
        share,
        // „KO 50%” at about 8px a letter, where the segment holds it even
        // on the narrowest phone; the rest are read off the table.
        fits: share * NARROWEST >= (label.length + 5) * 8,
      };
    }),
);
</script>

<style scoped>
.pbar {
  --pbar-hatch: repeating-linear-gradient(
    -45deg,
    rgba(var(--v-theme-surface), 0.62) 0 2px,
    transparent 2px 5px
  );
}

.pbar__bar {
  border-radius: 4px;
  display: flex;
  gap: 2px;
  height: 32px;
  overflow: hidden;
}

.pbar__seg {
  display: flex;
  flex: 1 1 0;
  min-width: 3px;
}

/* `background`, not a colour: Trzecia Droga's fill is stripes. */
.pbar__part {
  background: var(--fill);
  flex: 1 1 0;
}

.pbar__part--est {
  background: var(--pbar-hatch), var(--fill);
}

/* Laid out like the bar, so each label starts where its segment does. */
.pbar__labels {
  display: flex;
  gap: 2px;
  margin-top: 6px;
  overflow: hidden;
}

.pbar__label {
  color: rgb(var(--v-theme-ink-neutral));
  flex: 1 1 0;
  font-size: 14px;
  font-variant-numeric: tabular-nums;
  min-width: 3px;
  white-space: nowrap;
}

.pbar__label strong {
  color: rgb(var(--v-theme-ink-strong));
  margin-right: 2px;
}

.pbar__label--none {
  visibility: hidden;
}

.pbar__legend {
  color: rgb(var(--v-theme-ink-neutral));
  display: flex;
  flex-wrap: wrap;
  font-size: 14px;
  gap: 4px 20px;
  margin: 12px 0 0;
}

.pbar__key {
  align-items: center;
  display: inline-flex;
  gap: 8px;
}

.pbar__swatch {
  background-color: rgb(var(--v-theme-ink-neutral));
  border-radius: 2px;
  display: inline-block;
  height: 12px;
  width: 20px;
}

.pbar__swatch--est {
  background-image: var(--pbar-hatch);
}
</style>
