<template>
  <!-- Nothing at all when there is nothing to list and no way to add one:
       after the de-duplication fix a company whose only relations were its own
       still drew the heading over an empty list. An editor keeps it, because
       „Dodaj" lives in it. Same guard ConnectionList has carried all along. -->
  <v-list
    v-if="edges.length > 0 || canAdd"
    class="px-2"
    variant="flat"
    data-testid="relations-history"
  >
    <div class="d-flex align-center justify-space-between mb-2">
      <h3 class="text-h6">Historia powiązań</h3>
      <!-- Outlined rather than `variant="text" color="primary"`: sage ink on
           white is 1.85:1 on this theme, and this is the one control in the
           section. -->
      <v-btn
        v-if="canAdd"
        variant="outlined"
        size="small"
        rounded="lg"
        :prepend-icon="mdiPlus"
        data-testid="add-relation-employment"
        @click="emit('add')"
      >
        Dodaj
      </v-btn>
    </div>

    <div class="pa-1">
      <v-list-item
        v-for="edge in edgesSorted"
        :key="edge.id"
        :to="rowLink(edge)"
        :target="newTab ? '_blank' : undefined"
        class="history-row mt-1"
        rounded
      >
        <template #prepend>
          <v-icon :icon="entityIcon(edge.richNode.type)" />
        </template>

        <!-- `title` because the phone clamps this to two lines: a registry
             name runs to sixty characters and the ellipsis has to leave the
             full one somewhere. -->
        <v-list-item-title
          class="text-subtitle-2 font-weight-bold text-wrap"
          :title="edge.richNode.name"
        >
          {{ edge.richNode.name }}
        </v-list-item-title>

        <div class="d-flex align-center flex-wrap ga-2">
          <span class="text-caption text-medium-emphasis text-wrap">
            {{ edgeLabel(edge) }}
          </span>
          <!-- What the candidacy was for. The ingest names every one of them
               „kandydatura", so a run for the Senate and one for a gmina
               council read alike without it. Bold, as `ShortNode` prints it:
               it is the word on the row that says which kind of election this
               was. -->
          <span
            v-if="officeOf(edge)"
            class="text-caption font-weight-bold"
            :data-testid="`edge-office-${edge.id}`"
          >
            {{ officeOf(edge) }}
          </span>
          <!-- Whose party the person at the other end is in. Never collides
               with the candidacy chip below: that one only shows on `election`
               rows, whose far end is a place. -->
          <PartyChip v-for="party in partiesOf(edge)" :key="party" :party />
          <PartyChip v-if="partyOf(edge)" :party="partyOf(edge)!" />
          <!-- What PKW says of the candidate's ties beyond the list: who backed
               the run, and a party they declared. Before the committee's name,
               beside the list's party, because it says more than the name of a
               voters' committee does (decision on 2026-11-17).
               A backing party is the backing chip alone, which says what it is
               on hover, as the list's party has no label either (decision on
               2026-11-17). A backer named by its name - no party, or one under
               „Inne” - keeps the word: its name beside the committee's would
               read as one. What the row already says is not said again; see
               `backingOf`. -->
          <span
            v-if="pkw.get(edge)"
            class="statements"
            :data-testid="`edge-statements-${edge.id}`"
          >
            <span v-if="pkw.get(edge)!.backing" class="statement">
              <span
                v-if="pkw.get(edge)!.backing!.name"
                class="statement__label"
              >
                poparcie
              </span>
              <PartyChip
                v-for="party in pkw.get(edge)!.backing!.parties"
                :key="party"
                :party
                tie="backing"
                :note="`Poparcie kandydatury (PKW: ${pkw.get(edge)!.backing!.said})`"
              />
              <span
                v-if="pkw.get(edge)!.backing!.name"
                class="statement__name"
                :title="`PKW: ${pkw.get(edge)!.backing!.said}`"
              >
                {{ pkw.get(edge)!.backing!.name }}
              </span>
            </span>
            <span v-if="pkw.get(edge)!.members.length" class="statement">
              <span class="statement__label">członek</span>
              <PartyChip
                v-for="party in pkw.get(edge)!.members"
                :key="party"
                :party
                :note="`PKW: ${edge.party_member}`"
              />
            </span>
          </span>
          <!-- `text-break`: PKW joins coalition names with a dot and no space
               („PLATFORMA.NOWOCZESNA”), a word a phone's column cannot hold. -->
          <span
            v-if="committeeOf(edge)"
            class="text-caption text-medium-emphasis text-wrap text-break"
          >
            {{ committeeOf(edge) }}
          </span>
          <v-chip
            v-if="wonSeat(edge)"
            size="x-small"
            color="success"
            variant="flat"
            :data-testid="`edge-elected-${edge.id}`"
          >
            Wybrany
          </v-chip>
          <ChipPublicCompany :company="edgeCompany(edge)" />
          <!-- Which sector the employer belongs to, so a career reads as the
               shape it has - three railways and a water utility - rather than
               four registry names the reader has to recognise one by one. Draws
               nothing where the row is not a company, or where nobody has filed
               one under a sector. -->
          <ChipCompanyCategories :company="edgeCompany(edge)" />
          <!-- A candidacy in a second place of the same election: somebody
               else's, one of the two. Before the draft badge, whose
               „Opublikuj" is what would put it live. -->
          <ChipPlaceClash :edge :clash="clashOf.get(edge)" />
          <!-- Whether the relation itself is live. Among the chips rather than
               among the buttons on the right: it says what the row *is*, the
               way the sector and the party do, and the one control it carries
               belongs next to the words that explain it. -->
          <ChipEdgeDraftStatus
            :edge-id="edge.id"
            :published="edge.visibility"
            :publishable="isPublishable(edge)"
            @published="emit('published')"
          />
          <!-- Last, where the bar sits on a wide screen. On a phone the bar is
               a 200px track in a 210px column, clipped at both ends, and the
               dates it captions are the only part of it that survives the
               width - so below md the row prints them and drops the track.
               The leading space is for a reader of the text, where the row
               read "ZarządPO2026-08-28"; at the start of a flex item it is
               never drawn. -->
          <span
            v-if="isDated(edge)"
            class="d-md-none text-caption text-medium-emphasis"
          >
            {{ ` ${relationPeriodLabel(edge.start_date, edge.end_date)}` }}
          </span>
        </div>

        <!-- Who sat here before. A `v-for` over nought or one so the lookup is
             read once per row rather than four times, and only the predecessor:
             the section below the card carries both directions, and this row
             already holds a company, a role, a chip, a bar and two dates. -->
        <div
          v-for="predecessor in predecessorOf(edge)"
          :key="predecessor.edgeId"
          class="history-row__rail"
          :data-testid="`edge-predecessor-${edge.id}`"
        >
          <v-icon
            :icon="mdiArrowUp"
            size="13"
            class="history-row__rail-icon"
            aria-hidden="true"
          />
          <span class="history-row__rail-label">Wcześniej:</span>
          <!-- „m.in." where a whole board changed on one day. The register
               struck four names off and entered four, and which of them took
               whose chair is an assignment the pairing made up; naming one of
               them flatly would assert something nobody recorded. -->
          <span
            v-if="predecessor.batchSize > 1"
            class="history-row__rail-label"
            :title="batchNote(predecessor.batchSize)"
          >
            m.in.
          </span>
          <!-- Text, not a link. The row itself is an anchor to the other end of
               the relation, and an anchor inside an anchor is invalid HTML -
               the parser closes the outer one and reopens it around each
               fragment, which split this row into three boxes. Clicking
               through to the predecessor is what „Zmiany na stanowisku" below
               is for. -->
          <!-- Leading spaces, as in the dates above: the rail is a flex
               row, so they are never drawn, but a snippet reads it as text. -->
          <span class="history-row__rail-name">
            {{ ` ${predecessor.personName}` }}
          </span>
          <PartyChip v-for="party in predecessor.parties" :key="party" :party />
          <span class="history-row__rail-gap">
            {{ ` ${gapLabel(predecessor.gapDays)}` }}
          </span>
        </div>

        <template #append>
          <div class="d-flex align-center ga-2">
            <!-- `data-nosnippet`: the bar captions the same two dates the
                 row prints below `md`, and the page's text carries both, so a
                 search result read every period twice. -->
            <div v-if="isDated(edge)" class="d-none d-md-flex" data-nosnippet>
              <ChipRelativeDuration
                :start="edge.start_date"
                :end="edge.end_date"
                :min-start="minStart"
                :max-end="maxEnd"
              />
            </div>
            <!-- What the claim rests on. The row itself is a link to the other
                 end, so this stops the click rather than letting it navigate
                 away from the relation it is about. -->
            <v-btn
              v-if="edge.id && (sourceCount(edge) > 0 || canCite)"
              variant="text"
              size="small"
              class="px-1"
              :color="sourceCount(edge) > 0 ? undefined : 'medium-emphasis'"
              :title="
                sourceCount(edge) > 0
                  ? 'Pokaż źródła powiązania'
                  : 'Dodaj źródło powiązania'
              "
              :data-testid="`edge-sources-open-${edge.id}`"
              @click.stop.prevent="emit('sources', edge)"
            >
              <v-icon
                :icon="
                  sourceCount(edge) > 0
                    ? mdiFileDocumentMultipleOutline
                    : mdiFileDocumentPlusOutline
                "
                size="small"
              />
              <span v-if="sourceCount(edge) > 0" class="ml-1 text-caption">
                {{ sourceCount(edge) }}
              </span>
            </v-btn>
            <!-- Correcting what the row says. Between the sources and the
                 bin because that is the order of how much a mistake costs -
                 cite it, fix it, remove it - and because this is the control
                 the row is most often clicked for: a job title read off the
                 register is right about the company and wrong about the job
                 more often than it is wrong about either end. Stops the click
                 like its neighbours; the row is a link to the other end. -->
            <v-btn
              v-if="edge.id && canCorrect"
              variant="text"
              size="small"
              class="px-1"
              color="ink-warning"
              title="Popraw powiązanie"
              :icon="mdiPencilOutline"
              :data-testid="`edge-edit-${edge.id}`"
              @click.stop.prevent="emit('edit', edge)"
            />
            <!-- Admins only, and last in the row: this is the one control here
                 that takes something away. Stops the click for the same reason
                 the sources button does - the row is a link to the other end. -->
            <v-btn
              v-if="edge.id && canRemove"
              variant="text"
              size="small"
              color="error"
              class="px-1"
              title="Usuń powiązanie"
              :icon="mdiTrashCanOutline"
              :data-testid="`edge-remove-${edge.id}`"
              @click.stop.prevent="emit('remove', edge)"
            />
          </div>
        </template>
      </v-list-item>
    </div>
  </v-list>
