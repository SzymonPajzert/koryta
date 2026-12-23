import { describe, it, expect, vi, beforeEach } from "vitest";
import { mockNuxtImport, mountSuspended } from "@nuxt/test-utils/runtime";
import { defineComponent, h, onErrorCaptured, ref } from "vue";
import RegionDetailView from "../../../app/components/region/DetailView.vue";
import ConnectionList from "../../../app/components/card/ConnectionList.vue";
import NoteEditor from "../../../app/components/note/Editor.vue";
import PersonListItem from "../../../app/components/person/ListItem.vue";
import { authFetch } from "~/composables/auth";
import type { Region } from "../../../shared/model";
import type { RegionPage } from "../../../shared/regionPage";

const { useRobotsRule } = vi.hoisted(() => ({ useRobotsRule: vi.fn() }));
mockNuxtImport("useRobotsRule", () => useRobotsRule);

vi.mock("~/composables/auth", () => ({
  useAuthState: vi.fn(() => ({ user: ref(null), isAdmin: ref(false) })),
  authFetch: vi.fn(),
}));

const POMORSKIE = { id: "teryt22", name: "Województwo pomorskie" };
const POWIAT = { id: "teryt2215", name: "Powiat wejherowski" };

const EMPTY: RegionPage = {
  title: "Gmina Choczewo",
  above: [POMORSKIE, POWIAT],
  inside: [],
  companies: [],
  moreSeated: 0,
  people: [],
  peopleTotal: 0,
};

const company = (id: string, name: string) => ({
  id,
  name,
  categories: [],
  published: true,
});
const person = (id: string, name: string) => ({
  id,
  name,
  published: true,
  parties: ["PSL"],
  line: "Rada Nadzorcza od 2024 · WODNIK",
});

/** The page of a region whose own counters say `people` are tied to it. */
async function mountRegion(
  page: Partial<RegionPage>,
  region: Partial<Region> = {},
  people = 1,
) {
  vi.mocked(authFetch).mockReturnValue({
    data: ref({ ...EMPTY, ...page }),
    error: ref(null),
  } as never);
  return mountSuspended(RegionDetailView, {
    props: {
      region: {
        id: "teryt2215042",
        type: "region",
        name: "Gmina Choczewo",
        teryt: "2215042",
        stats: { people },
        ...region,
      } as unknown as Region,
    },
    global: { stubs: { NoteEditor: true } },
  });
}

/** Where the lists' rows lead. Off the prop: a VListItem draws its link
 * without an href here. */
const rowLinks = (view: Awaited<ReturnType<typeof mountRegion>>) =>
  view.findAllComponents({ name: "VListItem" }).map((row) => row.props("to"));

beforeEach(() => {
  useRobotsRule.mockClear();
});

