<template>
  <v-card v-if="type == 'person'" width="100%" variant="flat">
    <!-- `align-center`: without it the row is `align-items: stretch`, so the
         h1 stretched to the height of the control block on the right and kept
         its text at the top of that box, while PartyChip centres itself - two
         alignments in one row, and the chip reading as if it had slipped.

         `ga-2` rather than a margin on each child: two parties painted the
         same red - Nowa Lewica and SLD are the same party renamed - ran into
         one block with nothing between them. The gap is the same 8px `mr-2`
         was, which is why it comes off the h1 and off ChipDraftStatus here
         rather than being added on top of them.

         `flex-wrap` + `text-wrap`: on one line a long name kept its full width
         (the title's `white-space: nowrap` made that its minimum) and the
         chips - `overflow: hidden`, so free to shrink - took all the squeeze.
         On a 393px phone „Wioletta Paprocka-Ślusarska” left her „PO” 13px of
         its 40. Now whatever does not fit goes to the next line whole, and a
         name too long for the line breaks between its words. -->
    <v-card-title class="px-0 d-flex flex-wrap align-center ga-2 text-wrap">
      <h1 class="text-h5 font-weight-bold">
        {{ entity?.name }}
      </h1>
      <!-- Before the parties, because it is about the page rather than about
           the person on it: whoever is reading this is the only kind of reader
           who can be here at all while it shows. -->
      <ChipDraftStatus
        :published="entity?.published"
        :node-id="entity?.id"
        :node-name="entity?.name"
        @published="emit('published')"
      />
      <!-- The main party first, in whichever chip its tie takes, and no
           bigger than the rest (decision on 2026-11-28), then the rest of the
           person's own. -->
      <PartyChip
        v-if="mainChip"
        :party="mainChip.party"
        :tie="mainChip.tie"
        :note="
          mainChip.tie === 'backing' ? backingNote(mainChip.party) : undefined
        "
        data-testid="main-party"
      />
      <PartyChip v-for="party in listedParties" :key="party" :party="party" />
      <!-- A party only a backing ties the person to comes after the rest, in
           the backing's chip, as the candidacy row draws it (decision on
           2026-11-11: it counts, and looks a bit different). No label, as the
           parties have none; the chip says what it is when pointed at,
           focused or tapped (decisions on 2026-11-17 and 2026-12-10). -->
      <PartyChip
        v-for="party in backedParties"
        :key="party"
        :party="party"
        tie="backing"
        :note="backingNote(party)"
        tabindex="0"
      />
      <!-- Last, the parties the person is tied to through somebody else, in
           the backing's chip; the hover says which (decision on 2026-11-28). -->
      <PartyChip
        v-for="party in connectedParties"
        :key="`connected-${party}`"
        :party="party"
        tie="connected"
        data-testid="connected-party"
      />
      <v-spacer />
      <!-- One row of controls, in the order they escalate: the two an admin
           gets, then the change anybody may propose, then how interesting the
           reader found the person. The admin pair sits first so that a reader
           without the claim is left with exactly the row that was there
           before - the vote pill stays on the right edge either way.
           `ms-auto` keeps it there when the row wraps and this block starts a
           line of its own, past the spacer. Controls, not content, so kept out
           of search snippets. -->
      <div class="d-none d-md-flex align-center ga-2 ms-auto" data-nosnippet>
        <template v-if="isAdmin && entity?.id">
          <!-- The table's "Eksploruj" icon, for the reader who arrived on the
               page directly: the same rejestr.io, Wikipedia and Google queries
               it offers, so checking somebody found through search costs what
               checking somebody found through /eksploruj does.
               A menu rather than the table's straight-to-eight-tabs button.
               On a row it is a scanning action - the reader has not looked at
               this person yet and wants everything at once - while on the
               person's own page they have just read the page and usually know
               which one lookup is missing. -->
          <ButtonPersonSearchMenu
            :person="richPerson"
            :extra-locations="extraLocations"
            data-testid="admin-explore-link"
          />
          <!-- Admins reach a person from a list - /eksploruj/tabela, a search
               result - and the revision list, which is where a page gets
               published, was reachable only by typing the node id into a
               url. -->
          <ButtonIconAction
            :icon="mdiHistory"
            label="Rewizje"
            :to="`/admin/rewizje/${entity.id}`"
            data-testid="admin-revisions-link"
          />
          <!-- The two verdicts about who this page is: a second copy of
               somebody, or two people who were never told apart. They sit with
               the other admin controls because that is where an admin already
               looks when a page reads wrong. -->
          <AdminNodeIdentityActions
            :node-id="entity.id"
            :node-name="entity.name"
            node-type="person"
          />
        </template>
        <!-- The datascience group's, not only the admins': send what the
             pipelines know about this person to this page now, rather than
             whenever a night reaches them. Gates itself on the claim. -->
        <JobsRequestButton
          v-if="entity?.id"
          :node-id="entity.id"
          :name="entity.name"
          target="person"
          variant="icon"
        />
        <DialogProposeEditNode
          v-if="entity && type === 'person'"
          :entity="entity"
        />
        <ButtonVoteNumber
          v-if="entity"
          :id="entity.id ?? ''"
          :key="entity.id ?? ''"
          category="interesting"
          show-label
          @voted="emit('voted')"
        />
      </div>
    </v-card-title>
    <template #append> </template>
    <v-card-text class="px-0 pt-2">
      <!-- Above everything the page says about the person, because while the
           mark stands, everything it says is about two of them. Admin-only:
           the component gates itself. -->
      <AdminNeedsSplitBanner
        v-if="entity?.id"
        :node-id="entity.id"
        :needs-split="personEntity?.needs_split"
      />
      <!-- mb-0 over the row's own -12px: the facts keep their columns' 12px
           under them, and no more (decided 2026-11-18). -->
      <CardPersonInfo :person="personEntity" class="mb-0" />
      <!-- Under the facts, as it vouches for one of them: the birth date. -->
      <PersonDeclarationNote v-if="entity?.id" :node-id="entity.id" />
      <!-- Before the page is up, the same place tells a signed-in reader
           where its declarations stand, with the crops, or with none, where
           to look for them: researching a draft by hand, a reading on its
           way decides whether to publish it now. -->
      <PersonDraftDeclarations
        v-if="user && entity?.id && entity.published !== true"
        :node-id="entity.id"
        :birth-date="personEntity?.birthDate ?? null"
      />
      {{ entity?.content }}
    </v-card-text>
  </v-card>

  <v-card v-if="type == 'place'" width="100%" variant="flat">
    <v-card-title class="headline px-0">
      <v-icon start :icon="mdiOfficeBuildingOutline" />
      <h1 class="text-h5 font-weight-bold d-inline">
        {{ entity?.name }}
      </h1>
    </v-card-title>
    <v-card-text class="px-0">
      <div v-if="identifiers.length > 0" class="text-caption mb-2">
        {{ identifiers.join(" · ") }}
      </div>
      {{ entity?.content }}
    </v-card-text>
  </v-card>

  <v-card
    v-if="type == 'article'"
    width="100%"
    variant="flat"
    data-testid="entity-article-card"
  >
    <v-card-title class="headline px-0 d-flex align-start ga-2 text-wrap">
      <h1 class="text-h5 font-weight-bold flex-grow-1 text-break">
        <v-icon start :icon="mdiFileDocumentOutline" />
        <template v-if="entity?.name">{{ entity.name }}</template>
        <span v-else class="text-medium-emphasis">Artykuł bez tytułu</span>
      </h1>
      <!-- The article page's pencil, on the same terms (signed in readers
           only). An article reaches this card only when it is opened by id: a
           draft, which is how /admin/rewizje links to one, or one stored
           without a name, which has no readable url to be sent on to. Those
           are the pages whose name most needs correcting, and the article's
           own page is not an option for them yet: drawn there, the list of
           390 people stored without a name froze a desktop browser for
           minutes. -->
      <DialogProposeEditNode
        v-if="user && entity"
        :entity="entity"
        data-testid="article-propose-change"
      />
    </v-card-title>
    <v-card-text class="px-0">
      <div v-if="article?.sourceURL" class="text-caption mb-2">
        URL:
        <a :href="article?.sourceURL" target="_blank">{{
          article?.sourceURL
        }}</a>
      </div>
      {{ entity?.content }}
    </v-card-text>
  </v-card>

  <v-card v-if="type == 'region'" width="100%" variant="flat">
    <v-card-title class="headline px-0">
      <v-icon start :icon="mdiMapMarkerRadiusOutline" />
      <h1 class="text-h5 font-weight-bold d-inline">
        {{ region?.name }}
      </h1>
    </v-card-title>
    <v-card-text class="px-0">
      {{ region?.content }}
    </v-card-text>
  </v-card>
