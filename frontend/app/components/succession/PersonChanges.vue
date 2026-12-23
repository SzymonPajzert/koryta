<template>
  <section
    v-if="failed"
    ref="answer"
    tabindex="-1"
    class="px-2"
    data-testid="person-successions-error"
  >
    <div
      class="k-note text-caption text-medium-emphasis d-flex align-center ga-2"
    >
      <v-icon :icon="mdiAlertCircleOutline" size="15" />
      <span>Nie udało się wczytać zmian na stanowiskach. Odśwież stronę.</span>
    </div>
  </section>

  <PageSection
    v-else
    title="Zmiany na stanowisku"
    :icon="mdiSwapVertical"
    data-testid="person-successions"
  >
    <template #lead>
      <!-- Folded until the reader asks (decision on 2026-12-23). The button
           stays, loading, until the answer is in, so the section opens once. -->
      <template v-if="!data">
        <p class="k-lead">
          Kto zajmował te stanowiska przed tą osobą i po niej.
        </p>
        <v-btn
          variant="outlined"
          rounded="lg"
          height="44"
          class="text-none mb-2"
          :append-icon="mdiChevronDown"
          :loading="opened"
          data-testid="person-successions-open"
          @click="open"
        >
          Pokaż zmiany
        </v-btn>
      </template>
      <!-- Even where nothing was found: the reader asked, and this answers. -->
      <p
        v-else
        ref="answer"
        tabindex="-1"
        class="k-lead"
        data-testid="person-successions-coverage"
      >
        {{ coverage }}
      </p>

      <!-- Why the section is shorter than the register. Said out loud: 896 of
           6,592 people in the register have a page, so for a logged out reader
           this is often most of what was found. -->
      <p
        v-if="hidden"
        class="k-lead"
        data-testid="person-successions-hidden"
        data-hidden-count="1"
      >
        Nie pokazujemy jeszcze {{ hidden }}
        {{ hidden === 1 ? "zmiany" : "zmian" }} — brakuje strony jednej z osób,
        więc nie nazywamy jej tutaj.
      </p>
    </template>

    <article
      v-for="change in changes"
      :key="change.key"
      class="k-card k-card--accent succ"
      :data-testid="change.testid"
    >
      <div class="succ__head">
        <v-icon
          :icon="mdiOfficeBuildingOutline"
          size="15"
          class="succ__head-icon"
        />
        <NuxtLink :to="change.companyUrl" class="link-plain succ__company">
          {{ change.companyName }}
        </NuxtLink>
        <!-- The comma is for a reader of the text, which ran the company
             into the role - "ŁÓDŹRada Nadzorcza". Hidden, because this head
             is a line of text rather than a flex row, so a space would show. -->
        <span class="succ__role"
          ><span class="visually-hidden">, </span>{{ change.role }}</span
        >
      </div>

      <div class="succ__flow">
        <div
          class="succ__side"
          :class="{ 'succ__side--self': change.from.self }"
        >
          <div class="succ__label">{{ change.from.label }}</div>
          <div class="succ__name">
            <NuxtLink
              v-if="change.from.url"
              :to="change.from.url"
              class="link-plain"
            >
              {{ change.from.name }}
            </NuxtLink>
            <span v-else>{{ change.from.name }}</span>
            <PartyChip
              v-for="chip in change.from.chips"
              :key="chip.party"
              :party="chip.party"
              :tie="chip.tie"
            />
          </div>
          <div class="succ__when">{{ change.from.when }}</div>
        </div>

        <div class="succ__mid">
          <v-icon :icon="mdiArrowRight" size="18" class="succ__arrow" />
          <span class="succ__gap" :class="gapClass(change.gapDays)">
            {{ gapLabel(change.gapDays) }}
          </span>
          <!-- A whole board changed that day, so the card names one of the
               people who left rather than the one this person followed - which
               is not something the register records. -->
          <span
            v-if="change.batchNote"
            class="succ__hedge"
            data-testid="succession-batch-note"
          >
            {{ change.batchNote }}
          </span>
        </div>

        <div class="succ__side" :class="{ 'succ__side--self': change.to.self }">
          <div class="succ__label">{{ change.to.label }}</div>
          <div class="succ__name">
            <NuxtLink
              v-if="change.to.url"
              :to="change.to.url"
              class="link-plain"
            >
              {{ change.to.name }}
            </NuxtLink>
            <span v-else>{{ change.to.name }}</span>
            <PartyChip
              v-for="chip in change.to.chips"
              :key="chip.party"
              :party="chip.party"
              :tie="chip.tie"
            />
          </div>
          <div class="succ__when">{{ change.to.when }}</div>
        </div>
      </div>
    </article>
  </PageSection>
