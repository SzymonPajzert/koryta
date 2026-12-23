import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mount, flushPromises } from "@vue/test-utils";
import { registerEndpoint } from "@nuxt/test-utils/runtime";
import { clearNuxtData } from "#app";
import OmniSearch from "../../app/components/OmniSearch.vue";
import type { SearchEntryCounts } from "../../server/utils/searchEntryStats";
import { defineComponent, h, Suspense, nextTick } from "vue";
import { createVuetify } from "vuetify";
import * as components from "vuetify/components";
import * as directives from "vuetify/directives";
import { createRouter, createMemoryHistory } from "vue-router";
import { getQuery, readBody } from "h3";
import { trackGoal } from "~/composables/analytics";
import { noteSearchPick } from "~/composables/teaserJourney";
import { companyCategories } from "~~/shared/companyCategories";
import { generateEntityUrl } from "~~/shared/slugs";

vi.mock("~/composables/analytics", () => ({ trackGoal: vi.fn() }));
vi.mock("~/composables/teaserJourney", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/composables/teaserJourney")>()),
  noteSearchPick: vi.fn(),
}));

/** Who is reading: nobody unless a test signs somebody in. Read at the moment
 * the box reports, so a plain holder is enough. */
const reader = vi.hoisted(() => ({
  value: null as { uid: string; getIdToken: () => Promise<string> } | null,
}));
vi.mock("vuefire", async (importOriginal) => ({
  ...(await importOriginal<typeof import("vuefire")>()),
  useCurrentUser: () => reader,
}));

/** What /api/search answers with, set per test.
 *
 * Served rather than stubbed: the component calls Nuxt's auto-imported
 * `$fetch`, which the `vi.stubGlobal` below never intercepts. */
let searched: {
  id: string;
  name: string;
  label?: string;
  type: string;
  published?: boolean;
  query?: Record<string, string>;
  line?: Record<string, unknown>;
  alias?: string;
}[] = [];
/** What the box asked the server, in order. */
let asked: string[] = [];
/** The answers being held back, by query. */
let held: Record<string, Promise<void>> = {};
/** Holds back the answer to `query` until the function this returns is called.
 * An answer reads `searched` as it leaves rather than as it was asked for. */
const holdAnswer = (query: string) => {
  let answer = () => {};
  held[query] = new Promise((resolve) => (answer = resolve));
  return answer;
};
/** The queries the server fails on. By query, because `$fetch` asks a second
 * time after a 500, and an error that only held for the first try would come
 * back as an answer. */
let failing: string[] = [];
registerEndpoint("/api/search", async (event) => {
  const query = String(getQuery(event).q);
  asked.push(query);
  await held[query];
  if (failing.includes(query)) throw new Error("the search failed");
  return searched;
});

/** How many people each party and category finds, as the night's recount
 * stored them: none until a test sets them, as before the first recount. */
let entryCounts: SearchEntryCounts | null = null;
registerEndpoint("/api/stats/searchEntries", () => ({ counts: entryCounts }));

/** A company or place /api/search/near offers for a search that found nothing. */
type NearHit = {
  id: string;
  name: string;
  type: string;
  published?: boolean;
  query?: Record<string, string>;
  near: "words" | "spelling";
};
/** What /api/search/near answers with, by query, set per test. */
let nearby: Record<string, NearHit[]> = {};
/** What the box asked /api/search/near, in order, with the flag and the token
 * each went with. */
let askedNear: { q: string; latest?: string; authorization?: string }[] = [];
/** The near answers being held back, by query. */
let heldNear: Record<string, Promise<void>> = {};
const holdNearAnswer = (query: string) => {
  let answer = () => {};
  heldNear[query] = new Promise((resolve) => (answer = resolve));
  return answer;
};
registerEndpoint("/api/search/near", async (event) => {
  const { q, latest } = getQuery(event);
  askedNear.push({
    q: String(q),
    ...(latest === undefined ? {} : { latest: String(latest) }),
    ...(event.headers.has("authorization")
      ? { authorization: event.headers.get("authorization")! }
      : {}),
  });
  await heldNear[String(q)];
  return nearby[String(q)] ?? [];
});

/** What the box sent to the site's own log, in order, and the token each went
 * with - the server works out from it whether somebody was signed in. Read
 * off the web headers, which ignore case: the stub's Node request keeps the
 * `Authorization` the box wrote, where `getHeader` looks for it lowercased. */
let logged: { body: Record<string, unknown>; authorization?: string }[] = [];
registerEndpoint("/api/search/log", {
  method: "POST",
  handler: async (event) => {
    logged.push({
      body: await readBody(event),
      authorization: event.headers.get("authorization") ?? undefined,
    });
    return { recorded: true };
  },
});

// The menu is a real overlay here, and Vuetify measures it on open.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as unknown as typeof ResizeObserver;
// The menu of a search that found nothing measures the room under the field
// against it.
global.visualViewport = {
  width: 1024,
  height: 768,
  offsetTop: 0,
  addEventListener: () => {},
  removeEventListener: () => {},
  dispatchEvent: () => true,
} as unknown as VisualViewport;

const vuetify = createVuetify({
  components,
  directives,
});

// Mock useAsyncData for graph (default empty)
vi.stubGlobal("useAsyncData", () => ({
  data: {
    value: {
      nodeGroups: [],
      nodes: {},
    },
  },
}));

vi.stubGlobal("$fetch", vi.fn());

// Mock useAuthState
vi.stubGlobal("useAuthState", () => ({
  idToken: { value: "test-token" },
  authFetch: () => ({
    data: {
      value: {
        nodeGroups: [
          { id: "group1", name: "Group 1", stats: { people: 10 } },
          { id: "group2", name: "Group 2", stats: { people: 5 } },
        ],
        nodes: {
          person1: { type: "circle", name: "Person 1" },
          place1: { type: "rect", name: "Place 1" },
        },
      },
    },
    refresh: vi.fn(),
  }),
}));

