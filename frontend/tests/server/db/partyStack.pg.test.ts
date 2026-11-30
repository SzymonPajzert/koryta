import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type postgres from "postgres";
import handler from "~~/server/api/stats/partyStack.get";
import type { PartyStackResponse } from "~~/server/api/stats/partyStack.get";
import {
  closeTestDatabase,
  openTestDatabase,
  PG_TEST_DATABASE_URL,
} from "./pgHarness";
import { syncStored } from "./storedDocs";

/** /api/stats/partyStack on Postgres: which posts each stack counts, over
 * rows arranged per test. The stacks come from the home timeline's read
 * (`postTimelines`), so the filters on the posts are those of
 * homeTimeline.pg.test.ts; this file pins what the stacks add.
 *
 *   npx vitest run tests/server/db/partyStack.pg.test.ts
 */

let sql: postgres.Sql;
let nodes: Record<string, Record<string, unknown>> = {};
let edges: Record<string, Record<string, unknown>> = {};

vi.mock("~~/server/utils/handlers", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  editorFreshCachedEventHandler: (fn: any) => fn,
}));
vi.mock("h3", async (importOriginal) => ({
  ...(await importOriginal<typeof import("h3")>()),
  getValidatedQuery: async (
    event: { query: unknown },
    parse: (query: unknown) => unknown,
  ) => parse(event.query),
}));
vi.hoisted(() => {
  // The function itself, not nitro's cache of it.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedFunction = ((fn: any) => fn) as any;
});

const call = async (query: Record<string, string> = {}) => {
  await syncStored(sql, {
    ...Object.fromEntries(
      Object.entries(nodes).map(([id, data]) => [`nodes/${id}`, data]),
    ),
    ...Object.fromEntries(
      Object.entries(edges).map(([id, data]) => [`edges/${id}`, data]),
    ),
  });
  return (
    handler as unknown as (event: unknown) => Promise<PartyStackResponse>
  )({ query });
};

const post = (source: string, target: string, extra = {}) => ({
  type: "employed",
  source,
  target,
  published: true,
  start_date: "2024-01-15",
  ...extra,
});
const bands = (r: PartyStackResponse) => r.series.map((s) => s.key);
const last = (r: PartyStackResponse, key: string) =>
  r.series.find((s) => s.key === key)?.counts.at(-1);

describe.runIf(PG_TEST_DATABASE_URL)("api/stats/partyStack on Postgres", () => {
  beforeAll(async () => {
    sql = await openTestDatabase("party_stack");
  }, 120_000);
  afterAll(async () => {
    await closeTestDatabase(sql);
  });

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-09-09T10:00:00Z"));
    nodes = {
      anna: {
        type: "person",
        name: "Anna",
        published: true,
        parties: ["PiS"],
      },
      jan: {
        type: "person",
        name: "Jan",
        published: true,
        parties: { 0: "PO" },
      },
      ewa: { type: "person", name: "Ewa", published: true },
      draft: {
        type: "person",
        name: "Szkic",
        published: false,
        parties: ["PiS"],
      },
      szpital: {
        type: "place",
        name: "Szpital",
        published: true,
        // A sector and an ownership fact: the stacks take both.
        categories: ["szpitale", "skarb-panstwa", "szpitale"],
      },
      orlen: {
        type: "place",
        name: "Orlen",
        published: true,
        categories: ["energetyka"],
      },
      hidden: {
        type: "place",
        name: "Ukryta",
        published: false,
        categories: ["szpitale"],
      },
    };
    edges = {};
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("stacks every published post between published pages", async () => {
    edges.a = post("anna", "orlen");
    edges.b = post("jan", "szpital");
    edges.c = post("ewa", "szpital");
    edges.d = post("draft", "szpital");
    edges.e = post("anna", "hidden");
    edges.f = post("jan", "orlen", { published: false });
    const r = await call();
    // Ewa has no party: her post is in the total, not in a band.
    expect(r.posts).toBe(3);
    expect(r.coverage).toEqual({ posts: 2, people: 2 });
    expect(bands(r).sort()).toEqual(["PO", "PiS"]);
    expect(r.today).toBe("2026-09");
    expect(r.months.at(-1)).toBe("2026-09");
  });

  it("cuts a stack per category, a category listed twice counted once", async () => {
    edges.a = post("anna", "orlen");
    edges.b = post("jan", "szpital");
    edges.c = post("ewa", "szpital");
    const hospitals = await call({ category: "szpitale" });
    expect(hospitals.posts).toBe(2);
    expect(hospitals.coverage).toEqual({ posts: 1, people: 1 });
    expect(bands(hospitals)).toEqual(["PO"]);
    expect(last(hospitals, "PO")).toBe(1);

    // Ownership is a category of the stacks, though not a sector of the
    // home timeline.
    const treasury = await call({ category: "skarb-panstwa" });
    expect(treasury.posts).toBe(2);
    expect(bands(treasury)).toEqual(["PO"]);

    const energy = await call({ category: "energetyka" });
    expect(bands(energy)).toEqual(["PiS"]);
    expect((await call({ category: "koleje" })).posts).toBe(0);
  });

  it("counts a person once across the posts open in a month", async () => {
    edges.a = post("anna", "orlen");
    edges.b = post("anna", "szpital", { start_date: "2025-03-01" });
    const r = await call();
    expect(r.coverage).toEqual({ posts: 2, people: 1 });
    expect(last(r, "PiS")).toBe(1);
  });

  it("refuses a category the site does not offer", async () => {
    await expect(call({ category: "kasyna" })).rejects.toThrow();
  });
});