</template>

<script lang="ts" setup>
import {
  mdiArrowUp,
  mdiFileDocumentMultipleOutline,
  mdiFileDocumentPlusOutline,
  mdiPencilOutline,
  mdiPlus,
  mdiTrashCanOutline,
} from "@mdi/js";
import { entityIcon } from "~/utils/entityIcon";
import { relationPeriodLabel } from "~/utils/relationPeriod";
import { gapLabel } from "~~/shared/succession";
import { displayRole } from "~~/shared/companyBodies";
import { asArray, type Company } from "~~/shared/model";
import { withoutRedundantRoleless } from "~~/shared/rolelessSpells";
import { placeClashes, type PlaceClash } from "~~/shared/twoPlaces";
import type { PersonSuccession } from "~~/server/api/edges/successions.get";
import { nodeLinkUrl } from "~~/shared/slugs";
import { backingOf, membershipOf } from "~/utils/partyStatements";

/** Whoever held a seat before the spell an edge records, as the successions
 * endpoint names them, plus how many seats changed hands that day. */
type Predecessor = NonNullable<PersonSuccession["predecessor"]> & {
  batchSize: number;
};

const props = defineProps<{
  edges: EdgeNode[];
  /** Whether this section offers adding a relation. */
  canAdd?: boolean;
  /** Whether each row offers citing the relation to an article. A reader who
   * cannot cite still sees the count on the relations that have one. Separate
   * from `canCorrect` because not every host mounts the sources dialog - the
   * drawer does not - and a button that emits into nothing is worse than no
   * button. */
  canCite?: boolean;
  /** Whether each row offers correcting what the relation says. Open to anyone
   * signed in: `/api/edges/update` files a contributor's version as a proposal
   * rather than applying it. */
  canCorrect?: boolean;
  /** Whether each row offers taking the relation off the graph outright, which
   * is an administrator's decision and nobody else's. */
  canRemove?: boolean;
  /** Whether the page these relations hang off is itself published. Decides
   * whether an unpublished row offers an admin the way to publish it - a
   * relation to a draft page cannot go live, and the draft's own „Opublikuj"
   * dialog carries its relations along anyway. Left undefined where the surface
   * does not know; see `edgeIsPublishable`. */
  subjectPublished?: boolean;
  /** The institution this list belongs to, on the page that *is* one.
   *
   * A person's page has a different company on every row and reads it off the
   * row itself; a company's page has one, and its rows hold the people. Only
   * the second case needs telling, which is why this is optional - see
   * `roleOwner`. */
  company?: Company;
  /** Who held each seat before, keyed by the edge id of the spell that took it
   * over. Optional because most callers of this card do not ask
   * `/api/edges/successions` at all - and because the successions of a company
   * page's rows are somebody else's, not this person's.
   *
   * The endpoint answers per post rather than per edge, so a caller builds this
   * with `predecessorsByEdge` (app/utils/succession.ts) rather than by hand. */
  predecessors?: Record<string, Predecessor>;
  /** Whether a row opens the page at its far end in a tab of its own rather
   * than in place of this one. For a host whose place is worth keeping: the
   * note queue, whose „Cofnij" only reaches the verdicts given since the page
   * was opened. The router's own navigation stands aside for `_blank`, so the
   * browser opens the tab. */
  newTab?: boolean;
  /** Whether a row whose far end nobody has published is drawn without a
   * link. Off by default, which is right for everybody who can open drafts.
   * The logged out teaser of an unpublished person turns it on: there the
   * company at the far end may be a draft too, and a link to it would only be
   * a second wall. (On rather than off as the special case because an absent
   * boolean prop is `false`.) */
  unlinkDrafts?: boolean;
}>();

