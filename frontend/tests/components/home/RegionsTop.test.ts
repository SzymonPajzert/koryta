import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { flushPromises } from "@vue/test-utils";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { clearNuxtData } from "#app";
import RegionsTop from "../../../app/components/home/RegionsTop.vue";
import powiatyPaths from "../../../app/assets/poland_powiaty.json";
import { ALL_PARTIES } from "../../../app/utils/regionMap";
import { OTHER_PARTY } from "../../../shared/misc";
import type { RegionStat } from "../../../server/utils/regionStats";

/** What /api/stats/regions answers, each test its own. */
let answer: () => RegionStat[] | Promise<RegionStat[]>;
let asked = 0;
registerEndpoint("/api/stats/regions", () => {
  asked += 1;
  return answer();
});

const powiat = (
  teryt: string,
  name: string,
  people: number,
  parties?: Record<string, number>,
): RegionStat => ({ id: `teryt${teryt}`, teryt, name, people, parties });

const FOUR = [
  powiat("2261", "Gdańsk", 117, { PiS: 60, PO: 30 }),
  powiat("1465", "Miasto Warszawa", 518, { PO: 200, PiS: 150 }),
  powiat("0211", "Powiat lubiński", 61, { PiS: 40 }),
  powiat("1261", "Kraków", 99, { PO: 33, PiS: 40 }),
];

type Wrapper = Awaited<ReturnType<typeof mountSuspended>>;
const mounted: Wrapper[] = [];
async function mount(props: { mode?: string; ask?: boolean } = {}) {
  const wrapper = await mountSuspended(RegionsTop, {
    props: { mode: ALL_PARTIES, ask: true, ...props },
    attachTo: document.body,
  });
  mounted.push(wrapper);
  return wrapper;
}
/** With the counts there, or the card that stands in for them. */
async function mountList(props?: { mode?: string }) {
  const wrapper = await mount(props);
  await vi.waitUntil(() => !wrapper.find(".v-skeleton-loader").exists());
  return wrapper;
}

const rowsOf = (wrapper: Wrapper) =>
  wrapper.findAll('[data-testid="home-region-row"]');
/** Each row as it reads: „Kraków 99”. */
const read = (wrapper: Wrapper) =>
  rowsOf(wrapper).map((row) => row.text().replace(/\s+/g, " "));

beforeEach(() => {
  answer = () => FOUR;
  asked = 0;
  // One Nuxt app serves the file, and keeps the last test's counts.
  clearNuxtData("polandmap-region-stats");
});
afterEach(() => {
  for (const wrapper of mounted.splice(0)) wrapper.unmount();
});

