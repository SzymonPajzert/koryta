<template>
  <div style="width: 100%">
    <v-card
      v-if="status !== 'success' || company?.type !== 'place'"
      class="mb-4"
      :title="user ? 'Nie udało się wczytać strony' : 'Dostęp zastrzeżony'"
    >
      <v-card-text v-if="!user" class="pt-0">
        <p class="mb-4">
          Ta strona nie została znaleziona lub oczekuje na zatwierdzenie.
          Niezaakceptowane strony są widoczne tylko dla zalogowanych
          użytkowników.
        </p>
        <v-btn color="primary" variant="flat" @click="handleLoginRedirect()">
          Zaloguj się
        </v-btn>
      </v-card-text>
      <v-card-text v-else class="pt-0">
        <v-alert type="warning" variant="tonal" class="mb-4">
          <p class="mb-2">Strona nie mogła zostać załadowana.</p>
          <p class="text-caption">
            Prawdopodobnie instytucja nie istnieje, została usunięta lub nie
            masz do niej dostępu.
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
        <v-btn
          variant="outlined"
          to="/"
          :prepend-icon="mdiHome"
          class="ml-2"
          text="Strona główna"
        />
      </v-card-text>
    </v-card>

    <v-card v-else width="100%" style="overflow: visible">
      <div class="pa-4">
        <!-- As on a person's page (`EntityDetailView`). -->
        <v-alert
          v-if="response?.node.deleted"
          type="warning"
          variant="tonal"
          class="mb-4"
        >
          Strona usunięta - widzą ją tylko administratorzy.
        </v-alert>
        <v-alert v-if="revisionId" type="info" variant="tonal" class="mb-4">
          Wyświetlasz podgląd zaproponowanej zmiany na tej stronie.
          <br />
          <nuxt-link :to="`/admin/rewizje/${nodeId}?revisionId=${revisionId}`">
            Zobacz historię zmian </nuxt-link
          >.
        </v-alert>

        <CardCompanySummary
          :key="nodeId"
          :company="company"
          :location="location"
          :can-apply="canApplyEdits"
          @submitted="proposals?.refresh()"
          @published="refreshNode()"
          @applied="onEditApplied()"
        />

        <!-- Renders nothing until the reader has proposed something for this
             company, so a page nobody has touched looks exactly as it did. -->
        <RevisionNodeProposals ref="proposals" :node-id="nodeId" />

        <!-- Controls, not content: a snippet read "Graf połączeńEksploruj
             powiązania". -->
        <div class="d-flex flex-wrap ga-2 mt-4" data-nosnippet>
          <v-btn
            variant="outlined"
            :prepend-icon="mdiGraphOutline"
            :to="`/graf?miejsce=${nodeId}`"
            text="Graf połączeń"
          />
          <v-btn
            variant="outlined"
            :prepend-icon="mdiFormatListBulleted"
            :to="`/eksploruj/tabela?place=${nodeId}`"
            text="Eksploruj powiązania"
          />
        </div>

        <SuccessionCompanyChanges
          :key="nodeId"
          :company-id="nodeId"
          :company-name="company.name"
          class="mt-6"
        />

        <div class="mt-6">
          <CardConnectionList
            :edges="majorOwners"
            title="Właściciele"
            :can-add="canAddRelations"
            :can-remove="canRemoveRelations"
            :subject-published="subjectPublished"
            :founder-label="() => founderNoun(company)"
            add-testid="owners"
            @add="openAdd(['owns_parent'], 'Dodaj właściciela')"
            @remove="openRemove"
            @published="refreshEdges()"
          />
          <CardConnectionList
            :edges="smallOwners"
            title="Udział"
            :can-remove="canRemoveRelations"
            :subject-published="subjectPublished"
            @remove="openRemove"
            @published="refreshEdges()"
          />
          <CardConnectionList
            :edges="subsidiaries"
            title="Spółki zależne"
            says-stake
            :can-add="canAddRelations"
            :can-remove="canRemoveRelations"
            :subject-published="subjectPublished"
            :founder-label="(edge) => foundedParticiple(edgeCompany(edge))"
            add-testid="subsidiaries"
            @add="openAdd(['owns_child'], 'Dodaj spółkę zależną')"
            @remove="openRemove"
            @published="refreshEdges()"
          />
          <CardEmploymentHistory
            :edges="historyEdges"
            :company="company"
            :can-add="canAddRelations"
            :can-cite="canAddRelations"
            :can-correct="canEditRelations"
            :can-remove="canRemoveRelations"
            :subject-published="subjectPublished"
            @add="openAdd(['employed'], 'Dodaj osobę pracującą tutaj')"
            @sources="openSources"
            @edit="openEdit"
            @remove="openRemove"
            @published="refreshEdges()"
          />
        </div>

        <!-- One hop by default, unlike a person's page: a company's own
             relations are already a board's worth of names, and the second ring
             is every other seat each of them holds. It is a click away in the
             bar above the canvas for a reader who wants it. -->
        <GraphSection class="mt-6" :focus-node-id="nodeId" :max-depth="1" />

        <!-- The press on this company: the same section a person's page
             carries, off the same endpoint. `mentions` is declared for both. -->
        <MentionArticleList :node-id="nodeId" class="mt-6" />

        <NoteEditor :node-id="nodeId" node-type="place" class="mt-6" />

        <FormAddRelationDialog
          v-model="addRelationOpen"
          :node-id="nodeId"
          node-type="place"
          :node-name="company.name"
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
      </div>
    </v-card>
  </div>