const emit = defineEmits<{
  add: [];
  sources: [edge: EdgeNode];
  edit: [edge: EdgeNode];
  remove: [edge: EdgeNode];
  /** A row went live. The badge hides itself, so a caller that draws the same
   * relation only here need not listen; the ones that also draw it in a graph
   * refetch on this. */
  published: [];
}>();

/** Where a row leads: the page at its far end, unless that page is a draft
 * this list was asked not to link to. */
function rowLink(edge: EdgeNode): string | undefined {
  if (props.unlinkDrafts && edge.richNode.visibility === false) {
    return undefined;
  }
  return nodeLinkUrl(edge.richNode);
}

/** Whether the row's „Opublikuj" is offered, for this list's subject. */
function isPublishable(edge: EdgeNode): boolean {
  return edgeIsPublishable(edge, props.subjectPublished);
}

/** How many articles a relation is cited to. An edge that predates
 * `references`, or one the graph returned without it, counts as none rather
 * than breaking the row. */
function sourceCount(edge: EdgeNode) {
  return edge.references?.length ?? 0;
}

/** The rows this card lists: every relation it was handed, less the role-less
 * copy of a prokura the same person also holds under its name over the same
 * time. PZO Gliwice listed one of its prokurents as „Prokurent" and again as
 * „Zatrudniony/a w", both from 2026-07-14 - one appointment, stored twice. See
 * `withoutRedundantRoleless`, which is also why a role-less row beside a
 * zarząd seat stays: that one is a different post.
 *
 * Here rather than in each host, so the person's page, the company's,
 * `/eksploruj/nowe` and the drawer cannot disagree about it. The row is only
 * left out of the list; the stored copy is still there, and taking the 35 such
 * copies out of the database is a job for a migration rather than for 35
 * clicks on a bin. */
