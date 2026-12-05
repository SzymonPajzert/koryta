import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../../server/api/stats/compute.post";
import { requireAdmin } from "../../../../server/utils/auth";

const { articles, edges, written, fetched } = vi.hoisted(() => {
  (globalThis as Record<string, unknown>).defineEventHandler = (fn: unknown) =>
    fn;
  return {
    /** The article nodes, by id, as fetchNodes answers for them. */
    articles: {} as Record<string, Record<string, unknown>>,
    edges: [] as Record<string, unknown>[],
    /** The stats documents written, by id. */
    written: new Map<string, Record<string, unknown>>(),
    /** Each read of the database. */
    fetched: vi.fn(),
  };
});

vi.mock("../../../../server/utils/auth", () => ({ requireAdmin: vi.fn() }));
vi.mock("~~/server/utils/fetch", () => ({
  fetchNodes: async () => {
    fetched("nodes");
    return articles;
  },
  fetchEdges: async () => {
    fetched("edges");
    return edges;
  },
}));

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({
    collection: () => ({ doc: (id: string) => ({ id }) }),
    batch: () => ({
      set: (ref: { id: string }, data: Record<string, unknown>) =>
        written.set(ref.id, data),
      commit: async () => {},
    }),
  }),
}));

const mention = (id: string, source: string, target: string) => ({
  id,
  source,
  target,
  type: "mentions",
});

const call = () => (handler as () => Promise<unknown>)();

describe("POST /api/stats/compute", () => {
  beforeEach(() => {
    for (const key of Object.keys(articles))
      Reflect.deleteProperty(articles, key);
    edges.length = 0;
    written.clear();
    fetched.mockClear();
    vi.mocked(requireAdmin).mockResolvedValue({ uid: "admin" } as never);
  });

  it("reads and writes nothing for anybody but an admin", async () => {
    vi.mocked(requireAdmin).mockRejectedValue(new Error("403"));

    await expect(call()).rejects.toThrow("403");

    expect(fetched).not.toHaveBeenCalled();
    expect(written.size).toBe(0);
  });

  it("counts the people of each source's domain, and no blog post", async () => {
    // A post's mentions are its group, drafts included: counted, they would
    // be listed under „koryta.pl” on /zrodla.
    articles.a1 = {
      type: "article",
      name: "Artykuł",
      sourceURL: "https://www.example.pl/a",
    };
    articles.post = {
      type: "article",
      name: "Wzór grupy",
      sourceURL: "https://koryta.pl/blog/wzor-grupy",
      blog: { slug: "wzor-grupy" },
    };
    edges.push(
      mention("m1", "a1", "person-1"),
      mention("m2", "post", "person-1"),
      mention("m3", "post", "person-2"),
    );

    expect(await call()).toEqual({ status: "success", computedDomains: 1 });
    expect([...written.keys()]).toEqual(["domain_articles_example_pl"]);
    expect(written.get("domain_articles_example_pl")).toMatchObject({
      articleCount: 1,
      people: ["person-1"],
    });
  });
});