describe("region/DetailView", () => {
  it("opens with the name and the way to the regions above", async () => {
    const view = await mountRegion({ people: [person("p1", "Anna Nowak")] });

    expect(view.find("h1").text()).toBe("Gmina Choczewo");
    expect(
      view
        .find('[data-testid="region-trail"]')
        .findAll("a")
        .map((a) => [a.text(), a.attributes("href")]),
    ).toEqual([
      ["Województwo pomorskie", "/region/wojewodztwo-pomorskie-teryt22"],
      ["Powiat wejherowski", "/region/powiat-wejherowski-teryt2215"],
    ]);
  });

  it("lists the people and the companies, each a link to its page", async () => {
    const view = await mountRegion({
      companies: [company("c1", "WODNIK")],
      people: [person("p1", "Anna Nowak")],
      peopleTotal: 1,
    });

    expect(rowLinks(view)).toEqual([
      "/osoba/anna-nowak-p1",
      "/instytucja/wodnik-c1",
    ]);
    const row = view.findComponent(PersonListItem);
    expect(row.text()).toContain("Anna Nowak");
    expect(row.text()).toContain("Rada Nadzorcza od 2024 · WODNIK");
    expect(row.text()).toContain("PSL");
    // All of them are here, so there is nothing more to open.
    expect(view.find('[data-testid="region-all-people"]').exists()).toBe(false);
    expect(view.find('[data-testid="region-more-seated"]').exists()).toBe(
      false,
    );
    expect(useRobotsRule).not.toHaveBeenCalled();
  });

  it("counts what it leaves out, and opens the table for the people", async () => {
    const view = await mountRegion(
      {
        above: [POMORSKIE],
        companies: [company("c1", "WODNIK")],
        moreSeated: 312,
        people: [person("p1", "Anna Nowak")],
        peopleTotal: 1238,
      },
      { id: "teryt2261", name: "Gdańsk", teryt: "2261" },
    );

    expect(view.find('[data-testid="region-more-seated"]').text()).toBe(
      "… i 312 innych z siedzibą tutaj",
    );
    expect(view.find('[data-testid="region-all-people"]').text()).toBe(
      "Wszystkie osoby (1238)",
    );
    expect(rowLinks(view)).toContain("/eksploruj/tabela?teryt=2261");
  });

  it("sends a gmina's reader to the powiat for what is filed there", async () => {
    const gmina = await mountRegion({ companies: [company("c1", "WODNIK")] });
    const pointer = gmina.find('[data-testid="region-powiat"]');
    expect(pointer.text()).toBe(
      "Kandydaci w wyborach i inne spółki stąd: Powiat wejherowski.",
    );
    expect(pointer.find("a").attributes("href")).toBe(
      "/region/powiat-wejherowski-teryt2215",
    );

    const powiat = await mountRegion(
      { above: [POMORSKIE], people: [person("p1", "Anna Nowak")] },
      { id: "teryt2215", name: "Powiat wejherowski", teryt: "2215" },
    );
    expect(powiat.find('[data-testid="region-powiat"]').exists()).toBe(false);
  });

  it("sends the reader of a gmina with nothing to the powiat, and stays out of Google", async () => {
    // A health centre seated there is filed under the powiat until January:
    // the page cannot say that there is nothing.
    const view = await mountRegion({}, {}, 0);

    const pointer = view.find('[data-testid="region-powiat"]');
    expect(pointer.text()).toBe(
      "Kandydaci w wyborach i spółki stąd: Powiat wejherowski.",
    );
    expect(pointer.find("a").attributes("href")).toBe(
      "/region/powiat-wejherowski-teryt2215",
    );
    expect(view.find('[data-testid="region-empty"]').exists()).toBe(false);
    expect(useRobotsRule).toHaveBeenCalledWith("noindex, follow");
  });

  it("says that a powiat has nothing yet", async () => {
    const view = await mountRegion(
      { above: [POMORSKIE] },
      { id: "teryt2215", name: "Powiat wejherowski", teryt: "2215" },
      0,
    );

    expect(view.find('[data-testid="region-empty"]').text()).toBe(
      "Nie mamy jeszcze spółek ani osób stąd.",
    );
  });

  it("opens the table for people who only stood for election there", async () => {
    // None of them has a post to be listed with, and Google is let in.
    const view = await mountRegion({ peopleTotal: 5 }, {}, 5);

    expect(view.find('[data-testid="region-all-people"]').text()).toBe(
      "Wszystkie osoby (5)",
    );
    expect(view.find('[data-testid="region-empty"]').exists()).toBe(false);
    expect(useRobotsRule).not.toHaveBeenCalled();
  });

  it("is an error, not a bare heading, when its lists do not load", async () => {
    vi.mocked(authFetch).mockReturnValue({
      data: ref(undefined),
      error: ref({ statusCode: 503 }),
    } as never);
    // Caught by a parent, which in the app is Nuxt's and shows its error page.
    const caught = vi.fn(() => false);
    await mountSuspended(
      defineComponent(() => {
        onErrorCaptured(caught);
        const region = {
          id: "teryt2215042",
          type: "region",
          name: "Gmina Choczewo",
          teryt: "2215042",
        } as unknown as Region;
        return () => h(RegionDetailView, { region });
      }),
    );
    expect(caught).toHaveBeenCalledWith(
      expect.objectContaining({ statusCode: 503, fatal: true }),
      expect.anything(),
      expect.anything(),
    );
  });

  it("lists the regions inside, under what they are", async () => {
    const heading = async (
      page: Partial<RegionPage>,
      region: Partial<Region>,
    ) =>
      (await mountRegion(page, region))
        .findAllComponents(ConnectionList)
        .at(-1)!
        .props("title");

    expect(
      await heading({ above: [], inside: [POWIAT] }, { teryt: "22" }),
    ).toBe("Powiaty");
    expect(
      await heading(
        { inside: [{ id: "teryt2215042", name: "Gmina Choczewo" }] },
        { teryt: "2215" },
      ),
    ).toBe("Gminy");
    expect(
      await heading(
        { inside: [{ id: "teryt1465028", name: "Bemowo (Warszawa)" }] },
        { teryt: "1465" },
      ),
    ).toBe("Gminy i dzielnice");
  });

  it("is called what the server calls it", async () => {
    // With the powiat, where another gmina has the name.
    const view = await mountRegion(
      { title: "Gmina Osiek (powiat brodnicki)" },
      { id: "teryt0402082", name: "Gmina Osiek", teryt: "0402082" },
    );
    expect(view.find("h1").text()).toBe("Gmina Osiek (powiat brodnicki)");
  });

  it("takes notes on the region", async () => {
    const notes = (await mountRegion({})).findComponent(NoteEditor);
    expect(notes.props()).toMatchObject({
      nodeId: "teryt2215042",
      nodeType: "region",
    });
  });
});