</template>

<script setup lang="ts">
/** A company's own page.
 *
 * It has one because `EntityDetailView` had grown to serve person, place and
 * region from one template with a hardcoded region special case, a mis-bound
 * `v-else` that rendered a place's relations twice, and a place branch nothing
 * could reach - `generateNodeUrl` sent every company to the table filtered to
 * it. `article/DetailView.vue` is the precedent for splitting one out.
 *
 * What the page is for, in order: what this institution is, who sits in it now,
 * and who they took over from. The last of those is the reason the page came
 * back; the rest of it - owners, subsidiaries, the full relation history, the
 * graph and notes - is what the unreachable branch already had.
 */
import {
  mdiFormatListBulleted,
  mdiGraphOutline,
  mdiHome,
  mdiRefresh,
} from "@mdi/js";
import {
  edgeCompany,
  onePerNode,
  useEdges,
  type EdgeNode,
} from "~/composables/edges";
import { edgeSentence } from "~/utils/edgeSentence";
import { founderNoun, foundedParticiple } from "~/utils/founders";
import { useEdgeRemoval } from "~/composables/edgeRemoval";
import { useEdgeEditing } from "~/composables/edgeEditing";
import {
  entityDescription,
  entityOgType,
  SOCIAL_CARD,
} from "~/composables/entitySeo";
import { useAuthState, authFetch, authRequest } from "@/composables/auth";
import type { Company, Revision } from "~~/shared/model";
import { isFormerOwner, isSmallStake } from "~~/shared/ownership";
import { companyCardProps } from "~/composables/ogCard";
import FormAddRelationDialog from "~/components/form/AddRelationDialog.vue";
import type { edgeTypeExt } from "~/composables/useEdgeTypes";

const props = defineProps<{ nodeId: string }>();
const nodeId = props.nodeId;

const route = useRoute();
const router = useRouter();
const { user } = useAuthState();

function handleLoginRedirect() {
  router.push({ path: "/login", query: { redirect: route.fullPath } });
}

const {
  data: response,
  status,
  refresh: refreshNode,
} = await authFetch<{ node: Company }>(`/api/nodes/${nodeId}`);

// A reader who signs in on a draft page should see it without reloading.
watch(
  user,
  (signedIn) => {
    if (signedIn && status.value === "error") refreshNode();
  },
  { immediate: true },
);

/** The card listing what this reader has proposed here. Refreshed by hand
 * after a submission rather than by a watcher: the proposal is made inside the
 * summary card, and the card has no other reason to know about it. */
