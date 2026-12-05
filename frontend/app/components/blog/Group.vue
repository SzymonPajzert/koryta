<template>
  <BlogEmbedError v-if="problems.length" name="group" :errors="problems" />
  <figure
    v-else
    class="blog-group my-6"
    :aria-labelledby="captionId"
    data-testid="blog-group"
  >
    <figcaption
      :id="captionId"
      ref="caption"
      tabindex="-1"
      class="blog-group__caption"
    >
      <span v-if="title" class="blog-group__title">{{ title }}</span>
      <span
        v-if="members.length"
        class="blog-group__totals"
        data-testid="blog-group-totals"
      >
        {{ totalsLead }}
        <span class="blog-group__last">
          {{ totalsLast }}
          <InfoBubble label="Jak liczymy powiązania">
            Powiązanie to zapisana u nas relacja między dwiema osobami, np.
            rodzinna. Przy każdej osobie najpierw pokazujemy tę, która dziś
            pracuje w publicznej spółce. Lista odświeża się sama.
          </InfoBubble>
        </span>
      </span>
      <span v-if="hasDrafts" class="blog-group__drafts">
        Szkice widzą tylko zalogowani.
      </span>
    </figcaption>

    <div
      v-if="failed"
      class="blog-group__state"
      role="alert"
      data-testid="blog-group-error"
    >
      Nie udało się wczytać listy.
      <v-btn
        variant="text"
        size="small"
        class="text-none"
        data-testid="blog-group-retry"
        @click="refresh()"
      >
        Spróbuj ponownie
      </v-btn>
    </div>
    <p
      v-else-if="!members.length"
      class="blog-group__state"
      data-testid="blog-group-empty"
    >
      Lista jest jeszcze pusta.
    </p>
    <template v-else>
      <ol
        v-if="connected.length"
        ref="list"
        class="blog-group__list"
        role="list"
      >
        <BlogGroupRow
          v-for="member in shown"
          :key="member.person.id"
          :member
          :label="minority(member.label)"
          :open="opened.has(member.person.id)"
          :list-id="`${captionId}-${member.person.id}`"
          @toggle="toggle(member.person.id)"
        />
      </ol>
      <v-btn
        v-if="connected.length > TOP"
        :variant="all ? 'text' : 'outlined'"
        rounded="lg"
        height="44"
        class="text-none blog-group__more"
        :append-icon="all ? mdiChevronUp : mdiChevronDown"
        data-testid="blog-group-more"
        @click="all ? fold() : showAll()"
      >
        {{
          all ? "Zwiń listę" : `Pokaż wszystkie (${count(connected.length)})`
        }}
      </v-btn>
      <!-- People with no known tie get no row: a „0” would read as checked
           and clean, so they are one line that opens their names (decision
           on 2026-12-05). -->
      <div v-if="unconnected.length" class="blog-group__rest">
        <button
          type="button"
          class="blog-group__toggle"
          :aria-expanded="restOpen"
          :aria-controls="restOpen ? restId : undefined"
          data-testid="blog-group-rest"
          @click="restOpen = !restOpen"
        >
          {{ restLine }}
          <v-icon
            :icon="mdiChevronDown"
            size="16"
            class="blog-group__chevron"
          />
        </button>
        <ul v-if="restOpen" :id="restId" class="blog-group__names" role="list">
          <li v-for="member in unconnected" :key="member.person.id">
            <NuxtLink :to="member.person.url" class="blog-group__name">{{
              member.person.name
            }}</NuxtLink>
            <PartyChip
              v-for="chip in listedChips(member.person)"
              :key="chip.party"
              :party="chip.party"
              :tie="chip.tie"
              class="blog-group__chip"
            />
            <span v-if="minority(member.label)" class="blog-group__label">{{
              member.label
            }}</span>
            <v-chip
              v-if="member.draft || member.person.draft"
              size="x-small"
              variant="flat"
              class="bg-surface-warning"
              >szkic</v-chip
            >
          </li>
        </ul>
      </div>
    </template>
    <p v-if="source" class="blog-group__source">Źródło: {{ source }}</p>
  </figure>
