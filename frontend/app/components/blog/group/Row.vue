<template>
  <li class="bgrow" data-testid="blog-group-row">
    <div class="bgrow__pair">
      <div class="bgrow__who">
        <NuxtLink :to="member.person.url" class="bgrow__name">{{
          member.person.name
        }}</NuxtLink>
        <PartyChip
          v-for="chip in listedChips(member.person)"
          :key="chip.party"
          :party="chip.party"
          :tie="chip.tie"
          class="bgrow__chip"
        />
        <span v-if="label" class="bgrow__label">{{ label }}</span>
        <v-chip
          v-if="member.draft || member.person.draft"
          size="x-small"
          variant="flat"
          class="bg-surface-warning"
          >szkic</v-chip
        >
      </div>
      <!-- The best of their people on the rule the rest open along. „m.in.”
           is for a screen reader: the count beside it shows there are more. -->
      <div v-if="best" class="bgrow__best">
        <span v-if="member.connectionCount > 1" class="d-sr-only">m.in. </span>
        <BlogGroupConnection :connection="best" />
      </div>
      <!-- The count is the way to the rest, as the figure is on the pay
           tab's rows. -->
      <button
        v-if="others.length"
        type="button"
        class="bgrow__count"
        :aria-expanded="open"
        :aria-controls="open ? listId : undefined"
        @click="emit('toggle')"
      >
        <span class="bgrow__number">{{ member.connectionCount }}</span>
        <!-- The spaces inside the strings: a template drops one standing
             alone at the start of an element. -->
        <span class="bgrow__unit"
          >{{ ` ${people}` }}<span class="d-sr-only">{{ ` ${tied}` }}</span>
          <v-icon :icon="mdiChevronDown" size="16" class="bgrow__chevron" />
        </span>
      </button>
      <span v-else class="bgrow__count">
        <span class="bgrow__number">{{ member.connectionCount }}</span>
        <span class="bgrow__unit">{{ ` ${people}` }}</span>
      </span>
      <ul v-if="open" :id="listId" class="bgrow__others" role="list">
        <li v-for="connection in others" :key="connection.person.id">
          <BlogGroupConnection :connection />
        </li>
        <li v-if="unlisted > 0">
          <NuxtLink :to="member.person.url">i jeszcze {{ unlisted }}</NuxtLink>
        </li>
      </ul>
    </div>
  </li>
</template>

<script setup lang="ts">
import { mdiChevronDown } from "@mdi/js";
import type { GroupMember } from "~~/shared/blogGroup";
import { listedChips } from "~~/shared/mainParty";
import { plural } from "~/utils/jobStyle";

/** One member of the group, as a pair: the member beside the best of the
 * people tied to them, or over that person on a phone (picked on
 * 2026-12-05). */
const { member } = defineProps<{
  member: GroupMember;
  /** Their label, where it is not the one most members share. */
  label: string | null;
  open: boolean;
  listId: string;
}>();

const emit = defineEmits<{ toggle: [] }>();

const best = computed(() => member.connections[0]);
const others = computed(() => member.connections.slice(1));
/** Past what the answer carries: a member tied to more than 50. */
const unlisted = computed(
  () => member.connectionCount - member.connections.length,
);
const people = computed(() =>
  plural(member.connectionCount, "osoba", "osoby", "osób"),
);
const tied = computed(() =>
  plural(member.connectionCount, "powiązana", "powiązane", "powiązanych"),
);
</script>

<style scoped>
/* Every rule under the embed's root: the post body styles its own links,
   lists and paragraphs with more than one class. The row is the container,
   so the pair sits side by side wherever the embed is wide enough. */
.blog-group .bgrow {
  border-bottom: 1px solid rgba(var(--v-border-color), 0.12);
  container: bgrow / inline-size;
  margin: 0;
}

/* A phone: the member, their best person hung under them on the rule, the
   count beside both and the rest under all of it. */
.blog-group .bgrow__pair {
  align-items: start;
  column-gap: 12px;
  display: grid;
  grid-template-areas:
    "who count"
    "best count"
    "others others";
  grid-template-columns: minmax(0, 1fr) auto;
  padding: 10px 0;
}

.blog-group .bgrow__who {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 2px 8px;
  grid-area: who;
  min-width: 0;
}

