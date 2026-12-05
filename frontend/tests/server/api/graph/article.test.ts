import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../../server/api/graph/article/[id].get";

const { nodes, drawn, reads } = vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>;
  globals.createError = (error: { message?: string }) =>
    Object.assign(new Error(error.message), error);
  globals.getRouterParam = (event: { id: string }) => event.id;
  return {
    nodes: {} as Record<string, Record<string, unknown>>,
    /** The articles each graph was drawn for. */
    drawn: [] as string[][],
    /** The field mask of each read of a node. */
    reads: [] as unknown[],
  };
});

// The cache is nitro's, and who reads drafts is tested with the helper.
vi.mock("~~/server/utils/handlers", () => ({
  editorFreshCachedEventHandler: (fn: unknown) => fn,
  wantsLatest: async () => false,
}));
vi.mock("~~/server/utils/articleGraph", () => ({
  graphForArticles: async (_db: unknown, ids: string[]) => {
    drawn.push(ids);
    return { nodes: {}, edges: [], nodeGroups: [] };
  },
}));
vi.mock("firebase-admin/app", () => ({ getApp: () => ({}) }));
vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({
    collection: () => ({ doc: (id: string) => ({ id }) }),
    getAll: async (ref: { id: string }, options: { fieldMask: string[] }) => {
      reads.push(options.fieldMask);
      return [{ id: ref.id, data: () => nodes[ref.id] }];
    },
  }),
}));

const draw = (id: string) =>
  (handler as unknown as (event: { id: string }) => Promise<unknown>)({ id });

describe("GET /api/graph/article/[id]", () => {
  beforeEach(() => {
    for (const key of Object.keys(nodes)) Reflect.deleteProperty(nodes, key);
    drawn.length = 0;
    reads.length = 0;
  });

  it("draws the people an article names", async () => {
    nodes.a1 = { type: "article", name: "Artykuł" };

    await draw("a1");

    expect(drawn).toEqual([["a1"]]);
  });

  it("answers 404 for a blog post, whose mentions are its group", async () => {
    // One hop out from every member would be the graph of everyone they know.
    nodes.post = {
      type: "article",
      name: "Wzór grupy",
      blog: { slug: "wzor-grupy" },
    };

    await expect(draw("post")).rejects.toMatchObject({ statusCode: 404 });
    expect(drawn).toEqual([]);
    // Without the markdown, which a post can hold a lot of.
    expect(reads).toEqual([["type", "blog.slug"]]);
  });
});
