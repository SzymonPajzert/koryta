<template>
  <section class="waiting" data-waiting>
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
    <v-skeleton-loader v-else-if="!people" type="list-item@4" />
    <v-alert
      v-else-if="people.length === 0"
      type="success"
      variant="tonal"
      density="compact"
      :icon="mdiCheckCircleOutline"
      text="Nikt nie czeka na odpowiedź."
    />
    <template v-else>
      <p class="waiting__sum">{{ words.panel.join(" i ") }}</p>

      <AdminRowList>
        <!-- The counts are the way in: each opens that person's pile alone,
             on the page where it is decided. -->
        <div
          v-for="person in shown"
          :key="person.uid ?? ANONYMOUS_WRITER"
          class="waiting__row"
          :data-waiting-person="person.uid ?? ANONYMOUS_WRITER"
        >
          <div class="waiting__who">
            <UserChip v-if="person.uid" :uid="person.uid" />
            <v-chip v-else size="small" variant="tonal">
              <v-icon start :icon="mdiIncognito" size="small" />
              Anonimowo
            </v-chip>
            <span v-if="person.trusted" class="waiting__tag">Zaufany</span>
          </div>

          <div class="waiting__piles">
            <NuxtLink
              v-if="person.uid && person.proposals > 0"
              :to="proposalsTo(person.uid)"
              class="waiting__count"
              data-waiting-proposals
            >
              <span class="waiting__n">{{ person.proposals }}</span>
              {{ noun(person.proposals, PROPOSAL) }}
            </NuxtLink>
            <span v-else class="waiting__count waiting__count--none" />

            <NuxtLink
              v-if="person.reports > 0"
              :to="reportsTo(person.uid)"
              class="waiting__count"
              data-waiting-reports
            >
              <span class="waiting__n">{{ person.reports }}</span>
              {{ noun(person.reports, REPORT) }}
            </NuxtLink>
            <span v-else class="waiting__count waiting__count--none" />
          </div>

          <span
            class="waiting__age"
            :title="
              person.since
                ? `Najstarsze: ${formatDay(person.since)}`
                : undefined
            "
          >
            {{ age(person.since) }}
          </span>
        </div>
      </AdminRowList>

      <!-- Folded rather than cut: the rest are as real as the first, they
           have only waited less. Once open it stays open. -->
      <v-btn
        v-if="folded"
        variant="text"
        color="ink-sage"
        class="mt-1"
        :append-icon="mdiChevronDown"
        data-waiting-all
        @click="unfolded = true"
      >
        Pokaż wszystkich ({{ people.length }})
      </v-btn>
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

const noun = (count: number, forms: readonly [string, string, string]) =>
  nominativeNoun(count, ...forms);

/** That person's pending proposals: the queue's own defaults are pending and
 * filed by hand. */
const proposalsTo = (uid: string) =>
  `/admin/rewizje?author=${encodeURIComponent(uid)}#kolejka`;

const reportsTo = (uid: string | null) =>
  `/admin/opinie?author=${encodeURIComponent(uid ?? ANONYMOUS_WRITER)}`;

/** How long the oldest has waited, in whole days. */
function age(since: string): string {
  const at = Date.parse(since);
  if (Number.isNaN(at)) return "";
  const days = Math.floor((Date.now() - at) / DAY_MS);
  if (days <= 0) return "dziś";
  return polishCounting(days, "dzień", "dni", "dni");
}

const formatDay = (since: string) =>
  new Date(since).toLocaleDateString("pl-PL", { dateStyle: "long" });
</script>

<style scoped>
.waiting__sum {
  margin: 0 0 8px;
  font-size: 0.875rem;
  color: rgba(var(--v-theme-on-surface), var(--v-medium-emphasis-opacity));
}

/* One line per person, the counts and the wait in columns of their own so
   their digits line up down the list. They share the width, so a count
   stands near its name; the least widths are fixed, because each row is a
   grid of its own. */
.waiting__row {
  display: grid;
  grid-template-columns:
    minmax(0, 1.3fr) minmax(9.75rem, 1fr) minmax(9rem, 1fr)
    6.5rem;
  align-items: stretch;
  min-height: 48px;
  padding-inline-start: 12px;
}

.waiting__row + .waiting__row {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
}

.waiting__who {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding-block: 6px;
  padding-inline-end: 12px;
}

/* A long name gives way to the mark beside it, ending in an ellipsis. */
.waiting__who :deep(.user-chip) {
  min-width: 0;
}

.waiting__who :deep(.user-chip .v-chip__content) {
  min-width: 0;
  overflow: hidden;
}

/* Its two links are columns of the row on a computer. */
.waiting__piles {
  display: contents;
}

.waiting__tag {
  flex: none;
  padding: 0 6px;
  border-radius: 4px;
  font-size: 0.75rem;
  line-height: 1.25rem;
  background: rgb(var(--v-theme-surface-sage));
  color: rgb(var(--v-theme-ink-sage));
}

/* Each column ruled off by the list's own hairline. */
.waiting__count,
.waiting__age {
  display: flex;
  align-items: center;
  gap: 4px;
  padding-inline: 12px;
  border-inline-start: 1px solid
    rgba(var(--v-border-color), var(--v-border-opacity));
  font-size: 0.875rem;
  white-space: nowrap;
}

.waiting__count {
  color: rgb(var(--v-theme-ink-sage));
  text-decoration: none;
}

@media (hover: hover) {
  a.waiting__count:hover {
    background: rgba(var(--v-theme-on-surface), 0.04);
    text-decoration: underline;
  }
}

a.waiting__count:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-info));
  outline-offset: -2px;
}

.waiting__n {
  min-width: 2.25rem;
  text-align: end;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.waiting__age {
  justify-content: flex-end;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

/* A phone: who and how long on the first line, the piles under the name. */
@media (max-width: 719.98px) {
  .waiting__row {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
      "who age"
      "piles piles";
    padding: 2px 12px 2px 12px;
  }

  .waiting__who {
    grid-area: who;
  }

  .waiting__age {
    grid-area: age;
    border: 0;
    padding: 0 0 0 8px;
  }

  .waiting__piles {
    grid-area: piles;
    display: flex;
    flex-wrap: wrap;
    column-gap: 20px;
  }

  .waiting__count {
    border: 0;
    padding: 0;
    min-height: 40px;
  }

  .waiting__n {
    min-width: 0;
  }

  .waiting__count--none {
    display: none;
  }
}
</style>
