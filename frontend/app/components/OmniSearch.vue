<template>
  <div style="display: contents">
    <v-autocomplete
      id="omni-search"
      ref="autocomplete"
      v-model="nodeGroupPicked"
      v-model:focused="autocompleteFocus"
      v-model:search="search"
      label="Szukaj osób, spółek, regionów..."
      :items="items"
      item-title="title"
      item-value="id"
      return-object
      autocomplete="off"
      class="ma-2 omni-search"
      bg-color="white"
      :rounded="true"
      :width
      density="comfortable"
      :hide-details="true"
      :menu-icon="mdiMagnify"
      :custom-filter="matchesTypedWords"
      clearable
      :loading="loading"
      single-line
      variant="solo-filled"
      :menu-props="menuProps"
      @update:menu="onMenu"
      @click:clear="nodeGroupPicked = null"
    >
      <!-- The name is written as a child element rather than handed over as
           the `title` prop, because Vuetify clips `.v-list-item-title` to one
           line with an ellipsis and half the index is register names 90
           characters long - every hospital's row read „SAMODZIELNY PUBLICZNY
           ZAKŁAD OPIEKI ZDROWOTNEJ WOJEWÓDZKI SZPITAL…”, which tells two of
           them apart in no way at all. `itemProps` still carries `title`, so it
           is dropped here: left in, VListItem renders its own title element too
           and the name appears twice. The subtitle follows for the same reason
           - as a prop it would render above the name, not under it. -->
      <template #item="{ props: itemProps, item }">
        <v-list-item
          v-bind="itemProps"
          :title="undefined"
          :prepend-icon="item.raw.icon"
        >
          <v-list-item-title class="text-wrap">
            {{ item.raw.title }}
          </v-list-item-title>
          <v-list-item-subtitle v-if="item.raw?.subtitle" class="text-wrap">
            {{ item.raw.subtitle }}
          </v-list-item-subtitle>
          <!-- Who a person is - the town, the party, the post - so that two of
               one name can be told apart (shared/searchLine.ts). In the meta
               ink at full strength: Vuetify's subtitle opacity puts it at
               4.29:1, and it is the line a reader picks the right person by. -->
          <v-list-item-subtitle
            v-if="item.raw?.line"
            opacity="1"
            class="omni-hit-line text-ink-neutral"
            data-testid="omni-search-person-line"
          >
            {{ item.raw.line }}
          </v-list-item-subtitle>
          <!-- Under a company found by another of its names: what the reader
               typed, under what the register calls it. -->
          <v-list-item-subtitle
            v-if="item.raw?.alias"
            opacity="1"
            class="omni-hit-line text-ink-neutral"
            data-testid="omni-search-alias"
          >
            {{ item.raw.alias }}
          </v-list-item-subtitle>
        </v-list-item>
      </template>
      <template #no-data>
        <v-list-item v-if="!search">
          <v-list-item-title> Ładuję dane... </v-list-item-title>
        </v-list-item>
      </template>
      <!-- Rendered after the results and, when nothing matched, as the empty
         state. Adding a person is the main way new entries get created. -->
      <template #append-item>
        <div
          v-if="missLead"
          class="omni-miss-lead text-body-2 font-weight-bold"
          data-testid="omni-search-miss-lead"
        >
          {{ missLead }}
        </div>
        <template v-for="(part, index) in appendedParts" :key="part">
          <v-divider v-if="index > 0 || hasRowsAbove" class="my-1" />
          <template v-if="part === 'near'">
            <!-- Plain rows under no heading of their own (decision on
                 2026-11-28). Out of `items` on purpose: they are on the menu
                 because what was typed does not match them, so the menu's
                 filter would throw them out, and here they can stand after the
                 add rows. -->
            <v-list-item
              v-for="hit in nearItems"
              :key="hit.id"
              data-testid="omni-search-near"
              :prepend-icon="hit.icon"
              @click="nodeGroupPicked = hit"
            >
              <v-list-item-title class="text-wrap">
                {{ hit.title }}
              </v-list-item-title>
            </v-list-item>
          </template>
          <template v-else-if="part === 'add'">
            <v-list-item
              v-for="option in createOptions"
              :key="option.type"
              :data-testid="`omni-search-add-${option.type}`"
              :prepend-icon="option.icon"
              @click="openCreate(option.type)"
            >
              <v-list-item-title>
                {{ option.label }} "{{ createName }}"
              </v-list-item-title>
            </v-list-item>
          </template>
          <template v-else>
            <!-- Over the list it describes (decision on 2026-11-28, board
                 round search-miss-menu-r1). -->
            <OmniSearchMissNote
              v-if="noteSpot === 'list'"
              class="omni-miss-over-list text-caption text-medium-emphasis"
            />
            <!-- The same entry the empty box offers, because typing takes it
                 away: of 129 logged out searches that found nothing up to
                 2026-11-06, 9 ended on it or on a party, and only after
                 clearing the box to get back to them. -->
            <v-list-item
              data-testid="omni-search-all-people"
              :prepend-icon="allPeople.icon"
              @click="nodeGroupPicked = allPeople"
            >
              <v-list-item-title>{{ allPeople.title }}</v-list-item-title>
            </v-list-item>
          </template>
        </template>
        <!-- Short of room under the field, after the rows (`noteSpot`). -->
        <OmniSearchMissNote
          v-if="noteSpot === 'end'"
          class="omni-miss-foot mt-1 text-caption text-medium-emphasis"
        />
      </template>
    </v-autocomplete>

    <DialogProposeEditNode
      ref="createDialog"
      :key="createType"
      :create-type="createType"
      :initial-name="pendingCreateName"
      hide-activator
      @created="resetBox"
    />
  </div>
