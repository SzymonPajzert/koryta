import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { computed, ref, toValue, type MaybeRefOrGetter } from "vue";
import { createVuetify } from "vuetify";
import * as components from "vuetify/components";
import * as directives from "vuetify/directives";
import type { Query } from "~~/server/api/nodes/index.get";
import TabelaPage from "../../../app/pages/eksploruj/tabela.vue";
import ExploreTable from "../../../app/components/explore/Table.vue";
import { useListWithStats } from "~/composables/entity/listWithStats";
import { useEntities } from "~/composables/entity";
import { authRequest } from "~/composables/auth";
import type { PersonRich } from "~~/shared/model";

const vuetify = createVuetify({ components, directives });

// Same shape as tests/pages/eksploruj/nowe.test.ts: live boxes the tests
// rewrite between mounts, because `vi.mock` is hoisted above anything this
// file defines.
const { routeQuery, lastQuery, authUser, routerPush, placePages } = vi.hoisted(
  () => ({
    routeQuery: { value: {} as Record<string, string | string[]> },
    lastQuery: { value: null as { value: Query } | null },
    authUser: { value: null as { getIdTokenResult: () => unknown } | null },
    routerPush: vi.fn(),
    /** What `/api/nodes/<id>` holds, for the places a link picks. */
    placePages: { value: {} as Record<string, { name: string }> },
  }),
);

// `mountSuspended` is not an option here: it brings Nuxt's own router, and the
// page reads and writes its whole filter state through `useRoute`/`useRouter`.
vi.mock("vue-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("vue-router")>();
  return {
    ...actual,
    useRoute: () => ({
      query: routeQuery.value,
      name: "eksploruj-tabela",
      path: "/eksploruj/tabela",
      params: {},
    }),
    useRouter: () => ({
      push: routerPush,
      replace: vi.fn(),
      afterEach: vi.fn(),
    }),
  };
});

// Records the query the page built and hands it an empty result set. Spelled
// out under both prefixes, the way nowe.test.ts does: Nuxt aliases the same
// composable twice and `vi.mock` matches on the specifier. Written out twice
// rather than shared through a local helper, because `vi.mock` is hoisted above
// every declaration in this file - a named factory is still in its temporal
// dead zone when the hoisted call runs.
vi.mock("~/composables/entity/listWithStats", () => ({
  useListWithStats: vi.fn((apiQuery: { value: Query }) => {
    lastQuery.value = apiQuery;
    return Promise.resolve({
      tableItems: ref([]),
      totalItems: ref(0),
      pending: ref(false),
      status: ref("success"),
    });
  }),
}));
vi.mock("~~/app/composables/entity/listWithStats", () => ({
  useListWithStats: vi.fn((apiQuery: { value: Query }) => {
    lastQuery.value = apiQuery;
    return Promise.resolve({
      tableItems: ref([]),
      totalItems: ref(0),
      pending: ref(false),
      status: ref("success"),
    });
  }),
}));

vi.mock("~/composables/edges", () => ({
  useEdges: vi.fn(() =>
    Promise.resolve({ sources: ref([]), targets: ref([]), refresh: vi.fn() }),
  ),
}));

// The drawer's person, read again after an admin's edit of them went live.
vi.mock("~/composables/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/auth")>()),
  authRequest: vi.fn(),
}));

// Auto-imported, so the page reaches them through the module Nuxt resolved at
// build time rather than through anything a `vi.stubGlobal` could reach.
vi.mock("~/composables/entity", () => ({
  useEntities: vi.fn(() => ({
    entities: ref({}),
    total: ref(0),
    refresh: vi.fn(),
    status: ref("idle"),
  })),
}));
// Each place a link picks, as its own page would answer for it.
vi.mock("~/composables/placesById", () => ({
  usePlacesById: vi.fn(
    (ids: MaybeRefOrGetter<readonly string[] | null | undefined>) =>
      computed(() =>
        Object.fromEntries(
          (toValue(ids) ?? [])
            .filter((id) => placePages.value[id])
            .map((id) => [id, { id, ...placePages.value[id] }]),
        ),
      ),
  ),
}));
vi.mock("~/composables/companyLocations", () => ({
  useCompanyLocations: vi.fn(() => ({
    regions: ref({}),
    companyRegions: ref({}),
    companyLocations: ref({}),
  })),
}));

vi.mock("firebase/firestore", async (importOriginal) => {
  const actual = await importOriginal<typeof import("firebase/firestore")>();
  return { ...actual, getFirestore: vi.fn(() => ({})) };
});

