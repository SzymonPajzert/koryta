<template>
  <div style="width: 100%">
    <!-- A person nobody has published, to a reader who is not signed in: their
         name and latest post, and the way to sign in for the rest - rather
         than a wall that did not even say whose page it was. -->
    <CardPersonTeaser
      v-if="status != 'success' && teaserWanted && teaser"
      :teaser="teaser"
      :node-id="node"
    />
    <v-card
      v-else-if="status != 'success'"
      class="mb-4"
      :title="!user ? 'Dostęp zastrzeżony' : status"
    >
      <v-card-text v-if="!user" class="pt-0">
        <p class="mb-4">
          Ta strona nie została znaleziona lub oczekuje na zatwierdzenie.
          Niezaakceptowane strony są widoczne tylko dla zalogowanych
          użytkowników.
        </p>
        <v-btn color="primary" @click="handleLoginRedirect()">
          Zaloguj się
        </v-btn>
      </v-card-text>
      <v-card-text v-else class="pt-0">
        <v-alert type="warning" variant="tonal" class="mb-4">
          <p class="mb-2">Strona nie mogła zostać załadowana.</p>
          <p class="text-caption">
            Prawdopodobnie strona nie istnieje, została usunięta lub nie masz do
            niej dostępu. Upewnij się, że adres URL jest prawidłowy.
          </p>
        </v-alert>
        <v-btn
          color="primary"
          variant="flat"
          :prepend-icon="mdiRefresh"
          @click="refreshNode()"
        >
          Odśwież stronę
        </v-btn>
        <v-btn variant="outlined" to="/" :prepend-icon="mdiHome" class="ml-2">
          Strona główna
        </v-btn>
      </v-card-text>
    </v-card>
    <template v-else-if="node == 'teryt1261'">
      <v-row>
        <v-col cols="12" sm="9">
          <v-card>
            <v-card-title class="d-flex justify-center mt-3 text-wrap">
              <h2 class="text-h4 font-weight-bold mr-2">
                Statystyki koryciarstwa Krakowa
              </h2>
            </v-card-title>
            <v-card-text class="justify-center text-center">
              Podsumowanie, ile osób aktualnie u władzy jest lub kiedykolwiek
              było zatrudnionych w spółkach publicznych lub instytucjach.
            </v-card-text>
          </v-card>
        </v-col>
        <v-col
          cols="12"
          sm="3"
          height="100%"
          class="d-flex align-center justify-center"
        >
          <v-hover v-slot="{ isHovering, props: hoverProps }">
            <v-btn
              v-bind="hoverProps"
              border="md opacity-100 primary"
              class="text-none pl-6"
              color="primary"
              height="60"
              rounded="pill"
              spaced="end"
              text="Zobacz wszystkie osoby"
              variant="outlined"
              width="250"
              to="/eksploruj/tabela?teryt=1261"
            >
              <template #append>
                <v-avatar variant="text">
                  <v-progress-circular
                    bg-color="transparent"
                    color="primary"
                    :model-value="isHovering ? 100 : 0"
                    width="2"
                  >
                    <v-icon :icon="mdiArrowRight" />
                  </v-progress-circular>
                </v-avatar>
              </template>
            </v-btn>
          </v-hover>
        </v-col>
      </v-row>

      <RegionPeopleStatistics teryt="1261" class="mt-2" />
      <RegionPeopleStatistics teryt="12" />
    </template>
    <v-card v-else width="100%" style="overflow: visible">
      <div class="pa-4">
        <!-- Off the stored page, not a proposal to remove it laid over it. Only
             an admin is answered a removed page at all. -->
        <v-alert
          v-if="response?.node.deleted"
          type="warning"
          variant="tonal"
          class="mb-4"
        >
          Strona usunięta - widzą ją tylko administratorzy.
        </v-alert>
        <v-alert v-if="revision" type="info" variant="tonal" class="mb-4">
          Wyświetlasz podgląd zaproponowanej zmiany na tej stronie.
          <br />
          <nuxt-link :to="`/admin/rewizje/${node}?revisionId=${revisionId}`"
            >Zobacz historię zmian</nuxt-link
          >.
        </v-alert>

        <div v-if="entity?.type === 'region'" class="mb-4 d-flex">
          <v-btn
            variant="tonal"
            :prepend-icon="mdiFormatListBulleted"
            :to="`/eksploruj/tabela?teryt=${regionTeryt}`"
          >
            Eksploruj region
          </v-btn>
        </div>
        <EntityDetailsCard
          v-if="entity"
          :key="sourcePath"
          :entity="entity"
          :type="type"
          :extra-locations="searchLocations"
          :backed="backed"
          :can-apply="canApplyEdits"
          @published="refreshNode()"
          @voted="emit('voted')"
          @applied="onEditApplied()"
        />
        <!-- Above the history the reader came for, the one ask on the page,
             to a reader who is not signed in: under it, few readers ever
             reached it (decided 2026-11-17). Straight under the header, not
             inside the relations below, so it takes only the header's own
             space above it (decided 2026-11-18). A signed-in contributor knows
             the way to /oswiadczenia and has the app bar's „Działaj z nami”.
             Drawn for a reader not known to be signed in, so it is in the
             server's html and in the first paint, and goes when Firebase
             restores an account. -->
        <PersonReadingAsk v-if="entity?.type === 'person' && !user" />

        <div class="mt-4">
          <!-- A place is served by `place/DetailView.vue` and never reaches
               here. The branch that used to draw one lived on for three months
               after `generateNodeUrl` stopped routing anything to it, and its
               relations rendered twice - once as rows, once again through the
               `v-else` below, which binds to the person branch rather than to
               the chain of them. -->
          <template v-if="entity?.type === 'region'">
            <CardConnectionList
              :edges="owners"
              title="Część regionu"
              :can-remove="canRemoveRelations"
              :subject-published="subjectPublished"
              @remove="openRemove"
              @published="refreshEdges()"
            />
            <CardConnectionList
              :edges="subregions"
              title="Regiony"
              :can-remove="canRemoveRelations"
              :subject-published="subjectPublished"
              @remove="openRemove"
              @published="refreshEdges()"
            />
            <CardConnectionList
              :edges="subsidiaries"
              title="Spółki zależne"
              :can-remove="canRemoveRelations"
              :subject-published="subjectPublished"
              @remove="openRemove"
              @published="refreshEdges()"
            />
          </template>
          <template v-if="entity?.type === 'person'">
            <CardEmploymentHistory
              :edges="edges"
              :can-add="canAddRelations"
              :can-cite="canAddRelations"
              :can-correct="canEditRelations"
              :can-remove="canRemoveRelations"
              :subject-published="subjectPublished"
              @add="openAdd(undefined, 'Dodaj powiązanie')"
              @sources="openSources"
              @edit="openEdit"
              @remove="openRemove"
              @published="refreshEdges()"
            />
            <!-- Who held these seats before and after, where there is a post
                 it can be known of. -->
            <SuccessionPersonChanges
              v-if="hasDatedPosts"
              :person-id="node"
              :person-name="entity.name"
              :person-parties="entity as Person"
              :relation-count="listedRelationCount"
              class="mt-4"
            />
          </template>
          <v-row v-else>
            <v-col
              v-for="edge in edges.filter((edge) => {
                const t = entity?.type || type;
                if (t === 'place' || t === 'region') {
                  return ['employed', 'connection'].includes(edge.type);
                }
                return ['employed', 'connection', 'owns', 'election'].includes(
                  edge.type,
                );
              })"
              :key="edge.richNode?.name"
              cols="12"
              md="6"
            >
              <CardShortNode
                :edge="edge"
                :can-remove="canRemoveRelations"
                :subject-published="subjectPublished"
                @remove="openRemove"
                @published="refreshEdges()"
              />
            </v-col>
          </v-row>
        </div>

        <!-- `comment` only. `mentions` used to be filtered for here too and
             could never match: `edges` comes from /api/graph/local/[id], which
             builds its node map from people, places and regions, then drops
             every edge whose far end is not in it - and the far end of a
             mention is an article. The articles that name this entity have
             their own section below, off an endpoint that can see them. -->
        <div class="mt-4">
          <v-row>
            <v-col
              v-for="edge in edges.filter((edge) => edge.type === 'comment')"
              :key="edge.richNode?.name"
              cols="12"
              md="6"
            >
              <CardShortNode
                :edge="edge"
                :can-remove="canRemoveRelations"
                :subject-published="subjectPublished"
                @remove="openRemove"
                @published="refreshEdges()"
              />
            </v-col>
          </v-row>
        </div>

        <!-- Where a claim on this page came from, and what else has been
             written about them. Only for the kinds `mentions` is declared
             between; a region is never one end of one. -->
        <MentionArticleList
          v-if="entity?.type === 'person' || entity?.type === 'place'"
          :node-id="node"
          :with-declarations="entity?.type === 'person'"
        />

        <!-- Notes on a person are unreviewed claims about a named individual,
             so a reader has to be logged in to see them. Everything else -
             companies, regions, topics - stays open.
             `columns`: two notes to a row on a desktop, where one full-width
             column left half the screen empty beside each of them. A person's
             page only - that is where it was asked for; a region's is drawn by
             this component too and was not part of the request, and the
             table's side panel mounts the same editor and was asked to stay a
             single stack. -->
        <NoteEditor
          v-if="user || entity?.type !== 'person'"
          :node-id="node"
          :node-type="type"
          :columns="type === 'person'"
          class="mt-4"
          @saved="emit('noted')"
        />

        <!-- Last on the page, under the relations it draws. The rows above are
             the record - who, where, when, cited; the graph is the same facts
             arranged so a shape can be seen in them, and it is only worth
             looking at once the reader knows what they are looking for. -->
        <!-- Two hops for a person, not one. One hop is their own relations,
             which the rows above already give in full, with dates and sources -
             the canvas was redrawing the list as a star and adding nothing. The
             second ring is the part a list cannot show: who else sits on those
             boards, and where those people sit besides.

             A region stays at one. It owns every institution inside it, so its
             first ring is already a hundred companies and its second would be
             every person on all of their boards - the explosion
             `expandableFrontier` refuses to walk into, entered from the other
             end. Either way the reader can change it in the bar above the
             canvas. -->
        <GraphSection
          class="mt-4"
          :focus-node-id="node"
          :max-depth="entity?.type === 'person' ? 2 : 1"
        />

        <!-- Under the graph. The facts themselves are for logged in readers
             only - they are a model's reading of a newspaper, matched by name
             and judged by nobody yet, and this is the indexed public url for a
             named individual - so the section locks itself and shows a logged
             out reader only how many there are. That gate lives inside the
             component, because the count is public and the facts are not. -->
        <!-- A fact turned into a relation is a new draft in „Historia
             powiązań” above, so that list is read again, as it is after
             „Dodaj”. -->
        <ExtractionPersonFacts
          v-if="entity?.type === 'person'"
          :node-id="node"
          @promoted="refreshEdges()"
        />
        <!-- The way to /rodo for the person the page describes, last on the
             page (decision on 2026-12-09). -->
        <PersonDataRequestLink
          v-if="entity?.type === 'person'"
          :node-id="node"
          class="mt-8"
        />

        <FormAddRelationDialog
          v-if="entity"
          v-model="addRelationOpen"
          :node-id="node"
          :node-type="entity.type"
          :node-name="entity.name"
          :node-published="subjectPublished"
          :types="addRelationTypes"
          :title="addRelationTitle"
          @added="refreshEdges()"
        />

        <FormEdgeSourcesDialog
          v-if="sourcesEdge?.id"
          v-model="sourcesOpen"
          :edge-id="sourcesEdge.id"
          :edge-label="sourcesLabel"
          @changed="refreshEdges()"
        />

        <DialogEditRelationHost
          v-model="editOpen"
          v-model:outcome="editedOutcome"
          :edge="editEdge"
          :label="editLabel"
          :can-apply="canApplyEdits"
          @saved="onEdgeEdited"
        />

        <DialogRemoveEdgeHost
          v-model="removeOpen"
          v-model:shown="removedShown"
          :edge="removeEdge"
          :label="removeLabel"
          @removed="onEdgeRemoved()"
        />

        <div v-if="referencedIn.length" class="mt-4">
          <h3 class="text-h6 mb-2">Artykuł stanowi źródło dla:</h3>
          <v-row>
            <v-col v-for="edge in referencedIn" :key="edge.id" cols="12" md="6">
              <CardShortNode :edge="edge" />
            </v-col>
          </v-row>
        </div>

        <!-- template v-if="user && entity">
          <template v-if="userWantsEdit">
            <div class="mt-4">
              <v-btn
                v-if="entity?.type !== 'region'"
                variant="tonal"
                :prepend-icon="mdiPencilOutline"
                @click="handleEdit"
              >
                <template #prepend>
                  <v-icon color="warning" />
                </template>
                Zaproponuj zmianę
              </v-btn>
              <DialogProposeRemoval
                v-if="entity && entity.type !== 'region'"
                :id="node"
                :type="type"
                :name="entity.name"
              >
                <template #activator="{ props }">
                  <v-btn
                    v-bind="user ? props : {}"
                    variant="tonal"
                    class="ml-2"
                    @click="!user && handleLoginRedirect()"
                  >
                    <template #prepend>
                      <v-icon color="error" :icon="mdiDeleteOutline" />
                    </template>
                    Zaproponuj usunięcie
                  </v-btn>
                </template>
              </DialogProposeRemoval>
            </div>

            <div class="mt-4">
              <h4 class="text-subtitle-2 mb-2">Szybkie dodawanie</h4>
              <div class="d-flex flex-column gap-2">
                <v-btn
                  v-for="btn in quickAddButtons"
                  :key="btn.text"
                  variant="tonal"
                  size="small"
                  :prepend-icon="btn.icon"
                  class="mr-2 mb-2"
                  :data-testid="'edge-picker-' + btn.edgeType"
                  @click="quickAddEdge(btn)"
                >
                  {{ btn.text }}
                </v-btn>
              </div>
            </div>
          </template>
          <div v-else class="d-flex mt-4">
            <v-spacer />
            <v-btn color="primary" @click="userWantsEdit = true">
              Edytuj stronę
            </v-btn>
            <v-spacer />
          </div>
        </template-->
      </div>

      <!--div v-if="editedEdge" class="pa-4">
        <FormEditEdge
          :key="node"
          :node-id="node"
          :node-type="type"
          :node-name="entity?.name || ''"
          :edge-type-ext="editedEdge.edgeTypeExt"
          :initial-direction="editedEdge.direction"
          :edited-edge="undefined"
          @update="onEdgeUpdate"
        />
      </div -->

      <v-divider />

      <template v-if="!!user">
        <div class="pa-4">
          <CommentsSection :node-id="node" />
        </div>
      </template>
    </v-card>
  </div>