</template>

<script setup lang="ts">
import {
  mdiAccountOutline,
  mdiAccountPlusOutline,
  mdiDomain,
  mdiDomainPlus,
  mdiFilePlusOutline,
  mdiFlag,
  mdiFormatListBulletedType,
  mdiMagnify,
  mdiMapMarkerRadiusOutline,
} from "@mdi/js";
import { OTHER_PARTY, parties } from "~~/shared/misc";
import {
  categoryMatchesQuery,
  companyCategories,
} from "~~/shared/companyCategories";
import { categoryIcon } from "~/utils/categoryIcons";
import {
  krsNumberQuery,
  nameMatchesTokens,
  searchTokens,
} from "~~/shared/search";
import { generateEntityUrl } from "~~/shared/slugs";
import { omniSearchTarget } from "~/composables/omniSearch";
import { trackGoal } from "~/composables/analytics";
import {
  resultBucket,
  searchPickKind,
  unverifiedShare,
  type SearchPickKind,
} from "~~/shared/analytics";
import {
  SearchSession,
  settledSearchProps,
  type SettledSearch,
} from "~~/shared/searchSession";
import { noteSearchPick } from "~/composables/teaserJourney";
import { hitLineText, type HitLine } from "~~/shared/searchLine";
import type { NodeType } from "~~/shared/model";
import type { ProposableNodeType } from "~~/shared/api";
import { promiseTimeout, refDebounced } from "@vueuse/core";
import type { ComponentPublicInstance } from "vue";
import { useCurrentUser } from "vuefire";
import { authHeaders } from "~/composables/auth";
import {
  SEARCH_MENU_MAX_HEIGHT,
  SEARCH_MENU_MAX_WIDTH,
  searchMenuRoom,
  searchMenuSize,
  type SearchMenuSize,
} from "~/utils/searchMenu";

const router = useRouter();
const { push, currentRoute } = router;
const user = useCurrentUser();

const props = defineProps<{
  width?: string;
}>();
const { width = "300px" } = props;

/** How large the results menu may get.
 *
 * The menu is at least as wide as the field, and with the rows wrapping rather
 * than clipped it would otherwise stretch to whatever the viewport allows - a
 * full-width sheet hanging off a 300px field. Within that, it opens at the
 * size `searchMenuSize` gives it for where the field stands, measured as it
 * opens and again as a phone's keyboard changes what can be seen, so that the
 * results never move it.
 *
 * A search that found nothing may take all the room under the field: it holds
 * more than six rows, and its last ones are what it is for. */
const menuSize = reactive<SearchMenuSize>({
  maxHeight: SEARCH_MENU_MAX_HEIGHT,
  width: undefined,
});
const menuRoom = ref(SEARCH_MENU_MAX_HEIGHT);
const menuProps = computed(() => ({
  contentClass: ["omni-search-menu", { "omni-search-menu--miss": miss.value }],
  maxWidth: SEARCH_MENU_MAX_WIDTH,
  ...menuSize,
  ...(miss.value
    ? { maxHeight: Math.max(menuSize.maxHeight, menuRoom.value) }
    : {}),
}));