const proposals = ref<{ refresh: () => void } | null>(null);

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

/** The company as the reader is looking at it, which is the stored node unless
 * they followed a link to a proposed change. */
const company = computed<Company | undefined>(() => {
  const node = response.value?.node;
  if (revisionId.value && revisionResponse.value?.data) {
    return { ...node, ...revisionResponse.value.data } as unknown as Company;
  }
  return node;
});

/** An admin's edit went live. Off a proposal's preview first, which would lay
 * that proposal back over it, then the page read again. */
function onEditApplied() {
  if (revisionId.value) {
    void router.replace({ query: { ...route.query, revisionId: undefined } });
  }
  refreshNode();
}

/** Whether the page itself is live, which is what decides whether one of its
 * relations may be - see the same computed on `EntityDetailView`. */
const subjectPublished = computed(() => company.value?.published === true);

const { sources, targets, refresh: refreshEdges } = await useEdges(nodeId);
const edges = computed(() => [...sources.value, ...targets.value]);
/** Shareholders and founders. Not the seat: it says where the company is
 * registered, and the header prints it as „Lokalizacja". */
const ownerEdges = computed(() =>
  sources.value.filter((e) => e.type === "owns"),
);
/** One row per owner, however many copies of the relation there are. */
const owners = computed(() => onePerNode(ownerEdges.value));
/** The two headings they stand under: „Udział” from 10% down (decision on
 * 2026-12-23), „Właściciele” over it and where nobody states the stake. */
const majorOwners = computed(() =>
  owners.value.filter((e) => !isSmallStake(e)),
);
const smallOwners = computed(() => owners.value.filter(isSmallStake));
/** What the company holds, and the foundations and associations it set up,
 * which hold no shares to be held: those come in as an `owns` edge marked
 * `founder`, and the list says „założona” beside them (Szymon picked them
 * among the subsidiaries over a list of their own, 2026-11-11). */
const subsidiaries = computed(() =>
  targets.value.filter((e) => e.type === "owns" && e.richNode.type === "place"),
);

/** What "Historia powiązań" carries: the relations the two lists above have not
 * already drawn. Every ownership edge used to appear on this page twice - once
 * under „Właściciele" or „Spółki zależne", and again as a history row - so a
 * company with a parent and ten subsidiaries printed all eleven, then printed
 * the same eleven underneath.
 *
 * Excluding exactly what was rendered, rather than filtering the history by
 * type: `subsidiaries` only takes an outgoing `owns` whose far end is a place,
 * so dropping `owns` wholesale would take an outgoing `owns` to something that
 * is not a place off the page altogether. Identity works as the key because
 * both lists and `edges` read the same cached `sources`/`targets` computeds
 * from `useEdges`, so they hold the same objects. Every owner edge counts as
 * drawn, the copies `owners` folded into one row included.
 *
 * The seat is left out by its type: it is „Lokalizacja" in the header, and a
 * row for it here would print the town on every company page. */
const listedAbove = computed(
  () => new Set([...ownerEdges.value, ...subsidiaries.value]),
);
const historyEdges = computed(() =>
  edges.value.filter((e) => e.type !== "seat" && !listedAbove.value.has(e)),
);

/** Where the institution sits: the region at the other end of its `seat`.
 *
 * `useCompanyLocations` answers the same question for the table, and does it by
 * fetching every region there is - worth it for a page listing hundreds of
 * companies, and absurd for one. The local graph is already loaded and the seat
 * is one of its edges.
 *
 * The seat and nothing else. This used to take the first region among the
 * owners, which was the seat for as long as the seat was the only region edge a
 * company had. Since the register's shareholder lists were ingested it is as
 * often a shareholder: PKP SKM, registered in Gdynia, read „Lokalizacja: Gmina
 * Gdańsk", and 1,437 companies in the 2026-09-27 export have a region owner
 * that is not their seat. The table, which reads `seatNodeIds`, already said
 * Gdynia. Twelve companies have a gmina owner and no seat edge at all; they
 * print no location, as they do in the table, rather than their owner's.
 */