</template>

<script setup lang="ts">
import {
  mdiArrowRight,
  mdiFormatListBulleted,
  mdiHome,
  mdiRefresh,
} from "@mdi/js";
import {
  employmentSpell,
  onePerNode,
  useEdges,
  type EdgeNode,
} from "~/composables/edges";
import { edgeSentence } from "~/utils/edgeSentence";
import { useEdgeRemoval } from "~/composables/edgeRemoval";
import { useEdgeEditing } from "~/composables/edgeEditing";
import {
  entityDescription,
  entityOgType,
  SOCIAL_CARD,
} from "~/composables/entitySeo";
import { useAuthState, authRequest } from "@/composables/auth";
import { usePageNode } from "~/composables/pageNode";
import { nodeUrlLocation } from "~/composables/slugRedirect";
import { generateNodeUrl } from "~~/shared/slugs";
import type {
  Person,
  Company,
  Article,
  Region,
  NodeType,
  Revision,
} from "~~/shared/model";
import { withoutRedundantRoleless } from "~~/shared/rolelessSpells";
import { personPageCardProps } from "~/composables/personCard";
import { employmentTowns } from "~/utils/companyLocation";
import { backedParties } from "~/utils/partyStatements";
import CommentsSection from "@/components/comment/CommentsSection.vue";
import FormAddRelationDialog from "~/components/form/AddRelationDialog.vue";
import type { edgeTypeExt } from "~/composables/useEdgeTypes";
import type { PersonTeaser } from "~~/shared/personTeaser";
import { usePersonDeclarations } from "~/composables/personDeclarations";