function measureMenu() {
  // By its id: a template ref is not set until the page has hydrated, and a
  // box clicked before that opens its menu sooner (`takeOverEarlyClick`).
  const field = document.getElementById("omni-search")?.closest(".omni-search");
  if (!field) return;
  const seen = window.visualViewport;
  const fieldBottom = field.getBoundingClientRect().bottom;
  const seenBottom = seen ? seen.offsetTop + seen.height : window.innerHeight;
  menuRoom.value = searchMenuRoom(fieldBottom, seenBottom);
  Object.assign(
    menuSize,
    searchMenuSize(
      fieldBottom,
      seenBottom,
      document.documentElement.clientWidth,
    ),
  );
}

/** For shutting the menu from a row it draws itself (`resetBox`). */
const autocomplete = ref<(ComponentPublicInstance & { menu: boolean }) | null>(
  null,
);

const loading = ref(false);
const search = ref();
const nodeGroupPicked = ref<ListItem | null>(null);
const autocompleteFocus = ref(false);
/** Whether the menu is open, which it stops being as soon as a pick shuts it,
 * while its rows are still on screen on their way out. Listened to rather than
 * bound with `v-model:menu`: a bound `menu` reads the prop, a render behind what
 * VAutocomplete has just written. */
const menuOpen = ref(false);

/** Measured as it opens: Vuetify places the menu a tick later. */
function onMenu(open: boolean) {
  menuOpen.value = open;
  if (open) measureMenu();
}

/** A phone's keyboard coming up, and the page scrolling the field clear of
 * it, which comes after and not always with the keyboard's own events. */
function onViewportChange() {
  if (menuOpen.value) measureMenu();
}

const debouncedSearch = refDebounced(search, 300);
const createDialog = ref<{ open: () => void } | null>(null);

/** Takes over a box the reader clicked before the page hydrated. Vuetify has
 * not heard of that focus and opens no menu for a field it takes for
 * unfocused, and hydration empties what was typed. Not left to `onMounted`,
 * which waits for the rest of the page while the reader types on. */
function takeOverEarlyClick() {
  const field = document.activeElement;
  if (!(field instanceof HTMLInputElement) || field.id !== "omni-search") {
    return;
  }
  const typed = field.value;
  nextTick(async () => {
    field.dispatchEvent(new FocusEvent("focus"));
    if (!typed) return;
    // Vuetify empties a field as it gains the focus.
    await nextTick();
    search.value = typed;
  });
}
if (import.meta.client && useNuxtApp().isHydrating) takeOverEarlyClick();

/** Whether the menu's rows have been laid out since the box last changed what
 * it lists. The list fills in over two frames, and add rows drawn under the
 * first were pushed down, or out of the menu, by the second: most of what a
 * search moved on a phone. */
const rowsLaidOut = ref(true);

/** The query to offer as a new person, empty when there is nothing to add.
 *
 * Only offered once the results for the current query have actually arrived,
 * and been laid out. Otherwise "dodaj nową osobę" would flash up as the only
 * option during the debounce, tempting people to add someone who is already in
 * the database. */
const createName = computed(() => {
  if (loading.value || !rowsLaidOut.value) return "";
  const settled = (debouncedSearch.value || "").trim();
  if (!settled || settled !== (search.value || "").trim()) return "";
  return settled;
});

/** What a search that found nothing can be turned into.
 *
 * A person is first because it is what most searches are for, but a claim
 * usually needs the institution and the source as well, and neither of those
 * could be entered from anywhere in the site before. */
const createOptions = [
  {
    type: "person" as const,
    label: "Dodaj nową osobę",
    icon: mdiAccountPlusOutline,
  },
  {
    type: "place" as const,
    label: "Dodaj instytucję lub spółkę",
    icon: mdiDomainPlus,
  },
  { type: "article" as const, label: "Dodaj źródło", icon: mdiFilePlusOutline },
];

/** The subset of ProposableNodeType the search box actually offers. Narrower
 * than the dialog's own type on purpose: a goal exists for each of these three,
 * and a fourth added to `createOptions` should not compile until it has one. */
type CreatableFromSearch = (typeof createOptions)[number]["type"];

// Captured on click, because opening the dialog blurs the autocomplete, which
// can reset `search` before the dialog reads the name to prefill.
const pendingCreateName = ref("");
const createType = ref<ProposableNodeType>("person");

const openCreate = async (type: CreatableFromSearch) => {
  // Recorded before the dialog opens, because this is the interesting event on
  // its own: it says the search could not answer, and what the reader was
  // willing to add instead. The typed name is not part of it - `kind` is the
  // part that is about the site - and goes once, on search:settled, below.
  trackGoal("search:propose", { kind: type });
  report(searchSession.propose());
  pendingCreateName.value = createName.value;
  createType.value = type;
  // The dialog is keyed by type, so it is a different component instance once
  // the type changes - open it after Vue has swapped it in.
  await nextTick();
  createDialog.value?.open();
};