const listedEdges = computed(() =>
  withoutRedundantRoleless(props.edges, employmentSpell),
);

/** What PKW says on each candidacy beyond its list: who backed it, and a
 * party the candidate declared that the row does not already name. Only the
 * rows where it says something. */
const pkw = computed(() => {
  const byRow = new Map<
    EdgeNode,
    { backing: ReturnType<typeof backingOf>; members: string[] }
  >();
  for (const edge of listedEdges.value) {
    const said = { backing: backingOf(edge), members: membershipOf(edge) };
    if (said.backing || said.members.length) {
      byRow.set(edge, said);
    }
  }
  return byRow;
});

/** The clash each candidacy row takes part in, where it puts its person in a
 * second place of one election - see shared/twoPlaces.ts. Over every row, the
 * published and the drafts alike: a signed in reader is handed both, and
 * either side may be the one that is not this person's. */
const clashOf = computed(() => {
  const byRow = new Map<EdgeNode, PlaceClash<EdgeNode>>();
  const clashes = placeClashes(listedEdges.value, (edge) =>
    edge.type === "election"
      ? {
          personId: edge.source,
          regionId: edge.target,
          startDate: edge.start_date,
          position: edge.position,
          byElection: edge.by_election,
        }
      : undefined,
  );
  for (const clash of clashes) {
    for (const row of clash.rows) byRow.set(row, clash);
  }
  return byRow;
});

const edgesSorted = computed(() => {
  return listedEdges.value.toSorted((a, b) => {
    if (!a.start_date) return -1;
    if (!b.start_date) return 1;

    return b.start_date.localeCompare(a.start_date);
  });
});

