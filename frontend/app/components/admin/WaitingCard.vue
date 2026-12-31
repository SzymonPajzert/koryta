<template>
  <section data-waiting>
    <AdminSectionHead
      title="Czekają na odpowiedź"
      :count="failed ? undefined : people?.length"
      :info="info"
    />

    <v-alert
      v-if="failed"
      type="error"
      variant="tonal"
      density="compact"
      text="Nie udało się wczytać, kto czeka."
    />
    <v-alert
      v-else-if="people?.length === 0"
      type="success"
      variant="tonal"
      density="compact"
      :icon="mdiCheckCircleOutline"
      text="Nikt nie czeka na odpowiedź."
    />
    <template v-else>
      <!-- Until the people are in, their table holds its place empty: its
           head, as many rows as it folds to and the button under them. -->
      <p class="waiting__sum">{{ words.panel.join(" i ") || "\u00a0" }}</p>

      <AdminRowList :aria-busy="!people">
        <table class="waiting__table">
          <thead>
            <tr>
              <th scope="col">Kto</th>
              <th scope="col" class="waiting__wait">Czeka</th>
              <th scope="col" class="waiting__pile">Propozycje</th>
              <th scope="col" class="waiting__pile">Zgłoszenia</th>
            </tr>
          </thead>
          <tbody v-if="!people">
            <tr v-for="n in FOLD" :key="n" class="waiting__blank">
              <td colspan="4" />
            </tr>
          </tbody>
          <tbody v-else>
            <!-- The counts are the way in: each opens that person's pile
                 alone, on the page where it is decided. -->
            <tr
              v-for="person in shown"
              :key="person.uid ?? ANONYMOUS_WRITER"
              :data-waiting-person="person.uid ?? ANONYMOUS_WRITER"
            >
              <th scope="row">
                <div class="waiting__who">
                  <UserChip v-if="person.uid" :uid="person.uid" plain />
                  <span v-else class="waiting__anonymous">
                    <v-icon :icon="mdiIncognito" size="24" />
                    Anonimowo
                  </span>
                  <span v-if="person.trusted" class="waiting__tag">
                    Zaufany
                  </span>
                </div>
              </th>
              <td class="waiting__wait" :title="oldest(person.since)">
                <div class="waiting__lane">
                  <span class="waiting__age">{{ age(person.since) }}</span>
                  <span class="waiting__track">
                    <span
                      v-if="person.since"
                      class="waiting__bar"
                      :style="{ width: share(person.since) }"
                    />
                  </span>
                </div>
              </td>
              <td class="waiting__pile">
                <NuxtLink
                  v-if="person.uid && person.proposals > 0"
                  :to="proposalsTo(person.uid)"
                  class="waiting__count"
                  :aria-label="counting(person.proposals, PROPOSAL)"
                  data-waiting-proposals
                >
                  <span class="waiting__n">{{ person.proposals }}</span>
                  {{ " " }}
                  <span class="waiting__noun">
                    {{ noun(person.proposals, PROPOSAL) }}
                  </span>
                </NuxtLink>
              </td>
              <td class="waiting__pile">
                <NuxtLink
                  v-if="person.reports > 0"
                  :to="reportsTo(person.uid)"
                  class="waiting__count"
                  :aria-label="counting(person.reports, REPORT)"
                  data-waiting-reports
                >
                  <span class="waiting__n">{{ person.reports }}</span>
                  {{ " " }}
                  <span class="waiting__noun">
                    {{ noun(person.reports, REPORT) }}
                  </span>
                </NuxtLink>
              </td>
            </tr>
          </tbody>
        </table>

        <!-- Folded rather than cut: the rest are as real as the first, they
             have only waited less. Once open it stays open. -->
        <v-btn
          v-if="!people || folded"
          block
          variant="text"
          color="ink-sage"
          rounded="0"
          height="44"
          class="waiting__more text-none"
          :append-icon="mdiChevronDown"
          :loading="!people"
          data-waiting-all
          @click="unfolded = true"
        >
          Pokaż wszystkich<template v-if="people">
            ({{ people.length }})</template
          >
        </v-btn>
      </AdminRowList>
    </template>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { mdiCheckCircleOutline, mdiChevronDown, mdiIncognito } from "@mdi/js";
import { PROPOSAL, REPORT, useAdminWaiting } from "~/composables/adminWaiting";
import { useAuthState } from "~/composables/auth";
import { nominativeNoun, polishCounting } from "~/composables/polish";
import { ANONYMOUS_WRITER } from "~~/shared/feedbackQueue";

/** „Czekają na odpowiedź”: one row per person whose proposals or reports
 * wait for an admin, longest wait first (decision on 2026-12-09). */

/** Rows shown before „Pokaż wszystkich”: the longest waits, which are what
 * the list is for. */
const FOLD = 8;
const DAY_MS = 86_400_000;

const { user, isOwner } = useAuthState();
const { waiting, failed, load, words } = useAdminWaiting();
watch(
  () => user.value?.uid,
  (uid) => {
    if (uid) void load(uid, { people: true });
  },
  { immediate: true },
);

const info = computed(
  () =>
    `Propozycje i zgłoszenia od innych osób${isOwner.value ? "" : " (bez właściciela serwisu)"}, ` +
    "które czekają na decyzję, od najstarszych. Liczba otwiera listę tylko " +
    "tej osoby.",
);

const people = computed(() => waiting.value?.people);
const unfolded = ref(false);
const folded = computed(
  () => !unfolded.value && (people.value?.length ?? 0) > FOLD,
);
const shown = computed(() =>
  folded.value ? people.value?.slice(0, FOLD) : people.value,
);