const location = computed(
  () => sources.value.find((e) => e.type === "seat")?.richNode.name,
);

const seoCompany = computed(() =>
  status.value === "success" ? company.value : undefined,
);
const seoTitle = computed(
  () => seoCompany.value?.name ?? "Strona nieznaleziona",
);
const seoDescription = computed(() =>
  seoCompany.value
    ? entityDescription(seoCompany.value, edges.value.length, edges.value)
    : null,
);

/** Whether this institution may carry a card of its own rather than the site
 * banner. The same gate `EntityDetailView.vue` applies to a person, and for the
 * same reason: an `/_og/` URL is permanently replayable and CDN-cached, so it
 * must never be minted from a draft, from an unapproved revision overlay, or
 * from a page that has been deleted or merged away. */
const ogCardEligible = computed(() => {
  const c = company.value;
  return (
    status.value === "success" &&
    !revisionId.value &&
    !!c &&
    // Widened on purpose. `company` is declared as a Company, but the value came
    // off an API response and nothing between Firestore and here proves it is
    // one - which is why the template guards `company?.type !== "place"` too.
    // Compared as a `Company` the test is folded away and the guard is gone.
    (c.type as string) === "place" &&
    c.published === true &&
    c.deleted !== true &&
    !c.merged_into &&
    !c.needs_split &&
    !!c.name.trim()
  );
});

// One-shot and non-reactive, read once after every await in this setup. The
// page keys this component by id, so navigating between institutions re-runs it.
if (ogCardEligible.value) {
  defineOgImageComponent(
    "NodeCard",
    companyCardProps({
      company: company.value as Company,
      sources: sources.value,
      owners: owners.value,
      subsidiaryCount: subsidiaries.value.filter(
        (e) => !isFormerOwner(e) && !isSmallStake(e),
      ).length,
      location: location.value,
    }),
    {
      width: 1200,
      height: 630,
      alt: `${(company.value as Company).name} - koryta.pl`,
    },
  );
}

const ogFallbackCard = computed(() =>
  ogCardEligible.value ? undefined : SOCIAL_CARD,
);

useSeoMeta({
  title: seoTitle,
  description: seoDescription,
  ogTitle: seoTitle,
  ogDescription: seoDescription,
  ogType: () => (seoCompany.value ? entityOgType(seoCompany.value) : "website"),
  ogImage: ogFallbackCard,
  twitterCard: "summary_large_image",
  twitterImage: ogFallbackCard,
});

const canAddRelations = computed(() => !!user.value);

const addRelationOpen = ref(false);
const addRelationTypes = ref<edgeTypeExt[] | undefined>(undefined);
const addRelationTitle = ref("Dodaj powiązanie");

function openAdd(types: edgeTypeExt[] | undefined, title: string) {
  if (!user.value) {
    handleLoginRedirect();
    return;
  }
  addRelationTypes.value = types;
  addRelationTitle.value = title;
  addRelationOpen.value = true;
}

const sourcesOpen = ref(false);
const sourcesEdge = ref<EdgeNode | undefined>(undefined);

const sourcesLabel = computed(() =>
  edgeSentence(company.value?.name, sourcesEdge.value),
);

function openSources(edge: EdgeNode) {
  sourcesEdge.value = edge;
  sourcesOpen.value = true;
}

/** Refetching rather than splicing the row out in the browser: the board
 * summary at the top of the page, the rows and the graph all read the one
 * local-graph response. */
const {
  canRemove: canRemoveRelations,
  removeOpen,
  removeEdge,
  removedShown,
  removeLabel,
  openRemove,
  onEdgeRemoved,
} = useEdgeRemoval({
  subjectName: () => company.value?.name,
  refresh: refreshEdges,
});

/** Correcting one, on the same terms as on a person's page - a job title read
 * off the register is as wrong here as it is there, and this is the page whose
 * reader knows the board. */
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
  subjectName: () => company.value?.name,
  refresh: refreshEdges,
});
</script>
