import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type postgres from "postgres";
import { recountBatch } from "~~/server/db/batch";
import searchEntriesGet from "~~/server/api/stats/searchEntries.get";
import { parties } from "~~/shared/misc";
import { companyCategoryValues } from "~~/shared/companyCategories";
import {
  closeTestDatabase,
  Collections,
  emptyTables,
  openTestDatabase,
  PG_TEST_DATABASE_URL,
} from "./pgHarness";

/** How many people each party and category on the search box's menu finds
 * (`search_entry_count_rows`, 0954), counted by the nightly recount the way
 * the table counts a logged out reader's rows, and served by
 * /api/stats/searchEntries.
 *
 *   PG_TEST_DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/koryta_test \
 *     npx vitest run tests/server/db/searchEntryCounts.pg.test.ts
 */

vi.hoisted(() => {
  // The handler is wrapped in nitro's cache; here it runs straight through.
  (globalThis as Record<string, unknown>).defineCachedEventHandler = (
    fn: unknown,
  ) => fn;
});

const store = new Collections();
const table = store.table.bind(store);
let sql: postgres.Sql;

type Counts = {
  parties: Record<string, number>;
  categories: Record<string, number>;
};
const served = async () =>
  (await (searchEntriesGet as unknown as (event: unknown) => Promise<unknown>)(
    {},
  )) as {
    counts: Counts | null;
  };
const recounted = async () => {
  await store.sync(sql);
  await recountBatch(sql);
  return (await served()).counts!;
};

const person = (parties: unknown, extra: Record<string, unknown> = {}) => ({
  type: "person",
  name: "P",
  parties,
  published: true,
  ...extra,
});
const tie = (source: string, target: string, published = true) => ({
  type: "employed",
  source,
  target,
  published,
});

describe.runIf(PG_TEST_DATABASE_URL)("search box entry counts", () => {
  beforeAll(async () => {
    sql = await openTestDatabase("search_entry_counts");
  }, 120_000);
  afterAll(async () => {
    await closeTestDatabase(sql);
  });
  beforeEach(() => store.clear());

  it("serves none before the first recount, and the box keeps its order", async () => {
    await emptyTables(sql, ["search_entry_counts"]);
    expect(await served()).toEqual({ counts: null });
  });

  it("lists every party and category of the menu, at none where nobody is", async () => {
    const counts = await recounted();
    expect(Object.keys(counts.parties).sort()).toEqual([...parties].sort());
    expect(Object.keys(counts.categories).sort()).toEqual(
      [...companyCategoryValues].sort(),
    );
    expect(Object.values(counts.parties).every((n) => n === 0)).toBe(true);
  });

  it("counts published people by the parties stored on them", async () => {
    table("nodes").a = person(["PiS"]);
    // Stored the old way, as a map: still a PiS person.
    table("nodes").b = person({ "0": "PiS" });
    // Twice on one person: one person.
    table("nodes").c = person(["PO", "Inne", "PO"]);
    // A draft is no row of a logged out reader's table, nor a deleted page.
    table("nodes").d = person(["PiS"], { published: false });
    table("nodes").e = person(["PiS"], { deleted: true });
    // No entry on the menu to count it under.
    table("nodes").f = person(["Ruch Narodowy"]);

    const { parties } = await recounted();
    expect(parties).toMatchObject({ PiS: 2, PO: 1, Inne: 1, PSL: 0 });
    expect(parties).not.toHaveProperty("Ruch Narodowy");
  });

  it("counts a person once in each category their published ties reach", async () => {
    table("nodes").szpital = {
      type: "place",
      name: "S",
      categories: ["szpitale", "skarb-panstwa"],
    };
    table("nodes").szpital2 = {
      type: "place",
      name: "S2",
      categories: ["szpitale"],
    };
    table("nodes").kolej = { type: "place", name: "K", categories: ["koleje"] };
    // Merged into another company, and left out of the table's filter.
    table("nodes").scalona = {
      type: "place",
      name: "M",
      categories: ["energetyka"],
      deleted: true,
    };
    table("nodes").r1 = { type: "region", name: "R", teryt: "1261" };
    table("nodes").a = person([]);
    table("nodes").b = person([]);
    table("nodes").c = person([]);
    table("nodes").d = person([]);
    table("nodes").draft = person([], { published: false });
    Object.assign(table("edges"), {
      // Two hospitals, one person.
      e1: tie("a", "szpital"),
      e2: tie("a", "szpital2"),
      e3: tie("b", "kolej"),
      e4: tie("b", "r1"),
      e5: tie("c", "scalona"),
      // An unpublished tie, and a draft's published one.
      e6: tie("d", "kolej", false),
      e7: tie("draft", "kolej"),
    });

    expect((await recounted()).categories).toMatchObject({
      szpitale: 1,
      "skarb-panstwa": 1,
      koleje: 1,
      energetyka: 0,
    });
  });

  it("stores what the recount counted, when it counted", async () => {
    table("nodes").a = person(["PSL"]);
    await store.sync(sql);
    const now = new Date();
    await recountBatch(sql);
    const [row] = await sql<{ counts: Counts; at: Date }[]>`
      SELECT counts, at FROM search_entry_counts`;
    expect(row!.counts.parties.PSL).toBe(1);
    expect(row!.at.getTime()).toBeGreaterThanOrEqual(now.getTime() - 1000);
    expect((await served()).counts).toEqual(row!.counts);
  });
});
