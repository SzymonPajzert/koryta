import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../server/api/stats/searchEntries.get";

const { mockDocGet, mockDoc } = vi.hoisted(() => {
  // The handler is wrapped in nitro's cache; here it runs straight through.
  (globalThis as Record<string, unknown>).defineCachedEventHandler = (
    fn: unknown,
  ) => fn;
  return { mockDocGet: vi.fn(), mockDoc: vi.fn() };
});

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({
    collection: (name: string) => ({
      doc: (id: string) => {
        mockDoc(name, id);
        return { get: mockDocGet };
      },
    }),
  }),
}));

const call = () =>
  (handler as unknown as (event: unknown) => Promise<unknown>)({});

beforeEach(() => vi.clearAllMocks());

describe("/api/stats/searchEntries", () => {
  it("serves the counts the night's recount stored, in one read", async () => {
    mockDocGet.mockResolvedValue({
      data: () => ({
        type: "search_entry_people",
        parties: { PiS: 1507, PO: 1439 },
        categories: { "skarb-panstwa": 1656 },
        computedAt: "2026-11-29T03:00:00.000Z",
      }),
    });

    expect(await call()).toEqual({
      counts: {
        parties: { PiS: 1507, PO: 1439 },
        categories: { "skarb-panstwa": 1656 },
      },
    });
    expect(mockDoc).toHaveBeenCalledWith("stats", "search_entry_people");
    expect(mockDoc).toHaveBeenCalledTimes(1);
  });

  it("serves none before the first recount, and the box keeps its order", async () => {
    mockDocGet.mockResolvedValue({ data: () => undefined });

    expect(await call()).toEqual({ counts: null });
  });
});