/** Queries sent to the server so far, each known by its place in this count. */
let queriesSent = 0;

/** The last of those the box is done with: its answer is in, or a reset ended
 * its search. What comes back for it, or for anything sent before it, is out of
 * date. An older answer that comes first is not, which is why this is not simply
 * "the latest query": over a slow connection a reader typing on is shown each
 * answer as it lands, and can stop at the name instead of waiting for the end. */
let queriesDone = 0;

/** Back to a box with nothing in it, ready for the next search.
 *
 * Opening a page does not do this. The box in the app bar outlives the page and
 * is only replaced on the way out of /, whose box is its own, and of a page on
 * the `gray` layout. From anywhere else a pick stayed in the field until the
 * reader clicked somewhere else, which is what VAutocomplete itself clears on. */
const resetBox = () => {
  queriesDone = queriesSent;
  search.value = null;
  nodeGroupPicked.value = null;
  autocompleteFocus.value = false;
  // Shut here, not only by VAutocomplete's `select()`, which never runs for a
  // row the menu draws itself: the near rows and „Lista osób” of a search that
  // found nothing.
  if (autocomplete.value) autocomplete.value.menu = false;
};

/** Which of the items on the menu survive what has been typed.
 *
 * Vuetify filters the list again on the client, and its own filter wants the
 * query to appear in the title as one substring - which threw away every hit
 * `/api/search` had just gone out of its way to find, "Andrzej Namysło" being
 * nowhere inside "Andrzej Józef Namysło". Matching each typed word against a
 * different word of the title is the rule the server now searches by, so the
 * two agree on what a hit is.
 *
 * The substring test stays as the first branch: the parties and „Lista osób”
 * are client-side entries that never go near the server, and they were being
 * narrowed by exactly that rule.
 *
 * A company the server found by the KRS number typed is kept by that number,
 * since its name holds no digits for the words to match, and one it found by
 * another of its names (`alias`) by that name.
 *
 * A category goes by its own rule (`categoryMatchesQuery`), which knows the
 * cases a reader puts it in: „skarbu państwa” is no part of „Skarb Państwa”.
 */
const matchesTypedWords = (
  title: string,
  query: string,
  item?: { raw?: ListItem },
) => {
  const typed = query.trim();
  if (!typed) return true;
  const category = item?.raw?.category;
  if (category !== undefined) return categoryMatchesQuery(category, typed);
  if (title.toLowerCase().includes(typed.toLowerCase())) return true;
  const krs = item?.raw?.krsNumber;
  if (krs !== undefined && krs === krsNumberQuery(typed)) return true;
  const tokens = searchTokens(typed);
  const alias = item?.raw?.alias;
  if (alias !== undefined && nameMatchesTokens(alias, tokens)) return true;
  return nameMatchesTokens(title, tokens);
};

type ListItem = {
  id: string;
  title: string;
  subtitle?: string;
  icon: string;
  /** Which search:pick-* goal this entry converts, set where the entry is
   * built. It replaces a `logEventKey` that carried content_id/content_type for
   * an analytics call that no longer existed - nothing read it, so every hit
   * was describing itself to nobody. */
  analyticsKind: SearchPickKind;
  /** The node a search hit opens, for telling its page that the search box
   * sent the reader there (`noteSearchPick`). */
  nodeId?: string;
  /** Whether the hit is a person nobody has published - a teaser rather than a
   * page, for a logged out reader. Not drawn, only kept with the search that
   * opened it. */
  unverified?: boolean;
  /** The KRS number the hit was found by, where `/api/search` found it by
   * the number typed rather than by its name. */
  krsNumber?: string;
  /** The other name of a company the hit was found by, where `/api/search`
   * found it by one rather than by its name: „PGE GiEK”. */
  alias?: string;
  /** Under a person: who they are, where and as what (`shared/searchLine.ts`). */
  line?: string;
  /** On a category's entry: its value, which the filter matches by. */
  category?: string;
  /** On a party's or category's entry: how many people it finds, which is
   * what orders them on the menu. */
  people?: number;
  path?: string;
  query?: Record<string, string>;
};

/** The searches typed into the box, each reported once it is settled - see
 * `shared/searchSession.ts`, which also says why the query is kept at all. */
const searchSession = new SearchSession();