describe("HomeRegionsTop", () => {
  it("lists the powiaty with the most people, the most first", async () => {
    const wrapper = await mountList();

    expect(wrapper.get("h3").text()).toBe("Najwięcej osób w bazie");
    // Warszawa's name is the one with „Miasto” in it, and its row drops it.
    expect(read(wrapper)).toEqual([
      "Warszawa 518",
      "Gdańsk 117",
      "Kraków 99",
      "Powiat lubiński 61",
    ]);
  });

  it("counts one party's people once its chip is picked", async () => {
    const wrapper = await mountList();
    await wrapper.setProps({ mode: "PiS" });

    expect(wrapper.get("h3").text().replace(/\s+/g, " ")).toBe(
      "Najwięcej osób z partią PiS",
    );
    // Two powiaty with 40 each go by name.
    expect(read(wrapper)).toEqual([
      "Warszawa 150",
      "Gdańsk 60",
      "Kraków 40",
      "Powiat lubiński 40",
    ]);

    // Nobody of this party in two of them, so they have no row.
    await wrapper.setProps({ mode: "PO" });
    expect(read(wrapper)).toEqual(["Warszawa 200", "Kraków 33", "Gdańsk 30"]);
  });

  it("names the party as its chip over the map does", async () => {
    answer = () => [powiat("1261", "Kraków", 9, { "Nowa Lewica": 3 })];
    const wrapper = await mountList({ mode: "Nowa Lewica" });

    expect(wrapper.get("h3 .chip").text()).toBe("Nowa Lewica / SLD");
    expect(wrapper.get("h3 .chip").attributes("style")).toContain("background");
  });

  it("does not take „Inne” for a party's name", async () => {
    answer = () => [powiat("1261", "Kraków", 9, { [OTHER_PARTY]: 3 })];
    const wrapper = await mountList({ mode: OTHER_PARTY });

    expect(wrapper.get("h3").text().replace(/\s+/g, " ")).toBe(
      "Najwięcej osób z inną partią",
    );
    expect(read(wrapper)).toEqual(["Kraków 3"]);
  });

  it("lists what the map draws: powiaty with somebody in them", async () => {
    answer = () => [
      { id: "teryt14", teryt: "14", name: "mazowieckie", people: 174 },
      { id: "teryt1465011", teryt: "1465011", name: "Warszawa", people: 300 },
      { id: "bez-kodu", name: "Powiat Testowy", people: 9 },
      powiat("1661", "Opole", 0),
      powiat("2261", "Gdańsk", 117),
    ];
    const wrapper = await mountList();

    expect(read(wrapper)).toEqual(["Gdańsk 117"]);
  });

  it("has ten rows, and five of them under 960 px", async () => {
    answer = () =>
      powiatyPaths
        .slice(0, 12)
        .map((patch, i) => powiat(patch.teryt, `Powiat ${i + 1}`, 100 - i));
    const wrapper = await mountList();

    expect(rowsOf(wrapper)).toHaveLength(10);
    // The rest are hidden by width, which the server does not know.
    expect(wrapper.findAll(".regions-top__more")).toHaveLength(5);
    expect(wrapper.findAll("li")[4]!.classes()).not.toContain(
      "regions-top__more",
    );
  });

  it("draws a bar for the one person beside 1284", async () => {
    answer = () => [
      powiat("1465", "Miasto Warszawa", 1284),
      powiat("2261", "Gdańsk", 642),
      powiat("1661", "Opole", 1),
    ];
    const wrapper = await mountList();

    expect(
      wrapper
        .findAll<HTMLElement>(".regions-top__bar")
        .map((bar) => bar.element.style.getPropertyValue("--share")),
    ).toEqual(["100%", "50%", "1%"]);
  });

  it("hands over what a click on the patch does, outline and all", async () => {
    const wrapper = await mountList();
    const row = rowsOf(wrapper)[3]!;
    expect(row.attributes("role")).toBe("button");
    expect(row.attributes("aria-label")).toBe("Powiat lubiński: 61 osób");
    await row.trigger("click");

    const patch = powiatyPaths.find(({ teryt }) => teryt === "0211")!;
    expect(wrapper.emitted("pick")).toEqual([
      [
        {
          teryt: "0211",
          id: "0211",
          d: patch.d,
          name: "Powiat lubiński",
          people: 61,
        },
      ],
    ]);
  });

  it("takes the focus back on the row that was picked, or on the first", async () => {
    const wrapper = await mountList();
    const { focusRow } = wrapper.vm as unknown as {
      focusRow: (teryt?: string) => void;
    };

    const row = (index: number) => rowsOf(wrapper)[index]!.element;

    focusRow("1261");
    expect(document.activeElement).toBe(row(2));
    // Picked on the map, and not on the list.
    focusRow("1807");
    expect(document.activeElement).toBe(row(0));

    // A row its width hides, which a browser gives no focus.
    (row(0) as HTMLElement).blur();
    vi.spyOn(row(3) as HTMLElement, "focus").mockImplementation(() => {});
    focusRow("0211");
    expect(document.activeElement).toBe(row(0));
  });

  it("holds the list's place while the counts are on their way", async () => {
    let land!: (rows: RegionStat[]) => void;
    answer = () => new Promise((resolve) => (land = resolve));
    const wrapper = await mount();

    expect(wrapper.findAll(".v-skeleton-loader")).toHaveLength(10);
    expect(wrapper.text()).toContain("Najwięcej osób w bazie");
    expect(wrapper.text()).not.toContain("Wybierz region z mapy");

    await vi.waitUntil(() => asked > 0);
    land(FOUR);
    await vi.waitUntil(() => rowsOf(wrapper).length === 4);
    expect(wrapper.find(".v-skeleton-loader").exists()).toBe(false);
  });

  it.each([
    ["nothing has been counted", () => [powiat("1661", "Opole", 0)]],
    [
      "the counts cannot be had",
      () => {
        throw new Error("the counts are down");
      },
    ],
  ])("points at the map when %s", async (_, answers) => {
    answer = answers;
    const wrapper = await mountList();

    expect(rowsOf(wrapper)).toHaveLength(0);
    expect(wrapper.text()).toContain("Analizuj powiązania");
    expect(wrapper.text()).toContain("Wybierz region z mapy");
  });

  it("leaves the asking to the map on a page that opens elsewhere", async () => {
    const wrapper = await mount({ ask: false });
    await flushPromises();

    expect(asked).toBe(0);
    expect(rowsOf(wrapper)).toHaveLength(0);
  });
});