</template>

<script lang="ts" setup>
import {
  mdiAlertCircleOutline,
  mdiArrowRight,
  mdiChevronDown,
  mdiOfficeBuildingOutline,
  mdiSwapVertical,
} from "@mdi/js";
import { useCurrentUser } from "vuefire";
import { trackGoal } from "~/composables/analytics";
import { authFetch } from "~/composables/auth";
import { generateEntityUrl } from "~~/shared/slugs";
import { gapLabel } from "~~/shared/succession";
import { shortDate } from "~~/shared/dates";
import type {
  PersonSuccession,
  PersonSuccessions,
} from "~~/server/api/edges/successions.get";
import {
  listedChips,
  type ListedChip,
  type PartyFields,
} from "~~/shared/mainParty";

const props = defineProps<{
  personId: string;
  personName: string;
  /** This person's own party fields, for their side of a handover. The
   * endpoint names the parties of the *other* side only, because that is the
   * half the page does not already hold. */
  personParties?: PartyFields;
  /** How many relations the history above this section lists, so the coverage
   * line can say "2 z 8" rather than "2". Left out where the caller does not
   * know, and then the line says how many were matched and no more. */
  relationCount?: number;
}>();

/** What a role nobody recorded is called. The pairing drops spells with no
 * role, so this should never be reached - it is here so that a hand-made edge
 * cannot print an empty gap where the seat should be. */
const NO_ROLE = "funkcja niepodana w rejestrze";

/** Whether the reader asked for the section. */
const opened = ref(false);

// `useCurrentUser` rather than `useAuthState`, which would open a Firestore
// subscription this never reads.
const user = useCurrentUser();

/** Asked for on the click and never before it, the server's render included:
 * the answer reads every spell at each of the person's employers and every
 * person in them. */
const { data, status, execute } = authFetch<PersonSuccessions>(
  "/api/edges/successions",
  {
    query: { personId: props.personId },
    // Named after the person and this section: the review queue draws the same
    // person while their page takes its place, and a request they shared would
    // go by the `enabled` of whichever came first.
    key: `person-successions-${props.personId}-${useId()}`,
    // Holds back the render, the page load and whatever refreshes the page's
    // data, and does not ask by itself once true: `open` does.
    enabled: opened,
    // Again once somebody signs in on the page: they are also shown the
    // people whose page is a draft.
    watch: [() => !!user.value],
  },
);

function open() {
  // The button still answers to the keyboard while it loads.
  if (opened.value) return;
  opened.value = true;
  trackGoal("osoba:successions-opened");
  void execute();
}

/** What took the button's place: the answer's first line, or the note that
 * none came. It takes the focus the button had, or a keyboard would be back at
 * the top of the page - unless the reader has moved on to something else. */
const answer = ref<HTMLElement | null>(null);
watch(answer, (el) => {
  if (document.activeElement === document.body) {
    el?.focus({ preventScroll: true });
  }
});

const failed = computed(() => status.value === "error");
const posts = computed<PersonSuccession[]>(() => data.value?.posts ?? []);
const hidden = computed(() => data.value?.hidden ?? 0);

/* ---------- the cards ---------- */

type SideView = {
  /** Invariant, so no sentence here has to know anybody's gender: the label
   * names the position in the handover, never what the person did. */
  label: string;
  name: string;
  chips: ListedChip[];
  /** Absent for this person: a link back to the page the reader is on. */
  url?: string;
  self: boolean;
  when: string;
};