/** Reports a settled search, if one was, to both places that keep them. The
 * site's own log gets everybody's, and works out itself whether somebody was
 * signed in. Plausible gets a logged out reader's only: they are who the
 * question is about; a signed in reader's searches are their research, and
 * the owner's alone would outnumber everybody else's. */
function report(search: SettledSearch | undefined) {
  if (!search) return;
  record(search);
  if (!user.value) trackGoal("search:settled", settledSearchProps(search));
}

/** Sends a settled search to the site's own log (`shared/searchLog.ts`). Fire
 * and forget: losing a record is better than a search box that waits on its
 * own bookkeeping. `keepalive`, so the record of a reader leaving the page
 * still goes out as the page goes. */
function record(search: SettledSearch) {
  authHeaders(user.value)
    .then((headers) =>
      $fetch("/api/search/log", {
        method: "POST",
        body: search,
        headers,
        keepalive: true,
      }),
    )
    .catch((error) => console.error("Search log failed", error));
}

// A search nobody took anything from is still a search - and the one that
// found nothing is the one most worth knowing about. Settled when the reader
// hides the page, or leaves it some way other than through the box: before the
// navigation, so it is counted on the page it was typed on. Both go out with
// `keepalive`, so the one from a closing tab still arrives.
const leaveBox = () => report(searchSession.abandon());
const onVisibility = () => {
  if (document.visibilityState === "hidden") leaveBox();
};
let stopRouteWatch: (() => void) | undefined;
onMounted(() => {
  document.addEventListener("visibilitychange", onVisibility);
  stopRouteWatch = router.beforeEach(() => {
    leaveBox();
  });
  window.visualViewport?.addEventListener("resize", onViewportChange);
  window.visualViewport?.addEventListener("scroll", onViewportChange);
  window.addEventListener("scroll", onViewportChange, { passive: true });
  // For the keyboard of a click made before the page hydrated.
  onViewportChange();
});
onBeforeUnmount(() => {
  document.removeEventListener("visibilitychange", onVisibility);
  stopRouteWatch?.();
  window.visualViewport?.removeEventListener("resize", onViewportChange);
  window.visualViewport?.removeEventListener("scroll", onViewportChange);
  window.removeEventListener("scroll", onViewportChange);
});

watch(debouncedSearch, async (val) => {
  if (!val) {
    leaveBox();
    setTimeout(() => (nodeGroupPicked.value = null), 300);
  } else {
    if (val !== nodeGroupPicked.value?.title) {
      await performSearch(val);
    }
  }
});

type SearchHit = {
  id: string;
  name: string;
  /** The name with its powiat, on a gmina whose name another has. */
  label?: string;
  type: string;
  /** False for a page nobody has published. */
  published?: boolean;
  query?: Record<string, string>;
  /** Set on a company found by the KRS number typed. */
  krsNumber?: string;
  /** Set on a company found by another of its names. */
  alias?: string;
  /** Set on a person whose line the reader may see. */
  line?: HitLine;
};

/** A company or place `/api/search/near` offers for a search that found
 * nothing: `words` is what is left once the digits and filler words are gone,
 * `spelling` a name one slip away („szpial”). */
type NearHit = SearchHit & { near: "words" | "spelling" };

const searchData = ref<SearchHit[]>([]);

/** Whether the last search broke rather than found nothing, which is not a
 * thing the menu may report as a result. */
const searchFailed = ref(false);

/** The near hits and the search they answer. */
const nearAnswer = ref<{ query: string; hits: NearHit[] }>({
  query: "",
  hits: [],
});

/** The near hits for what is in the box now. Held to the settled query for the
 * reason `createName` is: an answer to the last query must not stand through
 * the next search. */
const nearItems = computed(() =>
  nearAnswer.value.query === createName.value
    ? nearAnswer.value.hits.map(hitItem)
    : [],
);

/** The query the near hits are being asked for, while they are. */
const nearPending = ref<string>();

/** How long the menu waits for the near hits. Later than that they would push
 * down rows already drawn, so they are left out. */
const NEAR_PATIENCE_MS = 700;

/** Asks what a search that found nothing may have meant. A menu without them is
 * still an answer, so a failure here is only logged. Three at most: the rows
 * under them are what the menu is for when none of them is it. */