definePageMeta({
  affineLink: "0Jk7aUVzpBbKpnGw-NNqZ",
});

const props = defineProps<{
  node: string;
  type: NodeType;
  /** The route has just looked the page up, and found it or not; see
   * `usePageNode`. */
  asked?: boolean;
}>();

/** For the review queue on /eksploruj/nowe, which draws this page under its
 * one-row table and ticks its „Notatka” and „Głos” steps off on these. */
const emit = defineEmits<{
  /** A note was saved on the page. */
  noted: [];
  /** The reader voted from the page's own header. */
  voted: [];
}>();

const node = props.node;
const type = props.type;

const route = useRoute();

const { user } = useAuthState();
const router = useRouter();

const handleLoginRedirect = () => {
  router.push({
    path: "/login",
    query: { redirect: route.fullPath },
  });
};

const sourcePath = computed(() => `/api/nodes/${node}`);
const {
  data: response,
  status,
  refresh: refreshNode,
} = await usePageNode<Person | Company | Article | Region>(node, {
  asked: props.asked,
});

// The server renders the page as nobody, who is refused a draft and not told who
// marked a page as two people, or why.
watch(
  user,
  (newUser) => {
    if (
      newUser &&
      (status.value === "error" || response.value?.node.needs_split)
    ) {
      refreshNode();
    }
  },
  { immediate: true },
);