/** This person's own spell, as the side of a handover they are on. */
function selfSide(post: PersonSuccession, label: string): SideView {
  return {
    label,
    name: props.personName,
    chips: listedChips(props.personParties),
    self: true,
    when: selfTerm(post),
  };
}

function selfTerm(post: PersonSuccession): string {
  if (post.start && post.end) {
    return `kadencja ${shortDate(post.start)} – ${shortDate(post.end)}`;
  }
  if (post.start) return `kadencja od ${shortDate(post.start)} · nadal trwa`;
  if (post.end) return `kadencja do ${shortDate(post.end)}`;
  return "brak dat kadencji";
}

/** One handover, read from this person's side.
 *
 * `from` is whoever left the seat and `to` whoever took it, whichever of the
 * two this person is - so the arrow between them always points the way the
 * seat moved, and the labels never have to be conditional in the template.
 */
type Change = {
  key: string;
  testid: string;
  companyName: string;
  companyUrl: string;
  role: string;
  gapDays: number;
  from: SideView;
  to: SideView;
  /** Set when a whole board changed on this day, so which of the departing
   * members this person actually followed is not something the register says.
   * The card names one of them and admits as much. */
  batchNote: string | null;
};

const changes = computed<Change[]>(() =>
  posts.value.flatMap((post, index) => {
    const neighbour = post.predecessor ?? post.successor;
    if (!neighbour) return [];

    const other: SideView = {
      label: post.predecessor
        ? "Wcześniej na tym stanowisku"
        : "Następnie na tym stanowisku",
      name: neighbour.personName,
      chips: listedChips(neighbour),
      url: generateEntityUrl(
        "person",
        neighbour.personId,
        neighbour.personName,
      ),
      self: false,
      when: post.predecessor
        ? neighbour.end
          ? `kadencja do ${shortDate(neighbour.end)}`
          : "koniec kadencji nieznany"
        : neighbour.start
          ? `kadencja od ${shortDate(neighbour.start)}`
          : "początek kadencji nieznany",
    };
    const mine = selfSide(post, "Ta osoba");

    return [
      {
        // The edge on the other side is what makes a card unique: this person
        // can hold two spells of one seat, and the index alone would reorder
        // the cards under a refetch.
        batchNote:
          post.batchSize > 1
            ? `Tego dnia zmieniło się ${post.batchSize} stanowisk tej samej ` +
              "funkcji - rejestr nie wskazuje, kto zajął czyje miejsce."
            : null,
        key: `${neighbour.edgeId}-${index}`,
        testid: post.predecessor
          ? "succession-predecessor"
          : "succession-successor",
        companyName: post.companyName,
        companyUrl: generateEntityUrl(
          "place",
          post.companyId,
          post.companyName,
        ),
        role: post.role.trim() || NO_ROLE,
        gapDays: neighbour.gapDays,
        from: post.predecessor ? other : mine,
        to: post.predecessor ? mine : other,
      },
    ];
  }),
);

/** Handovers are counted per seat, not per card: a post this person both took
 * over and handed on is one relation in the history above and would otherwise
 * be counted twice against it. */
const matched = computed(
  () =>
    new Set(
      posts.value.map(
        (post) => `${post.companyId}|${post.role}|${post.start}|${post.end}`,
      ),
    ).size,
);

/** What the section covers, in the reader's terms rather than ours.
 *
 * The second sentence is the one that matters: a handover is an inference from
 * two filings, so a seat with no card is far more often a seat whose other
 * half the register never recorded than a seat that was newly created. */
const coverage = computed(() => {
  const total = props.relationCount;
  const of =
    total === undefined
      ? ""
      : ` — ${matched.value} z ${total} ${total === 1 ? "powiązania" : "powiązań"}`;
  return (
    `Stanowiska, przy których rejestr wskazuje poprzednika lub następcę${of}. ` +
    "Brak wpisu nie znaczy, że stanowisko było nowe: częściej w rejestrze " +
    "brakuje drugiej strony zmiany."
  );
});

/** Three different facts, not one number with a sign - so the pill that says
 * "tego samego dnia" and the one that says the two filings overlap cannot be
 * mistaken for each other. */