async function lookNearby(searchTerm: string) {
  // Trimmed, as a trailing space would be an answer cached apart.
  const q = searchTerm.trim();
  nearPending.value = q;
  let hits: NearHit[] = [];
  try {
    // Asked as `performSearch` asks, or a signed in reader would get the
    // answer cached for everybody, without the drafts they may have just added.
    const asking = $fetch<NearHit[]>("/api/search/near", {
      query: {
        q,
        ...(user.value ? { latest: true } : {}),
      },
      headers: await authHeaders(user.value),
    });
    hits =
      (await Promise.race([asking, promiseTimeout(NEAR_PATIENCE_MS)])) ?? [];
  } catch (error) {
    console.error("Near search failed", error);
  }
  // Asked for another query since, whose rows this would take away.
  if (nearPending.value !== q) return;
  nearPending.value = undefined;
  nearAnswer.value = { query: q, hits: hits.slice(0, 3) };
}

/** The line under a person hit, under every one the server sent a line for:
 * decided 2026-11-18 on board round search-same-name-r2, after r1 had picked
 * it for namesakes only. */
function personLine(hit: { line?: HitLine }) {
  return hitLineText(hit.line) || undefined;
}

async function performSearch(searchTerm: string) {
  loading.value = true;
  queriesSent += 1;
  const thisQuery = queriesSent;
  searchFailed.value = false;
  try {
    // Drafts for a signed in reader, beside the token that allows them. The
    // flag went out for everybody, so the search box offered every name in
    // the base - nine in ten of the people among them unpublished - and could
    // never be answered from the cache. Without it a logged out reader's
    // search is, and finds the pages they can open.
    const response = await $fetch("/api/search", {
      query: {
        q: searchTerm,
        ...(user.value ? { latest: true } : {}),
      },
      headers: await authHeaders(user.value),
    });
    const unverified = response.filter(isUnverifiedPerson).length;
    // Counted here rather than on every keystroke: `debouncedSearch` is what
    // reaches the server, so this is one event per query a reader actually
    // waited for. The count is bucketed and the query itself is not sent -
    // `results: none` against the total is the share of searches the index
    // cannot answer, which is the whole question.
    trackGoal("search:performed", {
      results: resultBucket(response.length),
      unverified: unverifiedShare(response.length, unverified),
    });
    // A pick ends the search whether or not the answer is back: a party or
    // „Lista osób” is on the menu before the server has said anything. And a
    // slow answer can land after the one to the query typed since. Either way it
    // is not what the reader is looking at. Taken as the latest query it would
    // be reported as a search they left, and its rows would replace the next
    // search's: with Jan Kowalski on the menu, the answer to an earlier query
    // took him off it and left only „Dodaj nową osobę”, which is what
    // `createName` is there to prevent. What it can still do is say what a pick
    // that got here first was a search for.
    if (thisQuery <= queriesDone) {
      report(searchSession.lateAnswer(searchTerm, response.length, unverified));
      return;
    }
    queriesDone = thisQuery;
    searchData.value = response;
    report(searchSession.results(searchTerm, response.length, unverified));
    // Inside `loading` for a logged out reader, so that the rows under the
    // near hits arrive with them. A signed in reader's go under the add rows,
    // which have no reason to wait.
    if (response.length === 0) {
      const looking = lookNearby(searchTerm);
      if (!user.value) await looking;
    }
  } catch (error) {
    // A search that fails should offer nothing rather than spin forever. One
    // the box has moved past has nothing left to take off the menu.
    console.error("Search failed", error);
    if (thisQuery > queriesDone) {
      searchData.value = [];
      searchFailed.value = true;
    }
  } finally {
    // Only the latest: the box is still waiting for that one, and `createName`
    // reads an idle box as one whose results are in.
    if (thisQuery === queriesSent) loading.value = false;
  }
}

/** A hit that is a person nobody has published. */
function isUnverifiedPerson(hit: { type: string; published?: boolean }) {
  return hit.type === "person" && hit.published === false;
}

/** How many people each party and category finds, as the night's recount
 * stored them. Fetched with the page, so the menu is in its order from the
 * first click rather than reordering under it. */
const { data: entryPeople } = useFetch("/api/stats/searchEntries", {
  key: "search-entry-people",
});

// Not sure what it does
// watch(autocompleteFocus, (focused) => {
//   if (focused) {
//     refresh();
//   }
// });

const allPeople: ListItem = {
  id: "all-persons",
  // Not „wszystkich osób”: on 2026-11-06 a logged out reader got 2,284 of the
  // 19,009, and on a search that found nothing the row stands by a line that
  // says the list is not complete.
  title: "Lista osób",
  icon: mdiFormatListBulletedType,
  path: "/eksploruj/tabela",
  analyticsKind: "list",
};

