import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import type { AutomaticStats } from "../../../server/api/stats/automatic.get";
import { emptyActivityCounts } from "../../../shared/activity";
import handler from "../../../server/api/stats/automatic.get";

const { cache, mockEnsure } = vi.hoisted(() => {
  const cache: { options?: Record<string, unknown> } = {};
  // The handler runs straight through, and the options it gave nitro's cache
  // are kept for the test that reads them.
  (globalThis as Record<string, unknown>).defineCachedEventHandler = (
    fn: unknown,
    options: Record<string, unknown>,
  ) => {
    cache.options = options;
    return fn;
  };
  return { cache, mockEnsure: vi.fn() };
});

vi.mock("firebase-admin/firestore", () => ({ getFirestore: () => ({}) }));

// Which days are read is what this suite is about; how a missing day is
// counted and stored is `activityRollup.test.ts`'s.
vi.mock("~~/server/utils/activityRollup", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~~/server/utils/activityRollup")>()),
  ensureDailyRollups: mockEnsure,
}));

/** A stored day on which the automation published `automatic` people. */
const day = (date: string, automatic: number) => ({
  date,
  totals: emptyActivityCounts(),
  contributors: {},
  truncated: [],
  automatic,
});

const call = () =>
  (handler as unknown as (event: unknown) => Promise<AutomaticStats>)({});

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-09T12:00:00.000Z"));
  mockEnsure.mockReset();
  mockEnsure.mockImplementation(async (_db: unknown, days: string[]) =>
    days.map((date, index) => day(date, index % 3)),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

describe("/api/stats/automatic", () => {
  it("sums the people published automatically over the last 30 settled days", async () => {
    const result = await call();

    // 0, 1, 2 over and over: ten of each in thirty days.
    expect(result).toEqual({
      automatic: 30,
      since: "2026-11-09",
      until: "2026-12-08",
    });
  });

  it("reads only stored days, never the one still running", async () => {
    await call();

    const [[, days]] = mockEnsure.mock.calls as [[unknown, string[]]];
    expect(days).toHaveLength(30);
    expect(days).not.toContain("2026-12-09");
  });

  it("is kept for an hour, by each instance and by the CDN", () => {
    // `swr` is what has nitro send `s-maxage`, the header Cloud CDN keeps a
    // copy by; without it the answer would go out with `max-age` only.
    expect(cache.options).toMatchObject({ maxAge: 3600, swr: true });
  });

  it("keeps one copy whatever the query string", () => {
    const getKey = cache.options?.getKey as (event: unknown) => string;
    expect(getKey({ path: "/api/stats/automatic?days=7" })).toBe(
      getKey({ path: "/api/stats/automatic" }),
    );
  });
});