// A merged page answers with the page it went into, and the server sends the
// reader on to that one's address. Where that is a draft, only a signed in
// reader's own copy says so, and it loads in the browser: on from here, then.
// Not from /eksploruj/nowe, which draws this page under its queue.
watch(
  () => response.value?.node,
  (loaded) => {
    if (import.meta.server || !route.params.slug) return;
    if (!loaded?.id || loaded.id === node) return;
    const url = generateNodeUrl(loaded);
    if (url) void navigateTo(nodeUrlLocation(url, route), { replace: true });
  },
  { immediate: true },
);

/** What a logged out reader is shown of a person whose page is not theirs to
 * read - published by nobody yet. The server renders every page anonymously,
 * so the teaser is in the html it sends; a signed in reader's own copy of the
 * page then loads over it, and the teaser is dropped. A 404 here - a page that
 * does not exist, or one that was removed - leaves the wall as it was. */
const teaserWanted = computed(
  () => type === "person" && status.value === "error" && !user.value,
);
const { data: teaser } = await useAsyncData<PersonTeaser | null>(
  `person-teaser-${node}`,
  () =>
    teaserWanted.value
      ? $fetch<PersonTeaser>(`/api/nodes/${node}/teaser`).catch(() => null)
      : Promise.resolve(null),
  { watch: [teaserWanted] },
);
// Never indexed: the status line already says 404 (`[seoType]/[slug].vue`),
// and this says it again for anything that reads only the page - a name nobody
// has checked is not something to put in a search engine. Decided once, at
// setup: it only matters to the server's render, which is what a crawler gets.
if (teaser.value && status.value !== "success") {
  useRobotsRule("noindex, nofollow");
}

