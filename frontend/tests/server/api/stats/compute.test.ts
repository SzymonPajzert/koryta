import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../../server/api/stats/compute.post";
import { requireAdmin } from "../../../../server/utils/auth";
import { fetchEdges, fetchNodes } from "../../../../server/utils/fetch";

vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
});

vi.mock("../../../../server/utils/auth", () => ({ requireAdmin: vi.fn() }));
vi.mock("../../../../server/utils/fetch", () => ({
  fetchNodes: vi.fn(async () => ({
    a1: { type: "article", sourceURL: "https://www.example.pl/tekst" },
  })),
  fetchEdges: vi.fn(async () => []),
}));

const batchSet = vi.fn();
vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({
    collection: () => ({ doc: (id: string) => ({ id }) }),
    batch: () => ({ set: batchSet, commit: vi.fn(async () => {}) }),
  }),
}));

const call = () => handler({} as never);

beforeEach(() => {
  vi.clearAllMocks();
});

describe("POST /api/stats/compute", () => {
  it("reads and writes nothing for anybody but an admin", async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error("403"));

    await expect(call()).rejects.toThrow("403");

    expect(fetchNodes).not.toHaveBeenCalled();
    expect(fetchEdges).not.toHaveBeenCalled();
    expect(batchSet).not.toHaveBeenCalled();
  });

  it("counts the sources for an admin", async () => {
    vi.mocked(requireAdmin).mockResolvedValue({ uid: "admin" } as never);

    await call();

    expect(batchSet).toHaveBeenCalledWith(
      { id: "domain_articles_example_pl" },
      expect.objectContaining({ id: "example.pl", articleCount: 1 }),
    );
  });
});