describe("OmniSearch", () => {
  beforeEach(() => {
    document.body.innerHTML = "";
    searched = [];
    asked = [];
    held = {};
    failing = [];
    nearby = {};
    askedNear = [];
    heldNear = {};
    logged = [];
    entryCounts = null;
    // The box keeps the counts under their key between mounts.
    clearNuxtData("search-entry-people");
    reader.value = null;
    vi.mocked(trackGoal).mockClear();
    vi.mocked(noteSearchPick).mockClear();
  });

  // Setup Router
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: "/", component: { template: "<div>Home</div>" } },
      {
        path: "/entity/place/:id",
        component: { template: "<div>Place</div>" },
      },
    ],
  });

  it("renders correctly and has items", async () => {
    const wrapper = mount(
      defineComponent({
        render() {
          return h(Suspense, null, {
            default: () => h(OmniSearch),
            fallback: () => h("div", "fallback"),
          });
        },
      }),
      {
        global: {
          plugins: [vuetify, router],
        },
      },
    );

    await flushPromises();
    expect(wrapper.find("input").exists()).toBe(true);

    // We can also trigger search
    const input = wrapper.find("input");
    await input.setValue("Person");

    // Or that search, still waiting out the debounce, runs in a later test -
    // and is settled there by whatever navigates next.
    wrapper.unmount();
  });

  it("keeps a hit whose middle name sits between the words typed", async () => {
    // Vuetify filters the menu again on the client, and its own filter wants
    // the query to appear in the title as one substring - which threw away the
    // result the server had just been taught to find. Two of every five people
    // in the database carry a middle name, so this was the whole bug on its
    // own. Read off the prop rather than the rendered menu: the menu lives in
    // a teleport that only exists once the field is focused, and what is worth
    // pinning here is which filter the field was handed.
    const wrapper = mount(
      defineComponent({
        render() {
          return h(Suspense, null, {
            default: () => h(OmniSearch),
            fallback: () => h("div", "fallback"),
          });
        },
      }),
      { global: { plugins: [vuetify, router] } },
    );

    await flushPromises();

    const filter = wrapper
      .findComponent({ name: "VAutocomplete" })
      .props("customFilter") as (value: string, query: string) => boolean;

    expect(filter("Andrzej Józef Namysło", "Andrzej Namysło")).toBe(true);
    expect(filter("Andrzej Józef Namysło", "Andrzej N")).toBe(true);
    // Still narrows the party rows, which never go near the server.
    expect(filter("PO", "PO")).toBe(true);
    expect(filter("PiS", "PO")).toBe(false);
    expect(filter("Anna Nowak", "Andrzej Namysło")).toBe(false);

    wrapper.unmount();
  });

  it("keeps a company by the word in its quotes, and by the KRS number it was found by", async () => {
    const wrapper = mount(
      defineComponent({
        render() {
          return h(Suspense, null, {
            default: () => h(OmniSearch),
            fallback: () => h("div", "fallback"),
          });
        },
      }),
      { global: { plugins: [vuetify, router] } },
    );

    await flushPromises();

    const filter = wrapper
      .findComponent({ name: "VAutocomplete" })
      .props("customFilter") as (
      value: string,
      query: string,
      item?: { raw?: { krsNumber?: string } },
    ) => boolean;

    const pgk = 'PRZEDSIĘBIORSTWO GOSPODARKI KOMUNALNEJ "SANIKOM" (Lubawka)';
    expect(filter(pgk, "sanikom lubawka")).toBe(true);
    expect(filter('STADNINA KONI "KRASNE"', "stadnina koni krasne")).toBe(true);
    // No name holds the number: only the hit the server found by it is kept.
    expect(
      filter(pgk, "0000029741", { raw: { krsNumber: "0000029741" } }),
    ).toBe(true);
    expect(filter(pgk, "0000029741", { raw: {} })).toBe(false);
    expect(
      filter(pgk, "0000029742", { raw: { krsNumber: "0000029741" } }),
    ).toBe(false);

    wrapper.unmount();
  });

  it("keeps a company by the other name it was found by", async () => {
    // „pge giek” is no word of the register's name, so the box's own filter
    // would take away the hit the server found by the name readers use.
    const wrapper = mount(
      defineComponent({
        render() {
          return h(Suspense, null, {
            default: () => h(OmniSearch),
            fallback: () => h("div", "fallback"),
          });
        },
      }),
      { global: { plugins: [vuetify, router] } },
    );

    await flushPromises();

    const filter = wrapper
      .findComponent({ name: "VAutocomplete" })
      .props("customFilter") as (
      value: string,
      query: string,
      item?: { raw?: { alias?: string } },
    ) => boolean;

    const giek = "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)";
    expect(filter(giek, "pge giek", { raw: { alias: "PGE GiEK" } })).toBe(true);
    // Still kept while the reader takes a letter back, or types on.
    expect(filter(giek, "pge gie", { raw: { alias: "PGE GiEK" } })).toBe(true);
    expect(filter(giek, "pge giek", { raw: {} })).toBe(false);
    expect(filter(giek, "pzu", { raw: { alias: "PGE GiEK" } })).toBe(false);

    wrapper.unmount();
  });

  it("keeps a hit typed without its Polish letters, and narrows the parties alike", async () => {
    // The server finds „bialystok” by the plain spelling it indexes, and the
    // box's filter is the rule it searches by (`nameMatchesTokens`).
    const wrapper = mount(
      defineComponent({
        render() {
          return h(Suspense, null, {
            default: () => h(OmniSearch),
            fallback: () => h("div", "fallback"),
          });
        },
      }),
      { global: { plugins: [vuetify, router] } },
    );

    await flushPromises();

    const filter = wrapper
      .findComponent({ name: "VAutocomplete" })
      .props("customFilter") as (value: string, query: string) => boolean;

    expect(filter("Białystok", "bialystok")).toBe(true);
    expect(filter("Gmina Jelenia Góra", "jelenia gora")).toBe(true);
    expect(filter("Prawo i Sprawiedliwość", "sprawiedliwosc")).toBe(true);
    // A word typed with them asks for them.
    expect(filter("Jan Malecki", "małecki")).toBe(false);

    wrapper.unmount();
  });

  /** The register name that started this: 97 characters, and the search box
   * used to show the first 40 of them. */
  const LONG_NAME =
    "SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ WOJEWÓDZKI SZPITAL SPECJALISTYCZNY NR 3 W RYBNIKU";

  const mountSearch = () =>
    mount(
      defineComponent({
        render() {
          return h(Suspense, null, {
            default: () => h(OmniSearch),
            fallback: () => h("div", "fallback"),
          });
        },
      }),
      // Attached, because the menu is teleported: detached, the rows exist
      // nowhere this test could read them.
      { global: { plugins: [vuetify, router] }, attachTo: document.body },
    );

  /** Types a query and waits out the 300ms debounce that gates the results.
   *
   * Real time rather than fake timers: the debounce is @vueuse's
   * `refDebounced`, which vitest's clock does not drive - the search would
   * never run and the menu would stay on the client-side entries. */
  const searchFor = async (
    wrapper: ReturnType<typeof mountSearch>,
    term: string,
  ) => {
    // Focused first: the menu is what carries the rows, and VAutocomplete only
    // opens it for a field that has focus.
    await wrapper.find("input").trigger("focus");
    await wrapper.find("input").setValue(term);
    await new Promise((resolve) => setTimeout(resolve, 450));
    await flushPromises();
    await wrapper.vm.$nextTick();
  };

  /** Past the debounce of `search` and the timer behind it, both of which could
   * still answer what just happened with a search or a report of their own. */
  const settle = async () => {
    await new Promise((resolve) => setTimeout(resolve, 750));
    await flushPromises();
  };

  const rows = () =>
    Array.from(document.querySelectorAll<HTMLElement>(".v-list-item"));

  const hasRow = (title: string) =>
    rows().some((el) => el.textContent.includes(title));

  it("shows a long name in full instead of clipping it", async () => {
    // Vuetify clips `.v-list-item-title` to one line with an ellipsis, and the
    // index is full of 90-character register names - so every hospital's row
    // read the same „SAMODZIELNY PUBLICZNY ZAKŁAD OPIEKI ZDROWOTNEJ…” and no
    // two of them could be told apart.
    searched = [{ id: "szpital-1", name: LONG_NAME, type: "place" }];
    const wrapper = mountSearch();
    await flushPromises();
    // Not „szpital”, which the „Szpitale” category answers in the first row.
    await searchFor(wrapper, "rybnik");

    const title = document.querySelector(".v-list-item-title");
    expect(title?.textContent.trim()).toBe(LONG_NAME);
    expect(title?.classList.contains("text-wrap")).toBe(true);
    // The row used to carry a 400px cap as well, which cut a wrapped name off
    // just as effectively as the ellipsis did.
    expect(rows()[0]?.style.maxWidth).toBe("");

    wrapper.unmount();
  });

  it("opens its menu into the room under the field, and shrinks it for a keyboard", async () => {
    const wrapper = mountSearch();
    await flushPromises();
    vi.spyOn(
      wrapper.get(".omni-search").element,
      "getBoundingClientRect",
    ).mockReturnValue({ bottom: 200 } as DOMRect);
    const screen = vi
      .spyOn(document.documentElement, "clientWidth", "get")
      .mockReturnValue(393);
    const seen = { ...window.visualViewport };
    Object.assign(window.visualViewport!, { height: 470, offsetTop: 0 });

    await searchFor(wrapper, "ryb");
    const menu = () => wrapper.findComponent({ name: "VMenu" }).props();
    expect(menu()).toMatchObject({ maxHeight: 258, width: 369 });

    // The page scrolls the field clear of a keyboard still coming up.
    Object.assign(window.visualViewport!, { height: 400 });
    window.dispatchEvent(new Event("scroll"));
    await nextTick();
    expect(menu()).toMatchObject({ maxHeight: 188, width: 369 });

    Object.assign(window.visualViewport!, seen);
    screen.mockRestore();
    wrapper.unmount();
  });

  it("writes the name once per row", async () => {
    // The slot still spreads Vuetify's own item props, `title` among them. Left
    // in, VListItem renders its title element as well as the one written here
    // and the name shows up twice in the row.
    searched = [{ id: "szpital-1", name: LONG_NAME, type: "place" }];
    const wrapper = mountSearch();
    await flushPromises();
    await searchFor(wrapper, "szpital");

    const row = rows().find((el) => el.textContent.includes(LONG_NAME));
    expect(row?.querySelectorAll(".v-list-item-title")).toHaveLength(1);

    wrapper.unmount();
  });

  it("keeps a party's subtitle under its name", async () => {
    // Handed to VListItem as the `subtitle` prop it would render above a name
    // that comes from the default slot, leaving „Partia” on top of „PO”.
    searched = [];
    const wrapper = mountSearch();
    await flushPromises();
    await searchFor(wrapper, "PO");

    const party = rows().find(
      (el) =>
        el.querySelector(".v-list-item-title")?.textContent.trim() === "PO",
    );
    const lines = Array.from(
      party?.querySelectorAll(".v-list-item-title, .v-list-item-subtitle") ??
        [],
    ).map((el) => el.textContent.trim());
    expect(lines).toEqual(["PO", "Partia"]);

    wrapper.unmount();
  });

  /** The title and subtitle of the row titled `title`, top to bottom. */
  const rowLines = (title: string) => {
    const row = rows().find(
      (el) =>
        el.querySelector(".v-list-item-title")?.textContent.trim() === title,
    );
    return Array.from(
      row?.querySelectorAll(".v-list-item-title, .v-list-item-subtitle") ?? [],
    ).map((el) => el.textContent.trim());
  };

  it("offers a category by the case it is typed in", async () => {
    // „Skarbu Państwa” is no part of „Skarb Państwa”, and is how the phrase
    // is said: „spółki skarbu państwa”.
    searched = [];
    const wrapper = mountSearch();
    await flushPromises();
    await searchFor(wrapper, "skarbu państwa");

    expect(rowLines("Skarb Państwa")).toEqual(["Skarb Państwa", "Kategoria"]);
    expect(hasRow("Szpitale")).toBe(false);

    wrapper.unmount();
  });

  /** The titles on the menu of an empty box, top to bottom. */
  const emptyMenuTitles = async (wrapper: ReturnType<typeof mountSearch>) => {
    // A press on the field is what opens the menu with nothing typed.
    await wrapper.find("input").trigger("focus");
    await wrapper.find(".v-field").trigger("mousedown");
    await flushPromises();
    return rows().map((el) =>
      el.querySelector(".v-list-item-title")?.textContent.trim(),
    );
  };

  it("lists the parties, then the categories, until a recount has counted them", async () => {
    const wrapper = mountSearch();
    await flushPromises();

    const titles = await emptyMenuTitles(wrapper);
    expect(titles.slice(0, 2)).toEqual(["Lista osób", "PO"]);
    expect(titles.slice(-companyCategories.length - 1, -1)).toEqual(
      companyCategories.map((c) => c.title),
    );
    expect(titles.at(-1)).toBe("Inne");

    wrapper.unmount();
  });

  it("lists the parties and categories by how many people each finds", async () => {
    // As one list, the one finding the most people first, and „Inne” last
    // whatever it finds (decisions on 2026-11-28). One the recount has not
    // counted goes after the counted ones, in the order the code writes.
    entryCounts = {
      parties: { PiS: 1507, PO: 1439, Inne: 1219, Razem: 1 },
      categories: { "skarb-panstwa": 1656, szpitale: 1271 },
    };
    const wrapper = mountSearch();
    await flushPromises();

    const titles = await emptyMenuTitles(wrapper);
    expect(titles.slice(0, 7)).toEqual([
      "Lista osób",
      "Skarb Państwa",
      "PiS",
      "PO",
      "Szpitale",
      "Razem",
      "PSL",
    ]);
    expect(titles.slice(-2)).toEqual(["W upadłości", "Inne"]);

    wrapper.unmount();
  });

  it("draws an unpublished person like any other hit", async () => {
    // Whose page is a teaser is the page's to explain, not the search box's
    // to label: no "unpublished" under the name.
    searched = [
      { id: "live", name: "Anna Nowakowska", type: "person", published: true },
      { id: "draft", name: "Anna Nowak", type: "person", published: false },
    ];
    const wrapper = mountSearch();
    await flushPromises();
    await searchFor(wrapper, "anna nowak");

    const row = (name: string) =>
      rows().find(
        (el) =>
          el.querySelector(".v-list-item-title")?.textContent.trim() === name,
      );
    expect(row("Anna Nowak")).toBeDefined();
    expect(
      row("Anna Nowak")?.querySelector(".v-list-item-subtitle"),
    ).toBeNull();
    expect(row("Anna Nowakowska")).toBeDefined();

    wrapper.unmount();
  });

  it("draws who each person is under their name: the town, the party, the post", async () => {
    // Two people of one name used to read the same, and a reader walking
    // Mielec's council opened the wrong one. Under every person the server sends a
    // line for, namesake or not (board round search-same-name-r2).
    searched = [
      {
        id: "radny",
        name: "Robert Wózkarski",
        type: "person",
        published: true,
        line: {
          where: "Mielec",
          parties: ["PiS"],
          what: "Rada miasta",
          when: "2024",
        },
      },
      {
        id: "imiennik",
        name: "Robert Wózkarski",
        type: "person",
        published: false,
        line: { where: "Jelenia Góra", what: "„WODNIK”", when: "do 2025" },
      },
      { id: "nikt", name: "Robert Wójtuczak", type: "person" },
    ];
    const wrapper = mountSearch();
    await flushPromises();
    await searchFor(wrapper, "robert wó");

    const lines = rows()
      .filter((el) =>
        el
          .querySelector(".v-list-item-title")
          ?.textContent.trim()
          .startsWith("Robert"),
      )
      .map(
        (el) =>
          el
            .querySelector('[data-testid="omni-search-person-line"]')
            ?.textContent.trim() ?? null,
      );
    expect(lines).toEqual([
      "Mielec · PiS · Rada miasta 2024",
      "Jelenia Góra · „WODNIK” do 2025",
      null,
    ]);

    wrapper.unmount();
  });

  it("draws the other name a company was found by under its name", async () => {
    searched = [
      {
        id: "giek",
        name: "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)",
        type: "place",
        published: true,
        alias: "PGE GiEK",
      },
      { id: "gieksa", name: "GKS GIEKSA KATOWICE", type: "place" },
    ];
    const wrapper = mountSearch();
    await flushPromises();
    await searchFor(wrapper, "pge giek");

    const row = (name: string) =>
      rows().find(
        (el) =>
          el.querySelector(".v-list-item-title")?.textContent.trim() === name,
      );
    const giek = row("PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)");
    expect(
      giek
        ?.querySelector('[data-testid="omni-search-alias"]')
        ?.textContent.trim(),
    ).toBe("PGE GiEK");
    // GKS GIEKSA does not answer „pge giek”, and no other name keeps it.
    expect(row("GKS GIEKSA KATOWICE")).toBeUndefined();

    wrapper.unmount();
  });

  /** The search:settled events sent so far. */
  const settled = () =>
    vi
      .mocked(trackGoal)
      .mock.calls.filter(([goal]) => goal === "search:settled")
      .map(([, props]) => props);

  it("reports the search a logged out reader left, once, to both places", async () => {
    // The search that found nothing is the one most worth knowing about - a
    // name the site does not have - and it is reported once, not once for
    // every prefix the box asked the server about on the way.
    searched = [];
    const wrapper = mountSearch();
    await flushPromises();
    await searchFor(wrapper, "Zofia");
    await searchFor(wrapper, "Zofia  Zielińska");
    await searchFor(wrapper, "");
    await flushPromises();

    expect(settled()).toEqual([
      {
        query: "zofia zielińska",
        results: "none",
        unverified: "none",
        outcome: "abandon",
      },
    ]);
    // The site's own copy has the counts themselves, and no token to go by.
    expect(logged).toEqual([
      {
        body: {
          query: "zofia zielińska",
          results: 0,
          unverified: 0,
          outcome: "abandon",
        },
        authorization: undefined,
      },
    ]);

    wrapper.unmount();
  });

  it("keeps a signed in reader's searches on the site, not on Plausible", async () => {
    // Their searches are their research, and the owner's would outnumber
    // every reader's in Plausible. The site keeps them, marked as such.
    reader.value = { uid: "contributor", getIdToken: async () => "token" };
    searched = [];
    const wrapper = mountSearch();
    await flushPromises();
    await searchFor(wrapper, "Zofia Zielińska");
    await searchFor(wrapper, "");
    await flushPromises();

    // The search itself went out - with the token - and was answered.
    expect(
      vi
        .mocked(trackGoal)
        .mock.calls.some(([goal]) => goal === "search:performed"),
    ).toBe(true);
    expect(settled()).toEqual([]);
    expect(logged).toEqual([
      {
        body: {
          query: "zofia zielińska",
          results: 0,
          unverified: 0,
          outcome: "abandon",
        },
        authorization: "Bearer token",
      },
    ]);

    wrapper.unmount();
  });

  it("keeps what a reader opened with the search that found it", async () => {
    // A reader who opened an unpublished person wanted them and got a teaser:
    // the review queue, in the order readers ask for it.
    searched = [
      { id: "draft", name: "Anna Nowak", type: "person", published: false },
    ];
    const wrapper = mountSearch();
    await flushPromises();
    await searchFor(wrapper, "Anna Nowak");

    const autocomplete = wrapper.findComponent({ name: "VAutocomplete" });
    const hit = (autocomplete.props("items") as { nodeId?: string }[]).find(
      (item) => item.nodeId === "draft",
    );
    expect(hit).toBeDefined();
    autocomplete.vm.$emit("update:modelValue", hit);
    await flushPromises();

    expect(logged.map(({ body }) => body)).toEqual([
      {
        query: "anna nowak",
        results: 1,
        unverified: 1,
        outcome: "pick",
        picked: "person",
        pickedUnverified: true,
      },
    ]);
    // Plausible hears what was opened from search:pick, so not here as well.
    expect(settled()).toEqual([
      {
        query: "anna nowak",
        results: "1-4",
        unverified: "all",
        outcome: "pick",
      },
    ]);

    wrapper.unmount();
  });

  describe("with answers out of step with the box", () => {
    const offerToAdd = () =>
      document.querySelector('[data-testid="omni-search-add-person"]');

    it("keeps the latest query's rows when an older answer comes last", async () => {
      // With nothing on the menu but „Dodaj nową osobę”, a reader is told the
      // person they just saw is not in the base. It takes a slow first answer,
      // and it went on the log as well: the search still being read, as left.
      const wrapper = mountSearch();
      await flushPromises();
      const answer = holdAnswer("anna");
      await searchFor(wrapper, "anna");

      searched = [{ id: "jan", name: "Jan Kowalski", type: "person" }];
      await searchFor(wrapper, "jan kow");
      expect(hasRow("Jan Kowalski")).toBe(true);

      searched = [];
      answer();
      await settle();

      expect(hasRow("Jan Kowalski")).toBe(true);
      expect(logged).toEqual([]);
      await searchFor(wrapper, "");
      expect(logged.map(({ body }) => [body.query, body.outcome])).toEqual([
        ["jan kow", "abandon"],
      ]);

      wrapper.unmount();
    });

    it("shows an older answer that comes first, and goes on waiting for the latest", async () => {
      // A reader typing on over a slow connection reads each answer as it
      // lands, so holding them all back for the last query would leave the menu
      // empty until they stopped. But the latest is still out: nothing has said
      // the person is missing, so nothing offers to add them yet.
      const wrapper = mountSearch();
      await flushPromises();
      const first = holdAnswer("anna");
      const latest = holdAnswer("anna now");
      await searchFor(wrapper, "anna");
      await searchFor(wrapper, "anna now");

      searched = [{ id: "anna", name: "Anna Nowak", type: "person" }];
      first();
      await settle();

      expect(hasRow("Anna Nowak")).toBe(true);
      expect(offerToAdd()).toBeNull();

      latest();
      await settle();

      expect(hasRow("Anna Nowak")).toBe(true);
      expect(offerToAdd()).not.toBeNull();

      wrapper.unmount();
    });

    it("offers to add somebody only once the rows over it are laid out", async () => {
      // Vuetify draws the first of the rows, and the rest a frame or two on:
      // an offer drawn between the two was pushed down as they came.
      const wrapper = mountSearch();
      await flushPromises();
      let frames: FrameRequestCallback[] = [];
      const held = vi
        .spyOn(window, "requestAnimationFrame")
        .mockImplementation((frame) => frames.push(frame));
      const nextFrame = async () => {
        const due = frames;
        frames = [];
        due.forEach((frame) => frame(performance.now()));
        await flushPromises();
      };

      searched = [{ id: "jan", name: "Jan Kowalski", type: "person" }];
      await searchFor(wrapper, "jan kow");
      expect(hasRow("Jan Kowalski")).toBe(true);
      expect(offerToAdd()).toBeNull();
      await nextFrame();
      expect(offerToAdd()).toBeNull();
      await nextFrame();
      expect(offerToAdd()).not.toBeNull();

      held.mockRestore();
      wrapper.unmount();
    });
  });

  const expectEmptyBox = (wrapper: ReturnType<typeof mountSearch>) => {
    const autocomplete = wrapper.findComponent({ name: "VAutocomplete" });
    expect(wrapper.find("input").element.value).toBe("");
    expect(autocomplete.props("modelValue")).toBeNull();
    expect(autocomplete.props("search")).toBeFalsy();
    // The label VAutocomplete draws for a selection, beside the input.
    expect(wrapper.find(".v-autocomplete__selection-text").exists()).toBe(
      false,
    );
  };

  /** The search:pick events sent so far. */
  const picks = () =>
    vi
      .mocked(trackGoal)
      .mock.calls.filter(([goal]) => goal === "search:pick")
      .map(([, props]) => props);

  describe("after a pick", () => {
    /** Nuxt's router, the one the box reaches for, rather than the one mounted
     * above. Answered without moving, so that every pick here behaves like
     * „Lista osób” on the table, which goes nowhere: a reset that waited for
     * the route to change would never come. */
    let push: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      push = vi.spyOn(useRouter(), "push").mockResolvedValue(undefined);
    });
    afterEach(() => {
      push.mockRestore();
    });

    /** Clicks a row the way a reader does. Through VAutocomplete's own
     * `select()`, because that is what writes the title into the field, and
     * emitting `update:modelValue` at it would skip the half under test. */
    const pick = async (title: string) => {
      const row = rows().find(
        (el) =>
          el.querySelector(".v-list-item-title")?.textContent.trim() === title,
      );
      expect(row, `no row for ${title}`).toBeDefined();
      row!.click();
      await flushPromises();
    };

    it.each([
      {
        entry: "the list of everybody",
        typed: "lista",
        title: "Lista osób",
        kind: "list",
        target: { path: "/eksploruj/tabela", query: {} },
      },
      {
        entry: "a party",
        typed: "konfederacja",
        title: "Konfederacja",
        kind: "party",
        target: { path: "/eksploruj/tabela", query: { party: "Konfederacja" } },
      },
      {
        entry: "a region",
        typed: "opole",
        title: "Opole",
        kind: "region",
        target: { path: "/eksploruj/tabela", query: { teryt: "1661" } },
      },
      {
        entry: "a category",
        typed: "skarbu państwa",
        title: "Skarb Państwa",
        kind: "category",
        target: {
          path: "/eksploruj/tabela",
          query: { category: "skarb-panstwa" },
        },
      },
    ])(
      "empties the box after $entry, and does each thing a pick does once",
      async ({ typed, title, kind, target }) => {
        // On the table none of these replaces the box, and the first of them
        // does not even change the url. The label stayed in the field and the
        // next click turned it into text, so a reader looking for somebody
        // typed into it, and nothing was found.
        searched = [
          {
            id: "teryt1661",
            name: "Opole",
            type: "region",
            query: { teryt: "1661" },
          },
        ];
        const wrapper = mountSearch();
        await flushPromises();
        await searchFor(wrapper, typed);

        await pick(title);
        expectEmptyBox(wrapper);

        await settle();
        expectEmptyBox(wrapper);
        expect(picks()).toEqual([{ kind }]);
        expect(push).toHaveBeenCalledTimes(1);
        expect(push).toHaveBeenCalledWith(target);
        expect(noteSearchPick).toHaveBeenCalledTimes(1);
        // The title never gets as far as the server, and neither the emptied
        // box nor its debounce settles the search a second time.
        expect(asked).toEqual([typed]);
        expect(logged.map(({ body }) => body.outcome)).toEqual(["pick"]);
        expect(settled()).toHaveLength(1);

        wrapper.unmount();
      },
    );

    it("tells two gminy of one name apart, and opens the one picked", async () => {
      searched = [
        {
          id: "teryt0402082",
          name: "Gmina Osiek",
          label: "Gmina Osiek (powiat brodnicki)",
          type: "region",
        },
        {
          id: "teryt2612043",
          name: "Gmina Osiek",
          label: "Gmina Osiek (powiat staszowski)",
          type: "region",
        },
      ];
      const wrapper = mountSearch();
      await flushPromises();
      await searchFor(wrapper, "osiek");
      expect(hasRow("Gmina Osiek (powiat brodnicki)")).toBe(true);

      await pick("Gmina Osiek (powiat staszowski)");
      // The address is made of the name alone, as the page's own is.
      expect(push).toHaveBeenCalledWith({
        path: "/region/gmina-osiek-teryt2612043",
        query: {},
      });

      wrapper.unmount();
    });

    it("takes a name typed straight after a pick as a new search", async () => {
      searched = [{ id: "anna", name: "Anna Nowak", type: "person" }];
      const wrapper = mountSearch();
      await flushPromises();
      const input = wrapper.find("input");
      input.element.focus();
      await searchFor(wrapper, "lista");
      await pick("Lista osób");

      // The keys have to find the field, and they land on what it holds:
      // `searchFor` replaces the whole value, so „anna” on its own would pass
      // with the label still in the box.
      expect(document.activeElement).toBe(input.element);
      await searchFor(wrapper, `${input.element.value}anna`);

      expect(input.element.value).toBe("anna");
      expect(asked).toEqual(["lista", "anna"]);
      expect(hasRow("Anna Nowak")).toBe(true);
      // Its own search, not thrown away with the answers the pick ended.
      await searchFor(wrapper, "");
      expect(logged.map(({ body }) => [body.query, body.outcome])).toEqual([
        ["lista", "pick"],
        ["anna", "abandon"],
      ]);

      wrapper.unmount();
    });

    it("counts picking the same entry again as another pick", async () => {
      // VAutocomplete does not report a value it already holds, so as long as
      // the pick stayed in the box the second one did nothing at all.
      const wrapper = mountSearch();
      await flushPromises();

      await searchFor(wrapper, "lista");
      await pick("Lista osób");
      await wrapper.find("input").trigger("keydown", { key: "ArrowDown" });
      await flushPromises();
      await pick("Lista osób");
      await settle();

      expect(picks()).toHaveLength(2);
      expect(push).toHaveBeenCalledTimes(2);
      expect(noteSearchPick).toHaveBeenCalledTimes(2);
      // One search, however many times it was acted on.
      expect(logged).toHaveLength(1);
      expectEmptyBox(wrapper);

      wrapper.unmount();
    });

    it("takes a second Enter on a closing menu for the same pick", async () => {
      // The row keeps the keyboard's focus while the menu leaves, and with the
      // box emptied VAutocomplete reports it again: a key pressed twice, or held
      // down, was two picks on Plausible for one reader opening one page.
      const wrapper = mountSearch();
      await flushPromises();
      await searchFor(wrapper, "lista");

      const row = rows().find((el) => el.textContent.includes("Lista osób"));
      const enter = () =>
        row!.dispatchEvent(
          new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
        );
      enter();
      // One tick is where `select()` has shut the menu and the row is still
      // there: the stubbed transition takes it away on the next.
      await nextTick();
      enter();
      await settle();

      expect(picks()).toEqual([{ kind: "list" }]);
      expect(push).toHaveBeenCalledTimes(1);
      expect(noteSearchPick).toHaveBeenCalledTimes(1);
      expect(logged).toHaveLength(1);
      // The second Enter wrote the title into the field all the same.
      expectEmptyBox(wrapper);

      wrapper.unmount();
    });

    it("keeps to one report when the pick beats the server's answer", async () => {
      // The parties are on the menu before the server has said anything, so a
      // quick reader picks with a query still out. Its answer used to wait for
      // the next thing to settle it and went out as a search nobody took
      // anything from, on top of the pick.
      const wrapper = mountSearch();
      await flushPromises();
      await searchFor(wrapper, "kon");

      const answer = holdAnswer("konfederacja");
      await searchFor(wrapper, "konfederacja");
      expect(asked).toEqual(["kon", "konfederacja"]);

      await pick("Konfederacja");
      answer();
      await settle();

      expectEmptyBox(wrapper);
      expect(logged.map(({ body }) => [body.query, body.outcome])).toEqual([
        ["kon", "pick"],
      ]);
      expect(settled()).toHaveLength(1);

      wrapper.unmount();
    });

    it("reports the search a pick ended before its only answer was back", async () => {
      // Nothing had come back for the pick to settle, so the answer found its
      // search over and it went on neither record: the reader got what they
      // wanted, and the site never heard what they had typed.
      searched = [
        { id: "klub", name: "Klub Konfederacji", type: "place" },
        {
          id: "anna",
          name: "Anna Konfederat",
          type: "person",
          published: false,
        },
      ];
      const wrapper = mountSearch();
      await flushPromises();
      const answer = holdAnswer("Konfederacja");
      await searchFor(wrapper, "Konfederacja");
      await pick("Konfederacja");
      expect(logged).toEqual([]);

      answer();
      await settle();

      expectEmptyBox(wrapper);
      expect(picks()).toEqual([{ kind: "party" }]);
      expect(logged.map(({ body }) => body)).toEqual([
        {
          query: "konfederacja",
          results: 2,
          unverified: 1,
          outcome: "pick",
          picked: "party",
          pickedUnverified: false,
        },
      ]);
      expect(settled()).toEqual([
        {
          query: "konfederacja",
          results: "1-4",
          unverified: "some",
          outcome: "pick",
        },
      ]);

      wrapper.unmount();
    });

    it("reports that search even when the pick took the box off the page", async () => {
      // On the way out of / a pick takes the box with it, and the answer still
      // has somewhere to go.
      const wrapper = mountSearch();
      await flushPromises();
      const answer = holdAnswer("lista");
      await searchFor(wrapper, "lista");
      await pick("Lista osób");
      wrapper.unmount();

      answer();
      await settle();

      expect(logged.map(({ body }) => [body.query, body.outcome])).toEqual([
        ["lista", "pick"],
      ]);
    });

    it.each([
      { ending: "an answer", failed: [] },
      { ending: "an error", failed: ["konfederacja"] },
    ])(
      "keeps the next search's rows when the search a pick ended comes back with $ending",
      async ({ failed }) => {
        // The pick is over, but a bad connection can hold what comes back past
        // the typing and the next answer. A failure went the same way as a late
        // answer: an empty menu for a reader who had just been shown the row.
        const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
        const wrapper = mountSearch();
        await flushPromises();
        const comeBack = holdAnswer("konfederacja");
        await searchFor(wrapper, "konfederacja");
        await pick("Konfederacja");

        searched = [{ id: "anna", name: "Anna Nowak", type: "person" }];
        await searchFor(wrapper, "anna");
        expect(hasRow("Anna Nowak")).toBe(true);

        searched = [];
        failing = failed;
        comeBack();
        await settle();

        expect(wrapper.find("input").element.value).toBe("anna");
        expect(hasRow("Anna Nowak")).toBe(true);

        quiet.mockRestore();
        wrapper.unmount();
      },
    );
  });

  /** The menu of a search that found nothing, as decided on 2026-11-28. */
  describe("when nothing is found", () => {
    /** What „tauron dystrybcja”, a letter short, was typed for. */
    const COMPANY: NearHit = {
      id: "tauron-dystrybucja",
      name: "TAURON DYSTRYBUCJA (Kraków)",
      type: "place",
      published: true,
      near: "spelling",
    };
    const REGION: NearHit = {
      id: "teryt3205083",
      name: "Gmina Trzebiatów",
      type: "region",
      published: true,
      query: { teryt: "3205083" },
      near: "words",
    };

    const ADD_ROWS = ["add-person", "add-place", "add-article"];

    /** Nuxt's router, which the box navigates with (see "after a pick"). */
    let push: ReturnType<typeof vi.spyOn>;
    beforeEach(() => {
      push = vi.spyOn(useRouter(), "push").mockResolvedValue(undefined);
    });
    afterEach(() => {
      push.mockRestore();
    });

    /** What the menu holds after the results, top to bottom: the lead, each
     * near row by its name, the line on what the list is, „Lista osób” and the
     * add rows. */
    const tail = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          [
            '[data-testid="omni-search-miss-lead"]',
            '[data-testid="omni-search-near"]',
            '[data-testid="omni-search-miss-note"]',
            '[data-testid="omni-search-all-people"]',
            '[data-testid^="omni-search-add-"]',
          ].join(", "),
        ),
      ).map((el) => {
        const part = el.dataset.testid!.replace("omni-search-", "");
        return part === "near" ? `near ${el.textContent.trim()}` : part;
      });

    const lead = () =>
      document.querySelector<HTMLElement>(
        '[data-testid="omni-search-miss-lead"]',
      );
    const note = () =>
      document.querySelector<HTMLElement>(
        '[data-testid="omni-search-miss-note"]',
      );
    const menuShown = () =>
      document.querySelector(".v-overlay--active .omni-search-menu") !== null;

    it("tells a logged out reader so, says what the list is and offers it before the add rows", async () => {
      const wrapper = mountSearch();
      await flushPromises();
      await searchFor(wrapper, "Zofia Zielińska");

      expect(tail()).toEqual([
        "miss-lead",
        "miss-note",
        "all-people",
        ...ADD_ROWS,
      ]);
      expect(lead()!.textContent.trim()).toBe("Nie znaleziono w\u00a0bazie");
      expect(note()!.textContent.replace(/\s+/g, " ").trim()).toBe(
        "To spis posad w publicznych spółkach i instytucjach, nie spis polityków. Ciągle aktualizujemy, możesz zaproponować dodanie.",
      );
      expect(
        note()!
          .querySelector('[data-testid="section-info"]')
          ?.getAttribute("aria-label"),
      ).toBe("Co to jest: spis posad");
      expect(
        document
          .querySelector('[data-testid="omni-search-all-people"]')!
          .textContent.trim(),
      ).toBe("Lista osób");

      wrapper.unmount();
    });

    it("puts companies and places one slip away under the lead, three at most, under no heading", async () => {
      nearby = {
        "tauron dystrybcja": [
          COMPANY,
          REGION,
          { ...COMPANY, id: "tauron-cieplo", name: "TAURON CIEPŁO (Katowice)" },
          {
            ...COMPANY,
            id: "tauron-wytwarzanie",
            name: "TAURON WYTWARZANIE (Jaworzno)",
          },
        ],
      };
      const wrapper = mountSearch();
      await flushPromises();
      await searchFor(wrapper, "tauron dystrybcja");

      expect(tail()).toEqual([
        "miss-lead",
        "near TAURON DYSTRYBUCJA (Kraków)",
        "near Gmina Trzebiatów",
        "near TAURON CIEPŁO (Katowice)",
        "miss-note",
        "all-people",
        ...ADD_ROWS,
      ]);
      // Nothing between the lead and the first of them, a rule included.
      expect(lead()!.nextElementSibling?.getAttribute("data-testid")).toBe(
        "omni-search-near",
      );

      wrapper.unmount();
    });

    it.each([
      {
        hit: "a company",
        near: COMPANY,
        kind: "place",
        target: {
          path: generateEntityUrl("place", COMPANY.id, COMPANY.name),
          query: {},
        },
      },
      {
        hit: "a place",
        near: REGION,
        kind: "region",
        target: { path: "/eksploruj/tabela", query: { teryt: "3205083" } },
      },
    ])(
      "opens $hit it offers as it opens any hit",
      async ({ near, kind, target }) => {
        nearby = { "tauron dystrybcja": [COMPANY, REGION] };
        const wrapper = mountSearch();
        await flushPromises();
        await searchFor(wrapper, "tauron dystrybcja");

        rows()
          .find((el) => el.textContent.includes(near.name))!
          .click();
        await settle();

        expect(picks()).toEqual([{ kind }]);
        expect(push).toHaveBeenCalledTimes(1);
        expect(push).toHaveBeenCalledWith(target);
        expect(noteSearchPick).toHaveBeenCalledWith(near.id);
        expect(logged.map(({ body }) => body)).toEqual([
          {
            query: "tauron dystrybcja",
            results: 0,
            unverified: 0,
            outcome: "pick",
            picked: kind,
            pickedUnverified: false,
          },
        ]);
        expectEmptyBox(wrapper);
        expect(menuShown()).toBe(false);

        wrapper.unmount();
      },
    );

    it("keeps a near answer to an older query off the menu of the one typed since", async () => {
      nearby = { "tauron dystrybcja": [COMPANY] };
      const wrapper = mountSearch();
      await flushPromises();
      const late = holdNearAnswer("tauron dystrybcja");
      await searchFor(wrapper, "tauron dystrybcja");
      await searchFor(wrapper, "tauron dystrybcja krak");

      late();
      await settle();

      expect(tail()).toEqual([
        "miss-lead",
        "miss-note",
        "all-people",
        ...ADD_ROWS,
      ]);

      wrapper.unmount();
    });

    it("keeps the near rows of the query typed since when an older answer comes last", async () => {
      nearby = {
        "tauron dystrybcja": [COMPANY],
        "gmina trzebiatow": [REGION],
      };
      const wrapper = mountSearch();
      await flushPromises();
      const late = holdNearAnswer("tauron dystrybcja");
      await searchFor(wrapper, "tauron dystrybcja");
      await searchFor(wrapper, "gmina trzebiatow");
      expect(tail()).toContain("near Gmina Trzebiatów");

      late();
      await settle();

      expect(tail()).toEqual([
        "miss-lead",
        "near Gmina Trzebiatów",
        "miss-note",
        "all-people",
        ...ADD_ROWS,
      ]);

      wrapper.unmount();
    });

    // A near answer that comes once the rows under it are drawn would push
    // them down, past a pointer on its way to one of them.
    it("leaves out a near answer slower than a logged out reader's menu", async () => {
      nearby = { "tauron dystrybcja": [COMPANY] };
      const wrapper = mountSearch();
      await flushPromises();
      const late = holdNearAnswer("tauron dystrybcja");
      await searchFor(wrapper, "tauron dystrybcja");
      expect(tail()).toEqual([]);

      const drawn = ["miss-lead", "miss-note", "all-people", ...ADD_ROWS];
      await settle();
      expect(tail()).toEqual(drawn);
      late();
      await settle();
      expect(tail()).toEqual(drawn);

      wrapper.unmount();
    });

    it("draws a signed in reader's near rows and the list together, under the add rows", async () => {
      reader.value = { uid: "contributor", getIdToken: async () => "token" };
      nearby = { "tauron dystrybcja": [COMPANY] };
      const wrapper = mountSearch();
      await flushPromises();
      const answer = holdNearAnswer("tauron dystrybcja");
      await searchFor(wrapper, "tauron dystrybcja");
      expect(tail()).toEqual(ADD_ROWS);

      answer();
      await settle();
      expect(tail()).toEqual([
        ...ADD_ROWS,
        "near TAURON DYSTRYBUCJA (Kraków)",
        "all-people",
      ]);

      wrapper.unmount();
    });

    it("takes all the room under the field, where results keep to six rows", async () => {
      const wrapper = mountSearch();
      await flushPromises();
      vi.spyOn(
        wrapper.get(".omni-search").element,
        "getBoundingClientRect",
      ).mockReturnValue({ bottom: 200 } as DOMRect);
      const maxHeight = () =>
        wrapper.findComponent({ name: "VMenu" }).props("maxHeight");

      await searchFor(wrapper, "Zofia Zielińska");
      expect(maxHeight()).toBe(768 - 200 - 12);

      searched = [{ id: "jan", name: "Jan Kowalski", type: "person" }];
      await searchFor(wrapper, "jan kow");
      expect(maxHeight()).toBe(310);

      wrapper.unmount();
    });

    it("gives a postal code alone the same lead", async () => {
      const wrapper = mountSearch();
      await flushPromises();
      await searchFor(wrapper, "72-320");

      expect(tail()).toEqual([
        "miss-lead",
        "miss-note",
        "all-people",
        ...ADD_ROWS,
      ]);
      expect(lead()!.textContent.trim()).toBe("Nie znaleziono w\u00a0bazie");

      wrapper.unmount();
    });

    it("says nothing about what a search that broke found", async () => {
      const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
      failing = ["Zofia Zielińska"];
      const wrapper = mountSearch();
      await flushPromises();
      await searchFor(wrapper, "Zofia Zielińska");

      expect(lead()).toBeNull();
      expect(note()).toBeNull();
      expect(tail()).toEqual(ADD_ROWS);
      expect(askedNear).toEqual([]);

      quiet.mockRestore();
      wrapper.unmount();
    });

    it("gives a signed in reader the add rows first, then the near rows and the list, with no lead and no line", async () => {
      reader.value = { uid: "contributor", getIdToken: async () => "token" };
      nearby = { "tauron dystrybcja": [COMPANY] };
      const wrapper = mountSearch();
      await flushPromises();
      await searchFor(wrapper, "tauron dystrybcja");

      expect(tail()).toEqual([
        ...ADD_ROWS,
        "near TAURON DYSTRYBUCJA (Kraków)",
        "all-people",
      ]);

      wrapper.unmount();
    });

    it.each([
      { who: "a logged out reader", signedIn: false, asks: {} },
      {
        who: "a signed in reader",
        signedIn: true,
        asks: { latest: "true", authorization: "Bearer token" },
      },
    ])(
      "asks for the near names as the search asks for $who, the query trimmed",
      async ({ signedIn, asks }) => {
        if (signedIn) {
          reader.value = {
            uid: "contributor",
            getIdToken: async () => "token",
          };
        }
        nearby = { "tauron dystrybcja": [COMPANY] };
        const wrapper = mountSearch();
        await flushPromises();
        await searchFor(wrapper, "tauron dystrybcja ");

        expect(askedNear).toEqual([{ q: "tauron dystrybcja", ...asks }]);
        // Shown for what the box holds, trailing space and all.
        expect(tail()).toContain("near TAURON DYSTRYBUCJA (Kraków)");

        wrapper.unmount();
      },
    );

    it("puts the line after the rows when the room under the field is short", async () => {
      // A small phone with the keyboard up.
      const viewport = global.visualViewport as unknown as { height: number };
      viewport.height = 100;
      try {
        const wrapper = mountSearch();
        await flushPromises();
        await searchFor(wrapper, "Zofia Zielińska");

        expect(tail()).toEqual([
          "miss-lead",
          "all-people",
          ...ADD_ROWS,
          "miss-note",
        ]);

        wrapper.unmount();
      } finally {
        viewport.height = 768;
      }
    });

    it("opens the table from „Lista osób” and leaves the box empty, its menu shut", async () => {
      const wrapper = mountSearch();
      await flushPromises();
      await searchFor(wrapper, "Zofia Zielińska");

      document
        .querySelector<HTMLElement>('[data-testid="omni-search-all-people"]')!
        .click();
      await settle();

      expect(push).toHaveBeenCalledTimes(1);
      expect(push).toHaveBeenCalledWith({
        path: "/eksploruj/tabela",
        query: {},
      });
      expect(picks()).toEqual([{ kind: "list" }]);
      expect(
        logged.map(({ body }) => [body.query, body.outcome, body.picked]),
      ).toEqual([["zofia zielińska", "pick", "list"]]);
      expectEmptyBox(wrapper);
      // The row is none of the menu's items, so VAutocomplete's `select()`,
      // which shuts the menu after any of those, never runs for it.
      expect(menuShown()).toBe(false);

      wrapper.unmount();
    });
  });

  it.skip("redirects to place for 'rect' nodes", async () => {
    // Spy on router push
    const pushSpy = vi.spyOn(router, "push");
    // Clear calls from previous tests/mounts
    pushSpy.mockClear();

    const wrapper = mount(
      defineComponent({
        render() {
          return h(Suspense, null, {
            default: () => h(OmniSearch),
            fallback: () => h("div", "fallback"),
          });
        },
      }),
      {
        global: {
          plugins: [vuetify, router],
        },
      },
    );

    await flushPromises();

    // Simulate item selection which OmniSearch handles via watcher on model
    const autocomplete = wrapper.findComponent({ name: "VAutocomplete" });
    expect(autocomplete.exists()).toBe(true);

    await autocomplete.emit("update:modelValue", {
      title: "Place 1",
      path: "/entity/place/place1",
      analyticsKind: "place",
    });

    await nextTick();
    await nextTick();

    // Check call
    expect(pushSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        path: "/entity/place/place1",
      }),
    );
  });
});