/** The menu entry for a hit. */
function hitItem(item: SearchHit): ListItem {
  const itemType = (item.type || "place") as NodeType;

  // Choose icon based on type
  let icon = mdiDomain;
  if (itemType === "person") icon = mdiAccountOutline;
  else if (itemType === "region") icon = mdiMapMarkerRadiusOutline;

  // If the /api/search returns query - use it
  const hasQuery =
    item.query && Object.values(item.query).filter(Boolean).length > 0;
  const routing: Record<string, unknown> = hasQuery
    ? { path: "/eksploruj/tabela", query: item.query }
    : { path: generateEntityUrl(itemType, item.id!, item.name) };

  // An unpublished person is drawn like any other hit. Whose page is a
  // teaser is the page's to explain, not the search box's to label.
  return {
    id: `entity-${item.id}`,
    title: item.label ?? item.name,
    icon,
    // The type /api/search returned, not the url it produced: a company
    // with a krs filter and a company page both mean "place".
    analyticsKind: searchPickKind(itemType),
    nodeId: item.id,
    unverified: isUnverifiedPerson(item),
    krsNumber: item.krsNumber,
    alias: item.alias,
    line: personLine(item),
    ...routing,
  };
}

const items = computed<ListItem[]>(() => {
  const result: ListItem[] = [];
  result.push(allPeople);

  const counts = entryPeople.value?.counts;
  const filters: ListItem[] = [];

  parties.forEach((item) => {
    filters.push({
      id: `party-${item}`,
      title: item,
      icon: mdiFlag,
      subtitle: "Partia",
      path: "/eksploruj/tabela",
      query: {
        party: item,
      },
      analyticsKind: "party",
      people: counts?.parties[item],
    });
  });

  // Every category the table filters by, owner and statuses included: what a
  // reader typing „skarbu państwa” wants is the people of those companies.
  // On the menu of an empty box too (decision on 2026-11-28).
  companyCategories.forEach((item) => {
    filters.push({
      id: `category-${item.value}`,
      title: item.title,
      icon: categoryIcon(item.value),
      subtitle: "Kategoria",
      path: "/eksploruj/tabela",
      query: { category: item.value },
      category: item.value,
      analyticsKind: "category",
      people: counts?.categories[item.value],
    });
  });

  // Parties and categories as one list, the one finding the most people
  // first, and „Inne” last as on every list of parties (decisions on
  // 2026-11-28). In the order written above until a recount has counted
  // them, and wherever two find as many.
  const rank = (item: ListItem) =>
    item.id === `party-${OTHER_PARTY}` ? -1 : (item.people ?? 0);
  result.push(...filters.sort((a, b) => rank(b) - rank(a)));

  if (searchData.value) {
    searchData.value.forEach((item) => result.push(hitItem(item)));
  }

  return result;
});

// Typed or answered, the list changes, and the rows under it wait for two
// frames: Vuetify's list measures its rows in the first and fills in after.
let listChanges = 0;
watch([search, items], async () => {
  const change = ++listChanges;
  rowsLaidOut.value = false;
  await nextTick();
  await new Promise((laidOut) =>
    requestAnimationFrame(() => requestAnimationFrame(laidOut)),
  );
  if (change === listChanges) rowsLaidOut.value = true;
});

/** Whether a settled search found nothing the menu would show. Asked of the
 * menu's own filter rather than of `/api/search`, because „PO” answered by the
 * party alone is an answer. */
const miss = computed(
  () =>
    !!createName.value &&
    !searchFailed.value &&
    !items.value.some((item) =>
      matchesTypedWords(item.title, createName.value, { raw: item }),
    ),
);

/** What follows the results, in order. A signed in reader keeps the add rows
 * where they have always been, as the first thing under the hits: adding
 * somebody is their daily action. The near hits and the list come after them,
 * and together, so that neither pushes down the other. A logged out reader gets
 * what they can open first, and an add row asks them to sign in. */
const appendedParts = computed(() => {
  if (!createName.value) return [];
  if (!miss.value) return ["add"];
  const near = nearItems.value.length ? ["near"] : [];
  if (!user.value) return [...near, "list", "add"];
  if (nearPending.value === createName.value) return ["add"];
  return ["add", ...near, "list"];
});

/** Whether the first of them has anything to be ruled off from. */
const hasRowsAbove = computed(() => !miss.value);

/** What a logged out reader is told first, over near hits too: a row without it
 * reads as the answer to what was typed. A signed in reader's first rows are the
 * add rows. Copy decided on 2026-11-28 (board round search-miss-menu-r1), with
 * no lead of its own for a postal code. */