const minStart = computed(() => {
  return edgesSorted.value
    .map((e) => e.start_date)
    .filter((d): d is string => !!d)
    .toSorted((a, b) => a?.localeCompare(b))[0];
});

const maxEnd = computed(() => {
  return new Date().toISOString().split("T")[0];
});

/** Whose organ decides what a row's role is called.
 *
 * The row holds one end of the relation and the page holds the other, so which
 * of the two is the institution depends on whose page this is. `edgeCompany`
 * answers it for a person's rows; `company` is a company page telling this card
 * about itself, because there the far end is a person and the row alone cannot
 * say. */
function roleOwner(edge: EdgeNode): Company | undefined {
  return edgeCompany(edge) ?? props.company;
}

/** What the row calls the relation.
 *
 * `edge.label` is the edge's own name, which for a supervisory seat is
 * "Rada Nadzorcza" whatever the institution's organ is really called - so a
 * hospital's rada społeczna would read as a supervisory board it does not
 * have. See `displayRole`.
 */
function edgeLabel(edge: EdgeNode) {
  return displayRole(edge.label, roleOwner(edge)) ?? edge.label;
}

/** The office a candidacy was for - "Sejm", "Senat", "Rada gminy", or
 * "Samorząd" for a local election nothing has named the seat of yet (see the
 * `election` entry in server/utils/edges.ts).
 *
 * Guarded on the type for the reason `partyOf` is. */
function officeOf(edge: EdgeNode): string | undefined {
  return edge.type === "election" ? edge.position || undefined : undefined;
}

/** The party a candidacy was run for, on the edges that assert one.
 *
 * Only `election` edges carry it in the schema, but the check is explicit: a
 * hand-made edge of another type that picked up a stray `party` should not
 * start rendering a party chip on somebody's profile.
 */
function partyOf(edge: EdgeNode): string | undefined {
  return edge.type === "election" ? edge.party || undefined : undefined;
}

/** The electoral committee a candidacy was run under.
 *
 * Shown next to the party rather than instead of it: `party` is the national
 * brand a committee was mapped onto, `committee` its full registered name, and
 * for a local committee ("KWW Wspólny Kalisz") there is no party at all. Both
 * are dropped when they say the same thing, which is the case for the committees
 * whose name *is* the party.
 */
function committeeOf(edge: EdgeNode): string | undefined {
  if (edge.type !== "election" || !edge.committee) return undefined;
  const party = partyOf(edge);
  if (party && party.toLowerCase() === edge.committee.toLowerCase()) {
    return undefined;
  }
  return edge.committee;
}

/** Whether PKW recorded this candidacy as winning the mandate.
 *
 * Only a win renders. `elected` is stored as a bare boolean, and `false` is
 * what `useEdgeEdit` writes for every box a contributor left unticked, so it
 * does not mean "lost" - it means nobody said, which is also true of the 70%
 * of PKW's register that publishes no result at all. A "Przegrał" chip built
 * on that would be a claim about a named person drawn from an absence.
 *
 * Guarded on the type for the reason `committeeOf` is: the card lists every
 * relation a person has, and only a candidacy can be won.
 */
function wonSeat(edge: EdgeNode): boolean {
  return edge.type === "election" && edge.elected === true;
}

/** Whether the edge asserts a period at all.
 *
 * The card lists every relation a person has, not only the employment it is
 * named after, and some kinds carry no dates by construction - a `connection`
 * has no date fields in the schema. Drawing a full-width bar for those claims a
 * span nobody recorded, so they get the label and nothing else. */
function isDated(edge: EdgeNode): boolean {
  return !!(edge.start_date || edge.end_date);
}

/** The parties of the person a row leads to.
 *
 * This list was the last one on the site that named a person without them. A
 * `connection` row on somebody's page said only "Powiązanie z" and a name; on a
 * company's page the same rows are the board, and "Obecny skład" and "Kto kogo
 * zastąpił" directly above them - `succession/CompanyChanges.vue` - chip every
 * name they print, as does the graph below, which colours a node by party.
 *
 * Read off the far end's node, unlike `partyOf` above: this is an affiliation
 * the other person's page asserts, not a claim the relation makes. Through
 * `asArray` because a node written before 2026-07-28 stores its `parties` as
 * `{"0": "PiS"}` rather than as an array - see `asArray`.
 */
function partiesOf(edge: EdgeNode): string[] {
  return asArray<string>(edgePerson(edge)?.parties);
}