const revisionId = computed(() => route.query.revisionId as string | undefined);

// A proposed change laid over the page, for a signed in reader who followed a
// link to it. In the browser only and with the token: a revision is a draft,
// party and all, that /api/revisions/[id] gives nobody else, and the server's
// render is always anonymous - it merged any revision anybody named into the
// page it served them.
const { data: revisionResponse } = await useAsyncData<Revision | null>(
  `revision-${route.query.revisionId || "none"}`,
  async () => {
    if (!revisionId.value || !user.value) return null;
    return authRequest<Revision>(`/api/revisions/${revisionId.value}`, {
      method: "GET",
    });
  },
  { watch: [revisionId, user], server: false },
);

/** The proposed change, once it is known to be about this page. The id is the
 * url's, and on /eksploruj/nowe the url outlives the person: the queue moves on
 * without leaving the page, so a change proposed for one person would otherwise
 * be laid over whoever came next. */
const revision = computed(() => {
  const loaded = revisionResponse.value;
  if (!revisionId.value || !loaded?.data) return undefined;
  // Both spellings are in the data; see `revisionTargetRef`.
  const target = loaded.node_id ?? loaded.nodeId;
  return target && target !== node ? undefined : loaded;
});

/** An admin's edit went live. Off a proposal's preview first, which would lay
 * that proposal back over it, then the page read again. */