const missLead = computed(() =>
  miss.value && !user.value ? "Nie znaleziono w\u00a0bazie" : "",
);

/** The lead, one row and the line. With less room than that under the field
 * the line would leave the rows none, and a 320px phone with the keyboard up
 * had 25px of list, so it goes after them. */
const MENU_ROOM_TO_PIN_NOTE = 136;

/** Where the line on what the list is goes, for a logged out reader. */
const noteSpot = computed(() => {
  if (!miss.value || user.value) return null;
  return menuRoom.value < MENU_ROOM_TO_PIN_NOTE ? "end" : "list";
});

watch(nodeGroupPicked, (value) => {
  if (!value) {
    return;
  }

  // A leaving menu takes no clicks, but for the 130 ms or so it takes to go its
  // row keeps the keyboard's focus, and a second Enter there runs `select()`
  // again. With the box emptied below that reads as a new pick, so a key pressed
  // twice or held down was two search:pick events for one page opened. It is the
  // same pick: nothing is counted or opened, but `select()` has put the title
  // back in the field.
  if (!menuOpen.value) {
    resetBox();
    return;
  }

  // `analyticsKind` rather than the destination, because several entries lead
  // to the same place: a party and „Lista osób” both open
  // /eksploruj/tabela, and telling those apart is most of the point - one is a
  // reader with something in mind, the other is a reader giving up on typing.
  // Defaulted, because the value arrives from VAutocomplete's model and a test
  // may hand over a partial entry.
  trackGoal("search:pick", { kind: value.analyticsKind ?? "place" });
  report(
    searchSession.pick(
      value.analyticsKind ?? "place",
      value.unverified === true,
      // `debouncedSearch`, because `search` holds the title by now: `select()`
      // wrote it over what was typed.
      loading.value ? debouncedSearch.value : undefined,
    ),
  );
  // Before navigating, so the page it opens can tell it was searched for.
  noteSearchPick(value.nodeId);
  push(omniSearchTarget(currentRoute.value, value));
  // VAutocomplete is a select: it keeps the pick and leaves its title in the
  // field as text, so what is typed next lands inside it. On /eksploruj/tabela,
  // where „Lista osób” opens the page already open, two readers went on to type
  // a name at the caret, inside the title, and found nobody.
  // Emptied here, after `select()` has written the title and before the box
  // renders, so that `search` never reaches the debounce holding it and picking
  // the same entry again is a change this watcher can see.
  resetBox();
});
</script>

<style scoped>
.omni-search.v-autocomplete--active-menu :deep(.v-autocomplete__menu-icon) {
  transform: rotate(0deg) !important;
}

/* The line under a person: one line, cut at its end (decided 2026-11-18 on
   board round search-same-name-r1). Its start, the town and the party, is what
   tells two people apart; the rest of a 180-letter register name is on their
   page. At a line height the accents of „ŚWIĘTOKRZYSKI” fit under, as the box
   clips what overflows it. A company's other name is drawn the same way. */
.omni-hit-line {
  display: block;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  line-height: 1.25rem;
}

.omni-miss-lead {
  padding: 4px 16px;
}

.omni-miss-over-list {
  padding: 4px 16px 8px;
}

.omni-miss-foot {
  border-top: thin solid rgba(var(--v-border-color), var(--v-border-opacity));
  padding: 8px 16px;
}
</style>

<style>
/* The overlay is teleported, which no scoped rule reaches. While a search
   waits for its answer the menu has no rows and would be a white strip under
   the field, whose own loader says it already. */
.omni-search-menu:not(:has(.v-list-item)) {
  visibility: hidden;
}

/* Six rows, SEARCH_MENU_MAX_HEIGHT, so that Vuetify settles on the side of the
   field the rows will need before they arrive. */
.omni-search-menu:not(:has(.v-list-item)) .v-list {
  height: 310px;
}

/* A search that found nothing. Its menu ends wherever the room under the field
   does, often between two rows, and with the keyboard up it looked finished
   with two add rows still below. The shadow stays at the edge, and the cover
   moves with the rows, so it takes the shadow away once the end is reached. */
.omni-search-menu--miss .v-list {
  background:
    linear-gradient(rgb(var(--v-theme-surface)), rgb(var(--v-theme-surface)))
      bottom / 100% 12px no-repeat local,
    linear-gradient(to top, rgba(0, 0, 0, 0.08), transparent) bottom / 100% 12px
      no-repeat scroll,
    rgb(var(--v-theme-surface));
}
</style>
