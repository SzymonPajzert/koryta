import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type postgres from "postgres";
import { readSitemapPageStarts, readSitemapPages } from "~~/server/db/nodes";
import {
  sitemapPageCount,
  sitemapPageEntries,
} from "~~/server/utils/sitemapPages";
import {
  closeTestDatabase,
  openTestDatabase,
  PG_TEST_DATABASE_URL,
} from "./pgHarness";
import { syncStored } from "./storedDocs";

/** What the sitemap reads of a type: the live, named pages, and of each
 * only the fields an entry is made of.
 *
 *   PG_TEST_DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/koryta_test \\
 *     npx vitest run tests/server/db/sitemapPages.pg.test.ts
 */
let sql: postgres.Sql;

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).defineCachedFunction = (
    fn: unknown,
  ) => fn;
});
// Pages of three people, so a handful of rows makes several pages.
vi.mock("~~/shared/sitemapPages", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~~/shared/sitemapPages")>()),
  SITEMAP_PAGE_STEP: 3,
}));

describe.runIf(PG_TEST_DATABASE_URL)("readSitemapPages", () => {
  beforeAll(async () => {
    sql = await openTestDatabase("sitemap_pages");
  }, 120_000);
  afterAll(async () => {
    await closeTestDatabase(sql);
  });

  it("reads the live named pages of the type, with the entry's fields alone", async () => {
    const revisions = { latest_time: "2026-01-02T00:00:00.000Z", total: 1 };
    await syncStored(sql, {
      "nodes/anna": {
        type: "person",
        name: "Anna",
        published: true,
        content_changed_at: "2026-01-01T00:00:00.000Z",
        revisions,
        parties: ["PiS"],
        stats: { notesCount: 3 },
      },
      "nodes/draft": { type: "person", name: "Szkic" },
      "nodes/gone": {
        type: "person",
        name: "Usunięta",
        published: true,
        deleted: true,
      },
      "nodes/nameless": { type: "person", published: true },
      "nodes/orlen": { type: "place", name: "Orlen", published: true },
    });
    expect(await readSitemapPages("person")).toEqual({
      anna: {
        type: "person",
        name: "Anna",
        published: true,
        content_changed_at: "2026-01-01T00:00:00.000Z",
        revisions,
      },
    });
  });

  describe("a page at a time", () => {
    const people = ["p1", "p2", "p3", "p4", "p5", "p6", "p7"];
    beforeAll(async () => {
      await syncStored(sql, {
        ...Object.fromEntries(
          people.map((id) => [
            `nodes/${id}`,
            { type: "person", name: `Osoba ${id}`, published: true },
          ]),
        ),
        "nodes/p35": { type: "person", name: "Szkic" },
        "nodes/c1": { type: "place", name: "Orlen", published: true },
      });
    });

    it("starts a page at every step-th live page of the type, by id", async () => {
      expect(await readSitemapPageStarts("person", 3)).toEqual([
        "p1",
        "p4",
        "p7",
      ]);
      expect(await readSitemapPageStarts("person", 50_000)).toEqual(["p1"]);
      expect(await readSitemapPageStarts("article", 3)).toEqual([]);
    });

    it("reads from a page's start to the next one's, and no more than its limit", async () => {
      const ids = async (range: Parameters<typeof readSitemapPages>[1]) =>
        Object.keys(await readSitemapPages("person", range));
      expect(await ids({ from: "p4", to: "p7" })).toEqual(["p4", "p5", "p6"]);
      expect(await ids({ from: "p7" })).toEqual(["p7"]);
      expect(await ids({ from: "p1", limit: 2 })).toEqual(["p1", "p2"]);
    });

    it("lists every live page once across the pages, and no page past the last", async () => {
      expect(await sitemapPageCount("person")).toBe(3);
      const pages = await Promise.all(
        [1, 2, 3].map((page) => sitemapPageEntries("person", page)),
      );
      expect(pages.map((page) => page!.length)).toEqual([3, 3, 1]);
      const locs = pages.flat().map((entry) => entry!.loc);
      expect(new Set(locs).size).toBe(7);
      expect(locs.every((loc) => loc.startsWith("/osoba/"))).toBe(true);
      expect(await sitemapPageEntries("person", 4)).toBeNull();
      expect(await sitemapPageEntries("person", 0)).toBeNull();
      // A type with nothing in it still has its first, empty, page.
      expect(await sitemapPageCount("article")).toBe(1);
      expect(await sitemapPageEntries("article", 1)).toEqual([]);
    });
  });
});