vi.mock("vuefire", () => ({
  useCurrentUser: vi.fn(() => computed(() => authUser.value)),
  useIsCurrentUserLoaded: vi.fn(() => ref(true)),
  useFirestore: vi.fn(() => ({})),
  useFirebaseApp: vi.fn(() => ({ name: "[DEFAULT]" })),
  useFirebaseAuth: vi.fn(() => ({})),
  useDocument: vi.fn(() => ref(null)),
}));

async function mountPage(query: Record<string, string | string[]> = {}) {
  routeQuery.value = query;
  lastQuery.value = null;

  vi.stubGlobal("definePageMeta", vi.fn());
  vi.stubGlobal("useHead", vi.fn());

  const wrapper = mount(
    {
      components: { TabelaPage },
      template: "<Suspense><TabelaPage/></Suspense>",
    },
    {
      global: {
        plugins: [vuetify],
        stubs: {
          ClientOnly: { template: "<div><slot></slot></div>" },
          ExploreNodeDrawer: true,
          ExploreSelectedCompanies: true,
          ExploreLoginBanner: true,
          ExploreProgressBar: true,
          FormEksplorujTabelaFilters: true,
          // Not stubbed: ExploreTable is what draws the header row these
          // tests are about.
        },
      },
    },
  );
  await flushPromises();
  return wrapper;
}

const headerTitles = (wrapper: ReturnType<typeof mount>) =>
  wrapper.findAll("thead th").map((cell) => cell.text().trim());

function currentQuery(): Query {
  if (!lastQuery.value) throw new Error("useListWithStats was never called");
  return lastQuery.value.value;
}