</template>

<script setup lang="ts">
import { mdiChevronDown, mdiChevronUp } from "@mdi/js";
import { groupTotals, type GroupMember } from "~~/shared/blogGroup";
import { longDate, warsawDate } from "~~/shared/dates";
import { listedChips } from "~~/shared/mainParty";
import { useBlogGroup } from "~/composables/blogGroup";
import { polishCountingGrouped, polishNumber } from "~/composables/polish";

/** `::group` - the people of the post's own group, and who is tied to them.
 *
 * Who is in it is the post node's `mentions`, set in the editor, so the
 * embed names nobody. The answer comes ranked: the browser only filters,
 * since its Polish collation need not agree with the server's. */
defineOptions({ inheritAttrs: false });

/** Rows shown before „Pokaż wszystkie”. */
const TOP = 10;

const captionId = useId();
const restId = `${captionId}-reszta`;
const embed = useBlogEmbed("group");
const { group, failed, refresh } = await useBlogGroup(embed.success);

const problems: string[] = embed.success ? [] : embed.errors;
const title = embed.success ? embed.data.title : undefined;
const label = embed.success ? embed.data.label : undefined;
const source = embed.success ? embed.data.source : undefined;

/** The group, or its members with this embed's label. */
const members = computed<GroupMember[]>(() => {
  const all = group.value?.members ?? [];
  return label ? all.filter((member) => member.label === label) : all;
});
const connected = computed(() =>
  members.value.filter((member) => member.connectionCount > 0),
);
const unconnected = computed(() =>
  members.value.filter((member) => member.connectionCount === 0),
);

const count = (value: number) => polishNumber(value);

const totalsParts = computed(() => {
  const totals =
    label || !group.value ? groupTotals(members.value) : group.value.totals;
  const parts = [
    polishCountingGrouped(totals.members, "osoba", "osoby", "osób"),
  ];
  if (totals.withConnections > 0) {
    parts.push(
      `${count(totals.withConnections)} z powiązaniami`,
      polishCountingGrouped(
        totals.connectedPeople,
        "powiązana osoba",
        "powiązane osoby",
        "powiązanych osób",
      ),
    );
  }
  // A Warsaw day on either side, so the server and the browser agree.
  if (group.value) {
    parts.push(
      `stan na ${longDate(warsawDate(new Date(group.value.computedAt)))}`,
    );
  }
  return parts;
});
/** The last part goes with the (i) after it: alone on a line, the bubble
 * explains nothing. */
const totalsLead = computed(() =>
  totalsParts.value
    .slice(0, -1)
    .map((part) => `${part} ·`)
    .join(" "),
);
const totalsLast = computed(() => totalsParts.value.at(-1) ?? "");

const restLine = computed(() => {
  const line = `${polishCountingGrouped(unconnected.value.length, "osoba", "osoby", "osób")} bez znanych powiązań`;
  return connected.value.length ? `i ${line}` : line;
});

const hasDrafts = computed(
  () =>
    !!group.value?.includesDrafts &&
    members.value.some(
      (member) =>
        member.draft ||
        member.person.draft ||
        member.connections.some(
          (connection) =>
            connection.draft ||
            connection.person.draft ||
            connection.job?.draft ||
            connection.job?.company.draft,
        ),
    ),
);

/** The label most members carry, which no row repeats. */
const common = computed(() => {
  const counts = new Map<string | null, number>();
  for (const member of members.value) {
    counts.set(member.label, (counts.get(member.label) ?? 0) + 1);
  }
  let most: string | null = null;
  let seen = 0;
  for (const [value, times] of counts) {
    if (times > seen) [most, seen] = [value, times];
  }
  return most;
});
const minority = (value: string | null) =>
  value && value !== common.value ? value : null;

const all = ref(false);
const shown = computed(() =>
  all.value ? connected.value : connected.value.slice(0, TOP),
);
const restOpen = ref(false);

/** The rows open to their other people; none to start with. */
const opened = ref(new Set<string>());
function toggle(id: string) {
  const next = new Set(opened.value);
  if (!next.delete(id)) next.add(id);
  opened.value = next;
}

