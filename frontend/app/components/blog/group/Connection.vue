<template>
  <!-- The person over their job: a list of these reads one person at a time
       (decision on 2026-12-06). The relation word as written, in brackets
       after the name: which way it reads is not settled, so it is never made
       into a sentence. -->
  <span class="bgline">
    <span class="bgline__who">
      <span class="bgline__name"
        ><NuxtLink :to="connection.person.url" class="bgline__person">{{
          connection.person.name
        }}</NuxtLink
        ><span v-if="connection.relation" class="bgline__relation">{{
          ` (${connection.relation})`
        }}</span></span
      >
      <PartyChip
        v-for="chip in listedChips(connection.person)"
        :key="chip.party"
        :party="chip.party"
        :tie="chip.tie"
        class="bgline__chip"
      />
      <v-chip
        v-if="draft"
        size="x-small"
        variant="flat"
        class="bg-surface-warning"
        >szkic</v-chip
      >
    </span>
    <!-- The space is for text readers, as PartyChip's: never drawn. -->
    <span v-if="job" class="bgline__job"
      >{{ ` ${job.post}`
      }}<span v-if="job.period" class="bgline__period">{{
        job.period
      }}</span></span
    >
  </span>
</template>

<script setup lang="ts">
import type { GroupConnection } from "~~/shared/blogGroup";
import { listedChips } from "~~/shared/mainParty";
import { relationPeriodLabel } from "~/utils/relationPeriod";

/** One person tied to a member, and the job shown for them. */
const { connection } = defineProps<{ connection: GroupConnection }>();

/** „Spółka SA · Prezes · 2024-01-15 - obecnie”, as much as is known. The
 * period is apart: a line may end before it, never at a date's hyphen. */
const job = computed(() => {
  const held = connection.job;
  if (!held) return null;
  const period = relationPeriodLabel(
    held.start ?? undefined,
    held.end ?? undefined,
  );
  const post = [held.company.name, held.role].filter(Boolean).join(" · ");
  return { post: period ? `${post} · ` : post, period };
});

const draft = computed(
  () =>
    !!connection.draft ||
    !!connection.person.draft ||
    !!connection.job?.draft ||
    !!connection.job?.company.draft,
);
</script>

<style scoped>
.bgline {
  display: block;
  min-width: 0;
}

/* The name, its relation word and its chips on one line where they fit. */
.bgline__who {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
}

.bgline__name {
  line-height: 20px;
  min-width: 0;
  overflow-wrap: anywhere;
}

/* Under the embed's root: the post body's own link rules are more specific
   than one class. */
.blog-group .bgline__person {
  color: rgb(var(--v-theme-ink-strong));
  font-size: 15px;
  font-weight: 500;
  text-decoration: none;
}

.blog-group .bgline__person:hover,
.blog-group .bgline__person:focus-visible {
  text-decoration: underline;
}

.bgline__relation {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 14px;
}

.bgline__chip {
  font-size: 12px;
}

.bgline__job {
  color: rgb(var(--v-theme-ink-neutral));
  display: block;
  font-size: 14px;
  line-height: 20px;
  margin-top: 2px;
  overflow-wrap: anywhere;
}

.bgline__period {
  white-space: nowrap;
}
</style>