/** The predecessor of one row, as nought or one of them.
 *
 * A list so the template can `v-for` it: `v-if` would mean looking the edge up
 * again for every field it prints, each behind a non-null assertion. */
/** Why a predecessor is hedged, spelled out for whoever hovers it. */
function batchNote(batchSize: number): string {
  return (
    `Tego dnia zmieniło się ${batchSize} stanowisk tej samej funkcji. ` +
    "Rejestr nie wskazuje, kto zajął czyje miejsce."
  );
}

function predecessorOf(edge: EdgeNode): Predecessor[] {
  const predecessor = edge.id ? props.predecessors?.[edge.id] : undefined;
  return predecessor ? [predecessor] : [];
}
</script>

<style scoped>
/* The rows were `base-color="surface-light"`, which paints the whole list a
   low-contrast grey slab. This is `card/Employment.vue`'s idiom instead: a
   white surface, a hairline, and sage kept for the hover border - never for
   ink, which on this theme is 1.85:1. */
.history-row {
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-border-color), 0.16);
  transition:
    border-color 0.2s ease,
    box-shadow 0.2s ease;
}

.history-row:hover {
  border-color: rgba(var(--v-theme-primary), 0.9);
  box-shadow: 0 4px 14px rgba(0, 0, 0, 0.07);
}

/* Vuetify's own hover overlay on a near-white surface is a grey wash that
   fights the border above. */
.history-row :deep(.v-list-item__overlay) {
  display: none;
}

/* ---- who sat here before ---- */

/* An annotation on the row rather than a line in it: the rail says this hangs
   off the company and role above, and keeps it out of the way of the duration
   bar underneath. */
.history-row__rail {
  align-items: center;
  border-left: 2px solid rgb(var(--v-theme-primary));
  color: rgba(var(--v-theme-on-surface), 0.72);
  display: flex;
  flex-wrap: wrap;
  font-size: 0.75rem;
  gap: 4px;
  line-height: 1.45;
  margin-top: 7px;
  padding-left: 9px;
}

.history-row__rail-icon {
  color: rgba(var(--v-theme-on-surface), 0.45);
}

.history-row__rail-label {
  color: rgba(var(--v-theme-on-surface), 0.6);
}

.history-row__rail-name {
  color: rgba(var(--v-theme-on-surface), 0.87);
  font-weight: 600;
}

.history-row__rail-gap {
  background: rgba(var(--v-theme-on-surface), 0.06);
  border-radius: 6px;
  color: rgba(var(--v-theme-on-surface), 0.7);
  font-size: 0.6875rem;
  line-height: 1.6;
  padding: 0 6px;
}

/* ---- what PKW says beyond the list ---- */

/* The statements as one item of the meta line, and inside it a run of text
   rather than a row of boxes: a backer's name of eighty letters wraps word by
   word beside its label, where a flex row put the label on a line of its
   own. */
.statements {
  /* As `text-caption` beside it: a wrapped name read as two. */
  line-height: 1.25rem;
}

.statements > *,
.statement > * {
  vertical-align: middle;
}

.statement + .statement {
  margin-left: 8px;
}

.statement > .chip {
  line-height: 1.5;
  margin-right: 4px;
}

.statement__label {
  color: rgba(var(--v-theme-on-surface), 0.6);
  font-size: 0.75rem;
}

.statement > .statement__label {
  margin-right: 4px;
}

/* PKW has written a backer as one 44-letter word
   („PlatformaObywatelskaRzeczypospolitejPolskiej”), which a phone row has to
   break somewhere. */
.statement__name {
  color: rgba(var(--v-theme-on-surface), 0.87);
  font-size: 0.75rem;
  font-weight: 600;
  overflow-wrap: anywhere;
}

/* ---- on a phone ---- */

/* Five relations used to fill a whole screen, because a 375px row leaves the
   text about 210px and spends every one of them wrapping. Both rules here buy
   that width back rather than shrinking the type. */
@media (max-width: 599.98px) {
  /* 56px of the row goes on an icon that says „this leads to a company" - which
     the company name below it says already. Kept above sm, where it is the one
     thing telling an employment row from a candidacy at a glance and the width
     is free. Hiding the slot collapses its grid column, spacer and all. */
  .history-row :deep(.v-list-item__prepend) {
    display: none;
  }

  /* Two lines and an ellipsis: a registry name runs to sixty characters, and
     wrapping one costs more of the screen than the rest of the row together.
     The `title` attribute on the element keeps the whole name reachable. */
  .history-row :deep(.v-list-item-title) {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-height: 1.3;
  }
}
</style>
