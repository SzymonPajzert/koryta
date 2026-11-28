import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../server/api/stats/searchEntries.get";

const { fromDb } = vi.hoisted(() => {
  // The handler is wrapped in nitro's cache; here it runs straight through.
  (globalThis as Record<string, unknown>).defineCachedEventHandler = (
    fn: unknown,
  ) => fn;
  return { fromDb: vi.fn() };
});

// The counting is search_entry_count_rows() in SQL, held by
// tests/server/db/searchEntryCounts.pg.test.ts; here only what the handler
// serves.
vi.mock("~~/server/db/stats", () => ({ searchEntryCountsFromDb: fromDb }));

const call = () =>
  (handler as unknown as (event: unknown) => Promise<unknown>)({});

beforeEach(() => vi.clearAllMocks());

describe("/api/stats/searchEntries", () => {
  it("serves the counts the night's recount stored, in one read", async () => {
    fromDb.mockResolvedValue({
      parties: { PiS: 1507, PO: 1439 },
      categories: { "skarb-panstwa": 1656 },
    });

    expect(await call()).toEqual({
      counts: {
        parties: { PiS: 1507, PO: 1439 },
        categories: { "skarb-panstwa": 1656 },
      },
    });
    expect(fromDb).toHaveBeenCalledTimes(1);
  });

  it("serves none before the first recount, and the box keeps its order", async () => {
    fromDb.mockResolvedValue(null);

    expect(await call()).toEqual({ counts: null });
  });
});