function onEditApplied() {
  if (revisionId.value) {
    void router.replace({ query: { ...route.query, revisionId: undefined } });
  }
  refreshNode();
}

const entity = computed(() => {
  if (revision.value) {
    return {
      ...response.value?.node,
      ...revision.value.data,
    } as unknown as Person | Company | Article | Region;
  }
  return response.value?.node;
});

/** Whether the page itself is live, which is what decides whether one of its
 * relations may be. A draft's relations cannot be published at all - and do not
 * need to be from here, since the „Opublikuj" dialog on the draft badge
 * publishes them along with the page. */
const subjectPublished = computed(() => entity.value?.published === true);

const regionTeryt = computed(() => {
  if (entity.value && entity.value.type === "region") {
    return entity.value.teryt;
  }
  return undefined;
});

// Nothing below is drawn on a page the reader may not open, so nothing of it is
// asked for there: crawlers open 10,000 such pages a day. A signed in reader
// may open a draft, and their own copy of it is still on its way here.
const opens = computed(() => !!response.value?.node || !!user.value);

// Asked for here, beside the edges, and awaited after them, so the line under
// the facts and the documents beside the articles are in the page's first
// render - after a client-side navigation too - rather than pushed in under
// the header a moment later. The line and the section read the same answer
// (usePersonDeclarations).
const declarationsLoad =
  type === "person" && response.value?.node
    ? usePersonDeclarations(node)
    : undefined;

// Calculate edges and relationships
const {
  sources,
  targets,
  referencedIn,
  refresh: refreshEdges,
} = await useEdges(() => (opens.value ? node : undefined));
await declarationsLoad;
const edges = computed(() => [...sources.value, ...targets.value]);

/** How many rows the relation history lists, for the coverage line of
 * „Zmiany na stanowisku" - which says "2 z 8" and should not count a row the
 * card above it leaves out. The card drops the role-less copy of a post this
 * person also holds under its name; see `withoutRedundantRoleless`. */
const listedRelationCount = computed(
  () => withoutRedundantRoleless(edges.value, employmentSpell).length,
);

/** Whether anybody could be named before or after one of this person's posts:
 * a handover is read off a start or an end date (shared/succession.ts). */
const hasDatedPosts = computed(() =>
  targets.value.some(
    (edge) => edge.type === "employed" && (edge.start_date || edge.end_date),
  ),
);