function gapClass(gapDays: number): string {
  if (gapDays === 0) return "succ__gap--same";
  return gapDays < 0 ? "succ__gap--overlap" : "";
}
</script>

<style scoped>
/* The card, the heading and the lead are global (`app.vue`) - a section draws
   its own chrome but its entries are somebody else's component, so a scoped
   rule cannot reach them and every component that tried ended up with a
   slightly different card. What is left here is this section's own idiom. */

/* ---- one handover ---- */

.succ {
  margin-bottom: 8px;
  padding: 11px 12px 12px 14px;
}

.succ__head {
  line-height: 1.4;
}

.succ__head-icon {
  color: rgba(var(--v-theme-on-surface), 0.38);
  margin-right: 5px;
  vertical-align: baseline;
}

.succ__company {
  color: rgba(var(--v-theme-on-surface), 0.87);
  font-size: 0.8125rem;
  font-weight: 700;
}

.visually-hidden {
  border: 0;
  clip: rect(0, 0, 0, 0);
  height: 1px;
  margin: -1px;
  overflow: hidden;
  padding: 0;
  position: absolute;
  white-space: nowrap;
  width: 1px;
}

.succ__role {
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-size: 0.75rem;
  margin-left: 6px;
}

.succ__flow {
  align-items: stretch;
  display: flex;
  gap: 10px;
  margin-top: 10px;
}

.succ__side {
  flex: 1 1 0;
  min-width: 0;
}

/* Which of the two is the person whose page this is. Sage as a border, so the
   marker costs no contrast. */
.succ__side--self {
  border-left: 2px solid rgba(var(--v-theme-primary), 0.9);
  padding-left: 10px;
}

.succ__label {
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-size: 0.625rem;
  letter-spacing: 0.07em;
  line-height: 1.6;
  text-transform: uppercase;
}

.succ__name {
  align-items: center;
  color: rgba(var(--v-theme-on-surface), 0.87);
  display: flex;
  flex-wrap: wrap;
  font-size: 0.8125rem;
  font-weight: 600;
  gap: 5px;
  line-height: 1.4;
  margin-top: 2px;
}

.succ__when {
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-size: 0.6875rem;
  margin-top: 3px;
}

.succ__mid {
  align-items: center;
  display: flex;
  flex: 0 0 auto;
  flex-direction: column;
  gap: 5px;
  justify-content: center;
  max-width: 15ch;
}

.succ__arrow {
  color: rgba(var(--v-theme-on-surface), 0.38);
}

/* Deliberately plain: it is a caveat, not a warning, and a coloured box round
   it would make the commonest case on the site look like an error. */
.succ__hedge {
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-size: 0.7rem;
  line-height: 1.35;
  max-width: 22ch;
  text-align: center;
}

.succ__gap {
  background: rgba(var(--v-theme-on-surface), 0.06);
  border-radius: 6px;
  color: rgba(var(--v-theme-on-surface), 0.7);
  font-size: 0.6875rem;
  line-height: 1.5;
  padding: 1px 6px;
  text-align: center;
}

/* The common case, and the one worth seeing from across the page: the register
   recorded the handover as a handover. */
.succ__gap--same {
  background: rgba(var(--v-theme-primary), 0.38);
  color: rgba(var(--v-theme-on-surface), 0.87);
  font-weight: 600;
  white-space: nowrap;
}

/* Two filings that disagree, which is worth saying out loud rather than
   rendering as a negative number of days. */
.succ__gap--overlap {
  background: rgba(var(--v-theme-secondary), 0.75);
  color: rgba(var(--v-theme-on-surface), 0.87);
  font-weight: 600;
}

/* ---- phone: the two sides stack and the arrow turns with them ---- */
@media (max-width: 600px) {
  .succ__flow {
    flex-direction: column;
    gap: 6px;
  }

  .succ__mid {
    align-items: center;
    flex-direction: row;
    gap: 8px;
    justify-content: flex-start;
    max-width: none;
    padding-left: 2px;
  }

  .succ__arrow {
    transform: rotate(90deg);
  }
}
</style>