type Forms = readonly [string, string, string];
const noun = (count: number, forms: Forms) => nominativeNoun(count, ...forms);
const counting = (count: number, forms: Forms) =>
  polishCounting(count, ...forms);

/** That person's pending proposals: the queue's own defaults are pending and
 * filed by hand. */
const proposalsTo = (uid: string) =>
  `/admin/rewizje?author=${encodeURIComponent(uid)}#kolejka`;

const reportsTo = (uid: string | null) =>
  `/admin/opinie?author=${encodeURIComponent(uid ?? ANONYMOUS_WRITER)}`;

/** Whole days since `since`; undefined for what carries no date. */
function daysSince(since: string): number | undefined {
  const at = Date.parse(since);
  if (Number.isNaN(at)) return undefined;
  return Math.max(0, Math.floor((Date.now() - at) / DAY_MS));
}

/** How long the oldest has waited. */
function age(since: string): string {
  const days = daysSince(since);
  if (days === undefined) return "";
  return days === 0 ? "dziś" : polishCounting(days, "dzień", "dni", "dni");
}

const longest = computed(() =>
  Math.max(1, ...(people.value ?? []).map((one) => daysSince(one.since) ?? 0)),
);
/** The wait as a share of the longest one on the list: the bar's width. */
const share = (since: string) =>
  `${((daysSince(since) ?? 0) / longest.value) * 100}%`;

const oldest = (since: string) =>
  since
    ? `Najstarsze: ${new Date(since).toLocaleDateString("pl-PL", { dateStyle: "long" })}`
    : undefined;
</script>

<style scoped>
.waiting__sum {
  margin: 0 0 12px;
  font-size: 0.875rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

.waiting__table {
  --rule: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  width: 100%;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: 0.875rem;
}

.waiting__table :is(th, td) {
  padding: 0 16px;
  text-align: start;
  font-weight: inherit;
}

.waiting__table thead th {
  height: 36px;
  font-size: 0.75rem;
  font-weight: 500;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
  background: rgb(var(--v-theme-surface-muted));
}

.waiting__table tbody tr {
  height: 49px;
  border-top: var(--rule);
}

@media (hover: hover) {
  .waiting__table tbody tr:hover {
    background: rgba(var(--v-theme-on-surface), 0.02);
  }
}

.waiting__table .waiting__pile {
  width: 7.5rem;
  text-align: end;
}

.waiting__wait {
  width: 7.5rem;
}

/* ---- who ---- */
.waiting__who {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 500;
}

.waiting__anonymous {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.waiting__anonymous .v-icon {
  color: rgba(var(--v-theme-on-surface), 0.45);
}

.waiting__tag {
  flex: none;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 0.75rem;
  font-weight: 400;
  line-height: 1.25rem;
  background: rgb(var(--v-theme-surface-sage));
  color: rgb(var(--v-theme-ink-sage));
}

/* ---- how long, with a bar beside it where there is room for one ---- */
.waiting__lane {
  display: flex;
  align-items: center;
  gap: 12px;
}

.waiting__age {
  flex: none;
  min-width: 4rem;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.waiting__track {
  display: none;
  flex: 1 1 auto;
}

/* A day beside a year would be a hair: a dot at the least. */
.waiting__bar {
  display: block;
  min-width: 6px;
  height: 6px;
  border-radius: 3px;
  background: rgb(var(--v-theme-primary));
}

@media (min-width: 960px) {
  .waiting__table th:first-child {
    width: 21rem;
  }

  .waiting__wait {
    width: auto;
  }

  .waiting__track {
    display: block;
  }
}

/* ---- how much: the link is the whole cell ---- */
.waiting__table td.waiting__pile {
  padding: 0;
}

.waiting__count {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 4px;
  min-height: 48px;
  padding-inline: 16px;
  color: rgb(var(--v-theme-ink-sage));
  text-decoration: none;
  white-space: nowrap;
}

@media (hover: hover) {
  .waiting__count:hover {
    background: rgba(var(--v-theme-on-surface), 0.04);
    text-decoration: underline;
  }
}

.waiting__count:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-info));
  outline-offset: -2px;
}

.waiting__n {
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

/* The head has said it. */
.waiting__noun {
  display: none;
}

.waiting__more {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  letter-spacing: normal;
}

/* A phone: who and how long on the first line, the piles under the name, each
   with its own word - so the head names the first line alone. */
@media (max-width: 719.98px) {
  .waiting__table :is(thead, tbody) {
    display: block;
  }

  .waiting__table :is(thead, tbody) tr {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    height: auto;
  }

  .waiting__table thead tr {
    background: rgb(var(--v-theme-surface-muted));
  }

  .waiting__table thead th {
    display: flex;
    align-items: center;
  }

  .waiting__table thead .waiting__pile {
    display: none;
  }

  .waiting__table tbody tr {
    padding: 10px 0 2px;
  }

  .waiting__table tbody .waiting__blank {
    height: 77px;
  }

  .waiting__table th:first-child {
    grid-area: 1 / 1 / 2 / 3;
    width: auto;
    min-width: 0;
    padding-inline-end: 8px;
  }

  .waiting__table .waiting__wait {
    grid-area: 1 / 3;
    width: auto;
    padding-inline-start: 0;
  }

  .waiting__age {
    min-width: 0;
  }

  /* Under the name, past the picture beside it. */
  .waiting__table td.waiting__pile {
    grid-area: 2 / 1;
    width: auto;
    padding-inline-start: 48px;
  }

  .waiting__table td.waiting__pile + .waiting__pile {
    grid-area: 2 / 2 / 3 / -1;
    padding-inline-start: 0;
  }

  .waiting__count {
    justify-content: flex-start;
    min-height: 40px;
    padding-inline: 0 20px;
  }

  .waiting__noun {
    display: inline;
  }
}
</style>