/** The towns this person stood for election in, off the edges the page already
 * holds.
 *
 * The node itself carries no `elections`: those are reconstructed from a
 * subgraph, which only the table fetches. Without them the explore button in
 * the header would search the bare name and nothing else - and the town
 * somebody asked to represent is what separates a councillor from every
 * namesake in the country. Empty for anything that is not a person, which has
 * no election edges.
 */
const electionLocations = computed(() =>
  edges.value
    .filter((edge) => edge.type === "election" && edge.richNode?.name)
    .map((edge) => edge.richNode.name),
);

/** Where to search the person in: the election towns, then the towns their
 * employers sit in - the order `usePersonSearch` documents. Without the second
 * half the menu searched Rafał Dyjur in „Powiat lwówecki", where he stood, and
 * not in Jelenia Góra, where the hospital he works for is and which his own
 * page printed beside its name. The table's drawer gets them from
 * `useCompanyLocations`, which fetches every region there is - well over a
 * megabyte that each reader of this page would pay for a menu only an admin
 * sees - while the employers' names already carry them. */
const searchLocations = computed(() => [
  ...electionLocations.value,
  ...employmentTowns(edges.value),
]);

/** The person's parties that only a backing PKW recorded ties them to: the
 * header draws those apart from the rest. Their own candidacies run from them
 * to a region: `targets`. */
const backed = computed(() =>
  backedParties(targets.value, { live: subjectPublished.value }),
);

const owners = computed(() => {
  return sources.value.filter((e) => e.type === "owns");
});
const subregions = computed(() => {
  return targets.value.filter(
    (e) => e.type === "owns" && e.richNode.type === "region",
  );
});
/** The companies the region holds shares in or set up, once each. Not the
 * ones merely registered there: the town is not their owner. See
 * `onePerNode`. */
const subsidiaries = computed(() =>
  onePerNode(
    targets.value.filter(
      (e) => e.type === "owns" && e.richNode.type == "place",
    ),
  ),
);

/** An entity page is the thing a reader actually shares, so it carries its own
 * card: the entity's own description rather than the site tagline, and an image,
 * without which every platform renders the link as bare text.
 *
 * Everything is guarded on a successful load. A page that is missing, or a draft
 * an anonymous visitor may not see, renders "Dostęp zastrzeżony" - describing
 * that as though it were the entity would put the wrong name on the card.
 */
const seoEntity = computed(() =>
  status.value === "success" ? entity.value : undefined,
);
// A teaser names the person in the tab as the page does, and says what the
// page is: the reader is looking at a draft, not at what the site publishes.
// An article stored without a name is titled as its own page titles it.
const seoTitle = computed(() => {
  if (seoEntity.value) {
    return (
      seoEntity.value.name ||
      (seoEntity.value.type === "article" ? "Artykuł" : "")
    );
  }
  return teaser.value
    ? `${teaser.value.name} - profil niezweryfikowany`
    : "Strona nieznaleziona";
});
const seoDescription = computed(() =>
  seoEntity.value
    ? entityDescription(seoEntity.value, edges.value.length, edges.value)
    : null,
);

/** Whether this page may carry a card of its own rather than the site banner.
 *
 * Stricter than `seoEntity`, which only asks whether the load succeeded. An
 * `/_og/` URL is permanently replayable and cached by the CDN for three days,
 * so it must never be minted from anything a reader is not already entitled to
 * see:
 *
 * - `published` because `authFetch` appends `latest=true` for a signed-in
 *   reader and /api/nodes/[id] skips its public check when it is set, so a
 *   status-only guard would mint cards for drafts.
 * - `revisionId` because `entity` above overlays unapproved revision data on
 *   the stored node, and that overlay would be baked into a public image.
 * - `deleted`, `merged_into` and `needs_split` because each means the page is
 *   not the thing it appears to be. `needs_split` most of all: the page is two
 *   people, and „4 obecne posady” would merge two lives into one claim.
 *
 * Only people get a card in this component; it also renders regions, articles
 * and topics, and those keep the static banner for now.
 */