describe("/eksploruj/tabela's columns", () => {
  beforeEach(() => {
    lastQuery.value = null;
    authUser.value = null;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("asks for a person, their employers and their elections", async () => {
    const wrapper = await mountPage();

    // „Lata pracy” and „Notatki” are not here and are not meant to be: seven
    // days of api logs put them at under 4% of sorted queries between them, so
    // they live in the sort menus of the two columns that absorbed them.
    // „Eksploruj” is gone with them - the magnifier in it only opened the
    // drawer, which is what clicking the name does.
    expect(headerTitles(wrapper)).toEqual([
      "Osoba",
      "Firmy",
      "Wybory",
      "Oceny",
      "Twój głos",
    ]);
  });

  /** The other half of the sort-key hazard, and the one no header title makes
   * visible: `elections` and `userVote` are not keys the api maps onto a
   * Firestore path, so one click on a sortable „Wybory” would send
   * `?sortBy=elections` into an `orderBy` verbatim, drop every document that
   * carries no such field and answer with an empty table and no error. A whole
   * list rather than two negatives, so a column that quietly loses its sort
   * shows up here too. */
  it("only lets a reader sort on keys the api maps", async () => {
    const wrapper = await mountPage();

    const sortable = wrapper
      .findAll("thead th")
      .filter((cell) => cell.classes().includes("v-data-table__th--sortable"))
      .map((cell) => cell.text().trim());
    expect(sortable).toEqual(["Osoba", "Firmy", "Oceny"]);
  });

  /** The regression that matters. The merged history column has to keep the
   * key of the date column it swallowed: `server/api/nodes/index.get.ts` has
   * no allow-list and hands an unrecognised `sortBy` straight to a Firestore
   * `orderBy`, which drops every document that does not carry the field. A
   * prettier key would answer an existing `?sortBy=latestEmploymentStart` link
   * with an empty table. Renaming the column to „Firmy” does not touch it. */
  it("still sorts on latestEmploymentStart, and marks the Firmy header", async () => {
    const wrapper = await mountPage({
      sortBy: "latestEmploymentStart",
      sortDesc: "true",
    });

    expect(currentQuery()).toMatchObject({
      sortBy: "latestEmploymentStart",
      sortDesc: "true",
    });

    const sorted = wrapper.findAll("th.v-data-table__th--sorted");
    expect(sorted).toHaveLength(1);
    expect(sorted[0]!.text()).toContain("Firmy");
    // ExploreTableColumnHeader hides the arrow with `opacity-0` on every
    // column that is not the sorted one.
    expect(sorted[0]!.find(".opacity-0").exists()).toBe(false);
  });

  /** The share card offers „Dołącz stronę i liczbę wierszy” only where ticking
   * it would change the address, and it can only see what the bar hands it: the
   * bar's own `query` carries no paging, so with nothing passed here the
   * checkbox compared a link against itself and never appeared at all.
   *
   * The row count goes up only once the reader has changed it. `shareUrl` drops
   * `page=1` by itself but has no default to compare a row count against, so
   * the untouched first page would otherwise offer to add `itemsPerPage=10` -
   * which is what the recipient gets anyway. */
  it("tells the bar where in the results the reader is standing", async () => {
    const paged = await mountPage({ page: "3", itemsPerPage: "100" });

    // The stub flattens every prop name to lower case.
    const bar = paged.find("form-eksploruj-tabela-filters-stub");
    expect(bar.attributes("page")).toBe("3");
    expect(bar.attributes("itemsperpage")).toBe("100");

    const fresh = await mountPage();
    const freshBar = fresh.find("form-eksploruj-tabela-filters-stub");
    expect(freshBar.attributes("page")).toBe("1");
    expect(freshBar.attributes("itemsperpage")).toBeUndefined();
  });

  /** „Widoczność” was the last of the count-style columns, and a two-value
   * flag is a badge's job: the Osoba cell marks a draft with „szkic” and says
   * nothing about the nine rows in ten that are published. Nothing changes for
   * a guest, who was never offered the column at all. */
  it("folds Widoczność into the Osoba cell for a signed-in reader", async () => {
    authUser.value = {
      getIdTokenResult: () => Promise.resolve({ claims: {} }),
    };

    const wrapper = await mountPage();

    expect(headerTitles(wrapper)).not.toContain("Widoczność");
    // ...and the merge is not undone for a signed-in reader either.
    expect(headerTitles(wrapper)).not.toContain("Partie");
    expect(wrapper.findComponent(ExploreTable).props("draftWithName")).toBe(
      true,
    );
  });

  it("leaves the badge off for a guest, whose rows are all published", async () => {
    const wrapper = await mountPage();

    expect(wrapper.findComponent(ExploreTable).props("draftWithName")).toBe(
      false,
    );
  });

  /** Dropping the column must not drop the sort behind it. `visibility` maps
   * onto `stats.isApproved` in server/api/nodes/index.get.ts and is still in
   * `tableSortOptions`, which is what the query bar builds its sort menu from -
   * so a signed-in reader can still order by it, and a link somebody already
   * shared still works with no header left to click. */
  it("still orders by visibility when a link asks for it", async () => {
    authUser.value = {
      getIdTokenResult: () => Promise.resolve({ claims: {} }),
    };

    const wrapper = await mountPage({
      sortBy: "visibility",
      sortDesc: "true",
    });

    expect(currentQuery()).toMatchObject({
      sortBy: "visibility",
      sortDesc: "true",
    });
    // No column claims it, and none may pretend to: the arrow belongs to the
    // sort button on the query bar now.
    expect(wrapper.findAll("th.v-data-table__th--sorted")).toHaveLength(0);
    // And the bar is told who is reading, which is what puts „Status” in that
    // menu (`adminOnly` in shared/queryUrl.ts).
    expect(
      wrapper
        .find("form-eksploruj-tabela-filters-stub")
        .attributes("showvisibility"),
    ).toBe("true");
  });

  /** The url is the filter's whole state: a shared link carrying elections
   * has to reach the api, and the rows have to know which runs to fill. */
  it("asks for the elections a link names, and has the rows mark them", async () => {
    const wrapper = await mountPage({ election: "parliament-2023" });

    expect(currentQuery().election).toEqual(["parliament-2023"]);
    expect(
      wrapper.findComponent(ExploreTable).props("matchedElections"),
    ).toEqual(["parliament-2023"]);

    const unfiltered = await mountPage();
    expect(currentQuery().election).toBeUndefined();
    expect(
      unfiltered.findComponent(ExploreTable).props("matchedElections"),
    ).toBeNull();
  });

  it("asks for a result only beside an election", async () => {
    await mountPage({ election: "parliament-2023", electionResult: "won" });
    expect(currentQuery()).toMatchObject({
      election: ["parliament-2023"],
      electionResult: "won",
    });

    await mountPage({ electionResult: "won" });
    expect(currentQuery().electionResult).toBeUndefined();
  });

  it("asks for every category of the link, in the filter's order", async () => {
    await mountPage({ category: ["skarb-panstwa", "energetyka"] });
    expect(currentQuery().category).toEqual(["energetyka", "skarb-panstwa"]);
  });

  /** Two models written in one tick both start from the url as it was, and
   * the second would put the first's election back - so emptying the
   * elections drops the result in the same navigation. */
  it("drops the result in the same write that empties the elections", async () => {
    const wrapper = await mountPage({
      election: "parliament-2023",
      electionResult: "lost",
      category: "szpitale",
    });

    wrapper
      .findComponent({ name: "FormEksplorujTabelaFilters" })
      .vm.$emit("update:election", null);
    await flushPromises();

    expect(routerPush).toHaveBeenCalledTimes(1);
    expect(routerPush.mock.calls[0]![0].query).toEqual({
      category: "szpitale",
    });
  });

  /** The list counts 0 until it has asked, which read as „0 osób” for the
   * whole of a first load. */
  it("gives the bar no count until the first rows are in", async () => {
    const status = ref("pending");
    const totalItems = ref(0);
    vi.mocked(useListWithStats).mockResolvedValueOnce({
      tableItems: ref([]),
      totalItems,
      pending: ref(true),
      status,
    } as never);
    const wrapper = await mountPage();
    const count = () =>
      wrapper
        .findComponent({ name: "FormEksplorujTabelaFilters" })
        .props("totalItems");
    expect(count()).toBeNull();

    status.value = "success";
    await flushPromises();
    expect(count()).toBe(0);
  });

  /** Without `lazy` a client-side navigation stays on the page the reader
   * came from until the rows are back. */
  it("asks for its rows lazily, so a pick from the search box opens it at once", async () => {
    await mountPage({ category: "szpitale" });

    expect(vi.mocked(useListWithStats)).toHaveBeenCalledWith(
      expect.anything(),
      "eksploruj-tabela-data",
      expect.objectContaining({ lazy: true, server: false }),
    );
  });
});

/** Whether the list of every place has been asked for: the `enabled` the page
 * handed `useEntities("place")`. */
function placeListEnabled(): boolean {
  const call = vi
    .mocked(useEntities)
    .mock.calls.find(([type]) => type === "place");
  if (!call) throw new Error("useEntities was never asked for places");
  return !!toValue(call[2]?.enabled);
}

const bar = (wrapper: ReturnType<typeof mount>) =>
  wrapper.findComponent({ name: "FormEksplorujTabelaFilters" });

describe("/eksploruj/tabela's employers", () => {
  beforeEach(() => {
    authUser.value = null;
    placePages.value = {
      firma1: { name: "Firma Testowa" },
      zaklad: { name: "Zakład Testowy" },
    };
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  /** The list is megabytes, and 3 readers in 100 pick an employer. */
  it("asks for no list of places on arrival", async () => {
    await mountPage({ teryt: "1261" });

    expect(placeListEnabled()).toBe(false);
  });

  it("asks for the list once the employer field wants it", async () => {
    const wrapper = await mountPage();

    bar(wrapper).vm.$emit("want-companies");
    await flushPromises();

    expect(placeListEnabled()).toBe(true);
  });

  it("asks for it at once for a link that names employers by KRS", async () => {
    await mountPage({ krs: "0000000001" });

    expect(placeListEnabled()).toBe(true);
  });

  /** The chips, the summary cards and the hidden count need the places the
   * link names, and their own pages are enough for that. */
  it("names the employers a link picks without the list", async () => {
    const wrapper = await mountPage({ place: "firma1" });

    expect(placeListEnabled()).toBe(false);
    expect(bar(wrapper).props("availableCompanies")).toEqual([
      { title: "Firma Testowa", value: "firma1" },
    ]);
    expect(
      wrapper
        .findComponent({ name: "ExploreSelectedCompanies" })
        .props("companies")
        .map((company: { name: string }) => company.name),
    ).toEqual(["Firma Testowa"]);
    expect(wrapper.findComponent(ExploreTable).props("company")).toEqual([
      "firma1",
      "Firma Testowa",
    ]);
  });
});

describe("/eksploruj/tabela's drawer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("reads the person again once an admin's edit of them went live", async () => {
    // The drawer shows the row it was opened from, which predates the edit.
    const wrapper = await mountPage();
    const row = {
      id: "p1",
      type: "person",
      name: "Jan Kowalski",
      parties: ["Partia A"],
      companies: [],
      elections: [],
      experience: 3,
    } as unknown as PersonRich;
    wrapper.findComponent(ExploreTable).vm.$emit("focus", row);
    await flushPromises();
    vi.mocked(authRequest).mockResolvedValue({
      node: { type: "person", name: "Jan Kowalski", parties: ["Partia B"] },
    });

    const drawer = wrapper.findComponent({ name: "ExploreNodeDrawer" });
    drawer.vm.$emit("edited");
    await flushPromises();

    expect(authRequest).toHaveBeenCalledWith("/api/nodes/p1", {
      method: "GET",
      query: { latest: "true" },
    });
    // The fields the edit changed, over what only the table knows.
    expect(drawer.props("node")).toMatchObject({
      id: "p1",
      parties: ["Partia B"],
      experience: 3,
    });
  });
});