</template>

<script setup lang="ts">
import {
  mdiFileDocumentOutline,
  mdiHistory,
  mdiMapMarkerRadiusOutline,
  mdiOfficeBuildingOutline,
} from "@mdi/js";
import type {
  Person,
  Company,
  Article,
  Region,
  PersonRich,
} from "~~/shared/model";
import { companyIdentifiers } from "~~/shared/identifiers";
import { mainPartyOf, partyTies } from "~~/shared/mainParty";

const props = withDefaults(
  defineProps<{
    entity: Company | Person | Article | Region;
    type: string;
    /** Places to search the person in besides the ones the node carries.
     * A node fetched by id has no `elections` or `workLocations` - only the
     * table builds those, from what it fetches - so the page derives both
     * from its edges and hands them down. */
    extraLocations?: string[];
    /** The person's parties their candidacies name only through a backing
     * PKW recorded, each with the years it did. Derived from the edges by the
     * page, as `extraLocations` is. */
    backed?: Record<string, string[]>;
  }>(),
  { extraLocations: undefined, backed: undefined },
);

const ties = computed(() => partyTies(personEntity.value));
const mainParty = computed(() => mainPartyOf(personEntity.value));
/** The main party and the chip its tie takes. */
const mainChip = computed(() => {
  const party = mainParty.value;
  if (!party) return undefined;
  if (ties.value.connected.includes(party))
    return { party, tie: "connected" as const };
  return {
    party,
    tie: props.backed?.[party] ? ("backing" as const) : undefined,
  };
});
const notMain = (party: string) => party !== mainParty.value;
const listedParties = computed(() =>
  ties.value.direct.filter((party) => !props.backed?.[party] && notMain(party)),
);
const backedParties = computed(() =>
  ties.value.direct.filter((party) => props.backed?.[party] && notMain(party)),
);
const connectedParties = computed(() => ties.value.connected.filter(notMain));

