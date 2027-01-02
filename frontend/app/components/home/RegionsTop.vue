<template>
  <!-- Beside the home map until a powiat is picked: where most of the people
       are (decision on 2026-10-23). A row picks its powiat as its patch of
       the map does. -->
  <v-card
    v-if="rows.length || waiting"
    border
    class="pt-2 mt-2 mx-auto"
    max-width="400"
    rounded="lg"
    data-testid="home-side-panel"
  >
    <v-card-title
      tag="h3"
      class="regions-top__title d-flex flex-wrap align-center"
    >
      <template v-if="mode === ALL_PARTIES">Najwięcej osób w bazie</template>
      <!-- „Inne” names no party. -->
      <template v-else-if="mode === OTHER_PARTY">
        Najwięcej osób z&nbsp;inną partią
      </template>
      <template v-else>
        Najwięcej osób z&nbsp;partią
        <party-chip v-bind="chip" class="regions-top__party" />
      </template>
    </v-card-title>
    <v-card-subtitle opacity="1" class="text-wrap text-ink-neutral pb-3">
      Powiaty, liczba&nbsp;opublikowanych&nbsp;osób
    </v-card-subtitle>

    <ol class="regions-top__rows" role="list" :aria-busy="waiting">
      <li
        v-for="(row, index) in rows"
        :key="row.region.teryt"
        :class="{ 'regions-top__more': index >= SHOWN_UNDER_MAP }"
      >
        <v-divider />
        <!-- A button, not a link: it changes the column, not the page. Vuetify
             gives the row a tab stop and the keys, but no role. -->
        <v-list-item
          ref="rowEls"
          link
          role="button"
          prepend-gap="12"
          class="regions-top__row"
          :aria-label="`${row.label}: ${polishCounting(row.people, 'osoba', 'osoby', 'osób')}`"
          :data-teryt="row.region.teryt"
          data-testid="home-region-row"
          @click="emit('pick', row.region)"
        >
          <!-- A long name wraps: the powiaty that share one carry their town
               in brackets, which an ellipsis would cut. -->
          <div class="d-flex align-baseline ga-3">
            <v-list-item-title class="regions-top__name text-wrap">
              {{ row.label }}
            </v-list-item-title>
            <!-- So that the page's text does not read „Kraków265”. -->
            {{ " " }}
            <span class="regions-top__count">
              {{ polishNumber(row.people) }}
            </span>
          </div>
          <!-- Neutral, so that it is not read as one of the map's colours. -->
          <div
            class="regions-top__bar"
            :style="{ '--share': `${row.share}%` }"
            aria-hidden="true"
          />
          <template #append>
            <v-icon color="grey-darken-1" :icon="mdiChevronRight" />
          </template>
        </v-list-item>
      </li>
      <template v-if="!rows.length">
        <li
          v-for="index in SHOWN"
          :key="index"
          :class="{ 'regions-top__more': index > SHOWN_UNDER_MAP }"
          aria-hidden="true"
        >
          <v-divider />
          <v-skeleton-loader type="text" class="regions-top__waiting" />
        </li>
      </template>
    </ol>
    <v-divider />
    <v-card-text class="text-ink-neutral py-3">
      Inne powiaty wybierzesz na&nbsp;mapie.
    </v-card-text>
  </v-card>

  <!-- No counts: none made yet, or the request failed. The map can still be
       clicked. -->
  <v-card v-else border class="pt-2 mt-2 mx-auto" max-width="400" rounded="lg">
    <v-card-title>Analizuj powiązania</v-card-title>
    <v-card-text>
      <span class="d-none d-md-inline">
        Wybierz region z mapy po lewej stronie, by zobaczyć powiązane osoby.
      </span>
      <span class="d-md-none">
        Wybierz region z mapy na górze, by zobaczyć powiązane osoby.
      </span>
    </v-card-text>
  </v-card>
</template>

<script lang="ts" setup>
import { mdiChevronRight } from "@mdi/js";
import { computed, useTemplateRef } from "vue";
import type { Powiat } from "@/composables/entity/regions";
import { authFetch } from "@/composables/auth";
import { polishCounting, polishNumber } from "~/composables/polish";
import { POWIAT_CODES } from "~/utils/polandOutline";
import { ALL_PARTIES, partyLabel, peopleIn } from "~/utils/regionMap";
import { OTHER_PARTY, partyChipPaint } from "~~/shared/misc";