const list = ref<HTMLElement>();
const caption = ref<HTMLElement>();

/** Every row, the focus on the first new one, where the reader carries on,
 * without moving the page. */
async function showAll() {
  all.value = true;
  await nextTick();
  list.value?.children[TOP]?.querySelector<HTMLElement>("a")?.focus({
    preventScroll: true,
  });
}

/** Back to the first rows, and to the caption over them: the place the
 * reader was is gone with the rest. */
async function fold() {
  all.value = false;
  await nextTick();
  caption.value?.scrollIntoView({ block: "start" });
  caption.value?.focus({ preventScroll: true });
}
</script>

<style scoped>
/* Its own size, under the post's reading text: a list is scanned. Rules on
   links, lists and paragraphs sit under the root, because the post body
   styles those with more than one class. */
.blog-group {
  color: rgb(var(--v-theme-ink-strong));
  font-size: 15px;
  line-height: 1.45;
}

.blog-group__caption {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin-bottom: 8px;
  /* Clear of the sticky top bar, where „Zwiń listę” leaves the reader. */
  scroll-margin-top: 88px;
}

.blog-group__caption:focus:not(:focus-visible) {
  outline: none;
}

.blog-group__title {
  font-size: 18px;
  font-weight: 700;
  letter-spacing: -0.005em;
  line-height: 1.3;
}

.blog-group__totals {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 14px;
  font-variant-numeric: tabular-nums;
}

/* Wraps as one: a phone's line never starts with the bubble. */
.blog-group__last {
  align-items: center;
  display: inline-flex;
  gap: 4px;
  white-space: nowrap;
}

.blog-group__drafts {
  color: rgb(var(--v-theme-ink-warning));
  font-size: 13px;
}

.blog-group .blog-group__state {
  color: rgb(var(--v-theme-ink-neutral));
  margin: 0;
  padding: 12px 0;
}

.blog-group .blog-group__list {
  border-top: 1px solid rgba(var(--v-border-color), 0.12);
  list-style: none;
  margin: 0;
  padding: 0;
}

.blog-group__more {
  letter-spacing: 0;
  margin-top: 12px;
}

.blog-group__rest {
  margin-top: 8px;
}

/* A line of text that opens, not a second button beside „Pokaż wszystkie”. */
.blog-group__toggle {
  align-items: center;
  border-radius: 8px;
  color: rgb(var(--v-theme-ink-neutral));
  display: inline-flex;
  gap: 2px;
  min-height: 44px;
  text-align: left;
}

.blog-group__toggle:hover {
  color: rgb(var(--v-theme-ink-strong));
}

.blog-group__toggle:focus-visible {
  outline: 2px solid rgb(var(--v-theme-ink-strong));
  outline-offset: 2px;
}

.blog-group__chevron {
  transition: transform 0.15s cubic-bezier(0.23, 1, 0.32, 1);
}

[aria-expanded="true"] .blog-group__chevron {
  transform: rotate(180deg);
}

/* Columns the eye can run down: the list grows past a hundred names. A name
   keeps its chips, which wrap under it rather than into the next column. */
.blog-group .blog-group__names {
  column-gap: 16px;
  columns: 16rem;
  list-style: none;
  margin: 0 0 8px;
  padding: 0;
}

.blog-group .blog-group__names > li {
  align-items: center;
  break-inside: avoid;
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin: 0;
  padding: 2px 0;
}

.blog-group .blog-group__name {
  color: rgb(var(--v-theme-ink-strong));
  text-decoration: none;
}

.blog-group .blog-group__name:hover,
.blog-group .blog-group__name:focus-visible {
  text-decoration: underline;
}

.blog-group__chip {
  font-size: 12px;
}

.blog-group__label {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 13px;
}

.blog-group .blog-group__source {
  color: rgb(var(--v-theme-ink-neutral));
  font-size: 13px;
  margin: 12px 0 0;
}

@media (max-width: 599.98px) {
  .blog-group__more {
    width: 100%;
  }

  .blog-group .blog-group__names {
    columns: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .blog-group__chevron {
    transition: none;
  }
}
</style>
