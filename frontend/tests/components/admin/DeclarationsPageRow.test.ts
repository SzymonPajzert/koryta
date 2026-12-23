import { describe, it, expect, vi, beforeEach } from "vitest";
import { mountSuspended } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import { ref } from "vue";
import PageRow from "../../../app/components/admin/declarations/PageRow.vue";
import type { AnotherDateRow, HeldCropRow } from "../../../shared/declarations";

const { mockAuthRequest } = vi.hoisted(() => ({ mockAuthRequest: vi.fn() }));

vi.mock("~/composables/auth", () => ({
  authRequest: mockAuthRequest,
  useAuthState: () => ({ user: ref({ uid: "admin" }), isAdmin: ref(true) }),
}));

const NOW = new Date("2026-10-29T13:00:00.000Z");

const anna: AnotherDateRow = {
  personId: "fx0012",
  name: "Anna Szablon",
  published: true,
  birthDate: "1965-12-03",
  reading: "1971-04-20",
  different: 3,
  same: 0,
};

const crop = (id: string): HeldCropRow => ({
  id: `${id.repeat(64)}-p0`,
  unit: "Koszalin (gmina miejska)",
  office: "Rada miasta",
  declarationYear: 2023,
  documentUrl: "https://bip.example.pl/oswiadczenia/2023/12.pdf",
  status: "agreed",
  readings: [{ value: "1971-04-20", readers: 2 }],
  unreadable: 0,
  agreed: "1971-04-20",
  agreedBy: "readers",
  machine: null,
  people: [
    {
      id: "fx0012",
      name: "Anna Szablon",
      published: true,
      birthDate: "1965-12-03",
    },
  ],
  updatedAt: "2026-10-29T10:00:00.000Z",
  decidable: true,
});

const CROPS = "/api/declarations/publications/fx0012/crops";
let crops: () => HeldCropRow[];

const mountRow = (row: AnotherDateRow, expanded = false) =>
  mountSuspended(PageRow, { props: { row, now: NOW, expanded } });

const reads = (url: string) =>
  mockAuthRequest.mock.calls.filter(([asked]) => asked === url).length;

describe("AdminDeclarationsPageRow", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    crops = () => [crop("a")];
    mockAuthRequest.mockImplementation(async (url: string) =>
      url === CROPS ? crops() : { date: null, name: null },
    );
  });

  it("sets the date most declarations give against the page's, and says how many do and who sees it", async () => {
    const row = await mountRow(anna);

    expect(row.text()).toContain("20.04.1971");
    expect(row.text()).toContain("03.12.1965");
    expect(row.text()).toContain("3 oświadczenia");
    expect(row.text()).toContain("publiczna");
    expect(row.text()).toContain("inny rok");
    expect(row.get("[data-row-toggle]").attributes("aria-label")).toBe(
      "Anna Szablon, strona publiczna: 3 oświadczenia z datą 20.04.1971, na stronie 03.12.1965, inny rok",
    );
    // Nothing is asked for until it opens.
    expect(mockAuthRequest).not.toHaveBeenCalled();
    row.unmount();

    const some = await mountRow({
      ...anna,
      published: false,
      different: 1,
      same: 2,
    });
    expect(some.text()).toContain("1 z 3 oświadczeń");
    expect(some.text()).not.toContain("publiczna");
  });

  it("opens on her declarations, and reads them again with the list", async () => {
    crops = () => [crop("a"), crop("b")];
    const row = await mountRow(anna, true);
    await flushPromises();

    const lines = row.findAll("[data-declaration-row] [data-row-toggle]");
    expect(lines).toHaveLength(2);
    // Where each is from: she is named on the line they are listed under.
    expect(lines[0]!.text()).toContain(
      "Koszalin (gmina miejska) · Rada miasta",
    );
    expect(lines[0]!.text()).not.toContain("Anna Szablon");
    expect(lines[0]!.attributes("aria-label")).toBe(
      "Koszalin (gmina miejska), Rada miasta: odczyt z wycinka 20.04.1971, na stronie 03.12.1965, inny rok",
    );
    expect(row.text()).toContain("Strona osoby");

    // Decided, and the overview read after it: a new row, one crop fewer.
    crops = () => [crop("b")];
    await row.setProps({ row: { ...anna, different: 2 } });
    await flushPromises();

    expect(reads(CROPS)).toBe(2);
    expect(row.findAll("[data-declaration-row]")).toHaveLength(1);
  });

  it("asks the page for the decision on a declaration", async () => {
    const row = await mountRow(anna, true);
    await flushPromises();

    // The only one is open.
    await row.get("[data-unreadable]").trigger("click");

    expect(row.emitted("crop")).toEqual([[crop("a"), "unreadable"]]);
  });

  it("says when they would not load, and tries again", async () => {
    crops = () => {
      throw new Error("503");
    };
    const row = await mountRow(anna, true);
    await flushPromises();

    const error = row.get("[data-page-crops-error]");
    expect(error.text()).toContain("Nie udało się wczytać wycinków.");
    crops = () => [crop("a")];
    await error.get("button").trigger("click");
    await flushPromises();

    expect(row.findAll("[data-declaration-row]")).toHaveLength(1);
  });
});