const props = defineProps<{
  /** What the map is coloured by: every party, or the one whose chip is
   * picked. Then the list counts that party's people. */
  mode: string;
  /** Whether to ask for the counts here. Only where the page opens on the
   * map, for the server to draw the list; after that the map asks. */
  ask?: boolean;
}>();

const emit = defineEmits<{ pick: [region: Powiat] }>();

const SHOWN = 10;
/** Under 960 px the list is under the map, not beside it. All ten are in the
 * page and a width hides the rest, as the server knows no width. */
const SHOWN_UNDER_MAP = 5;

// The map's own counts, under its key (chart/PolandMap.vue): one answer for
// both, so the two cannot give one place two numbers.
const { data: counts, status } = authFetch("/api/stats/regions", {
  key: "polandmap-region-stats",
  lazy: true,
  default: () => [],
  immediate: props.ask,
  dedupe: "defer",
});

const waiting = computed(() => status.value === "pending");

/** The picked party, named as its chip over the map names it. */
const chip = computed(() => {
  const paint = partyChipPaint(props.mode);
  return {
    party: partyLabel(props.mode),
    paint: paint && { background: paint.backgroundColor, color: paint.color },
  };
});

/** The powiaty the map draws: a region without a patch has no row. */
const drawn = new Set(POWIAT_CODES);

const rows = computed(() => {
  const top = (counts.value ?? [])
    .flatMap((stat) => {
      const teryt = stat.teryt ?? "";
      const people = peopleIn(stat, props.mode);
      if (!drawn.has(teryt) || !people) return [];
      const name = stat.name ?? `Powiat ${teryt}`;
      return [
        {
          // What a click on the patch hands over.
          region: { teryt, id: teryt, name, people: stat.people },
          // Of the 66 cities only Warszawa is named with the word „Miasto”.
          label: name.replace(/^Miasto /, ""),
          people,
        },
      ];
    })
    .sort((a, b) => b.people - a.people || a.label.localeCompare(b.label, "pl"))
    .slice(0, SHOWN);
  const most = top[0]?.people ?? 1;
  // At least a sliver: an empty track would say nobody.
  return top.map((row) => ({
    ...row,
    share: Math.max(1, Math.round((100 * row.people) / most)),
  }));
});

const rowEls = useTemplateRef<{ $el: HTMLElement }[]>("rowEls");

/** Puts a reader who closes a powiat back on its row, or on the first one: a
 * row this width hides takes no focus. */
function focusRow(teryt?: string) {
  for (const code of [teryt, rows.value[0]?.region.teryt]) {
    const row = rowEls.value?.find(
      ({ $el }) => $el.dataset.teryt === code,
    )?.$el;
    row?.focus({ preventScroll: true });
    if (row && document.activeElement === row) return;
  }
}

defineExpose({ focusRow });
</script>

<style scoped>
.regions-top__title {
  gap: 0 8px;
  line-height: 1.75rem;
  white-space: normal;
}

.regions-top__party {
  font-size: 0.875rem;
  line-height: 1.25rem;
  letter-spacing: 0;
}

.regions-top__rows {
  list-style: none;
  margin: 0;
  padding: 0;
}

.regions-top__rows .regions-top__row {
  padding-block: 10px;
}

/* Vuetify's focus tint is 1.3:1 on white, and these rows are the one way to
   pick a powiat from the keyboard. */
.regions-top__rows .regions-top__row:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-strong));
  outline-offset: -2px;
}

/* Balanced, so a long one breaks before its bracket. */
.regions-top__name {
  flex: 1;
  text-wrap: balance;
}

.regions-top__count {
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
}

.regions-top__bar {
  height: 4px;
  margin-top: 6px;
  border-radius: 99px;
  background:
    linear-gradient(
        rgba(var(--v-theme-on-surface), 0.38),
        rgba(var(--v-theme-on-surface), 0.38)
      )
      no-repeat 0 0 / var(--share) 100%,
    rgba(var(--v-theme-on-surface), 0.08);
}

/* As tall as a row, so the page does not move when they come, and about as
   wide as a name. */
.regions-top__waiting {
  height: 54px;
}

.regions-top__waiting :deep(.v-skeleton-loader__text) {
  max-width: 45%;
}

@media (max-width: 959.98px) {
  .regions-top__more {
    display: none;
  }
}
</style>