const ogCardEligible = computed(() => {
  // Left as the union `entity` actually is: casting it to `Person` first would
  // make the `type` test below a tautology the compiler folds away, and that
  // test is the one thing keeping a region or a topic off a person's card.
  const e = entity.value;
  return (
    type === "person" &&
    status.value === "success" &&
    !revisionId.value &&
    !!e &&
    e.type === "person" &&
    e.published === true &&
    e.deleted !== true &&
    !e.merged_into &&
    !e.needs_split &&
    !!e.name.trim()
  );
});

// One-shot and non-reactive: the options are read once, here, after every await
// in this setup. Safe because `pages/[seoType]/[slug].vue` keys this component
// by id, so moving between two people re-runs setup rather than mutating this.
if (ogCardEligible.value) {
  defineOgImageComponent(
    "PersonCard",
    personPageCardProps({
      person: entity.value as Person,
      edges: edges.value,
    }),
    {
      width: 1200,
      height: 630,
      alt: `${(entity.value as Person).name} - koryta.pl`,
    },
  );
}

/** The static banner, for every page that did not just define its own card.
 * `undefined` leaves the tag to nuxt-og-image, which registers it at a higher
 * priority than `useSeoMeta` and would win regardless; saying so here keeps the
 * emitted head readable. */
const ogFallbackCard = computed(() =>
  ogCardEligible.value ? undefined : SOCIAL_CARD,
);

useSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: () => (seoEntity.value ? entityOgType(seoEntity.value) : "website"),
  ogImage: ogFallbackCard,
  twitterCard: "summary_large_image",
  twitterImage: ogFallbackCard,
});

/** The relations a reader may add by hand: who somebody knows, and where they
 * work. Ownership and candidacies come from the registers rather than from a
 * form, and an article's mentions are added while reading the article. */
/** Adding is for signed in readers; a logged out one is sent to /login by the
 * button rather than shown a form they cannot submit. */
const canAddRelations = computed(() => !!user.value);

const addRelationOpen = ref(false);
const addRelationTypes = ref<edgeTypeExt[] | undefined>(undefined);
const addRelationTitle = ref("Dodaj powiązanie");

/** Opens the composer scoped to whichever section asked for it, so the verb
 * chips inside are usually down to one or two. */
function openAdd(types: edgeTypeExt[] | undefined, title: string) {
  if (!user.value) {
    handleLoginRedirect();
    return;
  }
  addRelationTypes.value = types;
  addRelationTitle.value = title;
  addRelationOpen.value = true;
}

/** The relation whose sources are on screen. One dialog for the whole page
 * rather than one per row: a person with fifty relations would otherwise mount
 * fifty of them, each with its own picker. */
const sourcesOpen = ref(false);
const sourcesEdge = ref<EdgeNode | undefined>(undefined);

const sourcesLabel = computed(() =>
  edgeSentence(entity.value?.name, sourcesEdge.value),
);

function openSources(edge: EdgeNode) {
  sourcesEdge.value = edge;
  sourcesOpen.value = true;
}

/** Refetching rather than splicing the row out in the browser: the same
 * relation can be drawn by the rows, the grid below them and the graph, and all
 * three read the one local-graph response. */
const {
  canRemove: canRemoveRelations,
  removeOpen,
  removeEdge,
  removedShown,
  removeLabel,
  openRemove,
  onEdgeRemoved,
} = useEdgeRemoval({
  subjectName: () => entity.value?.name,
  refresh: refreshEdges,
});

/** Correcting what a relation says, from the row that says it. Open to anyone
 * signed in rather than to admins alone - `/api/edges/update` files a
 * contributor's version as a proposal - which is why it does not share
 * `canRemoveRelations` above. */
const {
  canEdit: canEditRelations,
  canApply: canApplyEdits,
  editOpen,
  editEdge,
  editedOutcome,
  editLabel,
  openEdit,
  onEdgeEdited,
} = useEdgeEditing({
  subjectName: () => entity.value?.name,
  refresh: refreshEdges,
});
</script>