function backingNote(party: string): string | undefined {
  const years = props.backed?.[party];
  return years?.length
    ? `Poparcie kandydatury w wyborach ${years.join(", ")} (PKW)`
    : undefined;
}

/** The page went live from the badge above. The card holds no data of its own
 * - the entity is handed to it - so the only thing it can do is say so.
 * `voted` passes the vote pill's on, for the queue that ticks a step off on it. */
const emit = defineEmits<{ published: []; voted: [] }>();

const { user, isAdmin } = useAuthState();

const company = computed(() =>
  props.type === "place" ? (props.entity as Company) : undefined,
);

const identifiers = computed(() =>
  companyIdentifiers(company.value ?? {}).map(
    ({ register, value }) => `${register}: ${value}`,
  ),
);
const article = computed(() =>
  props.type === "article" ? (props.entity as Article) : undefined,
);
const region = computed(() =>
  props.type === "region" ? (props.entity as Region) : undefined,
);

const personEntity = computed(() =>
  props.type === "person" ? (props.entity as Person) : undefined,
);

/** The node as the search menu wants it. A page loads a plain `Person`, whose
 * extra rich fields are simply absent - `usePersonSearch` reads them
 * optionally, and `extraLocations` covers the one that matters here. */
const richPerson = computed(() => personEntity.value as PersonRich | undefined);
</script>