.blog-group .bgrow__name {
  color: rgb(var(--v-theme-ink-strong));
  font-size: 15px;
  font-weight: 600;
  line-height: 20px;
  overflow-wrap: anywhere;
  text-decoration: none;
}

.blog-group .bgrow__name:hover,
.blog-group .bgrow__name:focus-visible {
  text-decoration: underline;
}

.bgrow__chip {
  /* PartyChip is inline-block with overflow hidden: inline in text its
     baseline is its bottom edge. */
  vertical-align: middle;
  font-size: 12px;
}

.bgrow__label {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 13px;
}

/* A member's people behind one rule: the best of them, then the rest the
   count opens, so the rule runs on unbroken. Stretched to the row, as the
   count can stand taller than the person beside it. */
.blog-group .bgrow__best {
  align-self: stretch;
  border-left: 2px solid rgba(var(--v-border-color), 0.16);
  grid-area: best;
  margin: 4px 0 0 4px;
  min-width: 0;
  padding-left: 14px;
}

/* At least 44px to a finger; a figure the reader can open is a button, one
   that opens nothing is not. On a phone it stands by the member's name. */
/* The figure and its word on one line, „25 osób”: stacked they read as two
   things (decision on 2026-12-06). Baseline to baseline, the box still 44px
   tall for a finger. */
.bgrow__count {
  align-items: baseline;
  align-self: start;
  border-radius: 8px;
  color: inherit;
  column-gap: 4px;
  display: flex;
  grid-area: count;
  justify-content: flex-end;
  min-height: 44px;
  min-width: 44px;
  padding: 11px 8px;
  white-space: nowrap;
}

button.bgrow__count {
  cursor: pointer;
  transition: background-color 0.15s ease;
}

button.bgrow__count[aria-expanded="true"] {
  background: rgb(var(--v-theme-surface-muted));
}

@media (hover: hover) {
  button.bgrow__count:hover {
    background: rgb(var(--v-theme-surface-muted));
  }
}

button.bgrow__count:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-strong));
  outline-offset: 1px;
}

button.bgrow__count:active {
  transform: scale(0.97);
}

.bgrow__number {
  font-size: 17px;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  line-height: 22px;
}

.bgrow__unit {
  align-items: center;
  color: rgb(var(--v-theme-ink-neutral));
  display: inline-flex;
  font-size: 13px;
  gap: 2px;
  line-height: 18px;
}

button.bgrow__count .bgrow__unit {
  color: rgb(var(--v-theme-ink-info));
  font-weight: 500;
}

.bgrow__chevron {
  transition: transform 0.15s cubic-bezier(0.23, 1, 0.32, 1);
}

[aria-expanded="true"] .bgrow__chevron {
  transform: rotate(180deg);
}

.blog-group .bgrow__others {
  border-left: 2px solid rgba(var(--v-border-color), 0.16);
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 14px;
  grid-area: others;
  line-height: 1.45;
  list-style: none;
  margin: 0 0 0 4px;
  min-width: 0;
  padding: 0 0 0 14px;
}

/* The same hairline under the best person, so the opened list reads as one
   list of people with them at its head. */
.blog-group .bgrow__others::before {
  border-top: 1px solid rgba(var(--v-border-color), 0.08);
  content: "";
  display: block;
  margin-top: 8px;
}

/* Each person apart from the next, on a hairline lighter than the rows':
a run of names and jobs read as one block (decision on 2026-12-06). */
.blog-group .bgrow__others > li {
  margin: 0;
  padding: 8px 0;
}

.blog-group .bgrow__others > li + li {
  border-top: 1px solid rgba(var(--v-border-color), 0.08);
}

/* Wide enough for a pair: the member beside their best person, the count at
   the end, and the rest down that person's column. The member's column is a
   share of the row, so the rule stands in one line down the list. */
@container bgrow (min-width: 560px) {
  .blog-group .bgrow__pair {
    column-gap: 16px;
    grid-template-areas:
      "who best count"
      ". others others";
    grid-template-columns: minmax(0, 34%) minmax(0, 1fr) auto;
  }

  .blog-group .bgrow__best {
    margin: 0;
  }

  .blog-group .bgrow__others {
    margin-left: 0;
  }

  .bgrow__count {
    align-self: center;
    min-width: 56px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bgrow__chevron {
    transition: none;
  }

  button.bgrow__count:active {
    transform: none;
  }
}
</style>
