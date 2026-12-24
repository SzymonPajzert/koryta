import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../../server/api/articles/[id]/relations.get";

/** Every edge in the base, keyed by id. */
let edges: Record<string, Record<string, unknown>> = {};
/** Every node, keyed by id. */
let nodes: Record<string, Record<string, unknown>> = {};
let latest = false;

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(() => ({
    collection: vi.fn(() => ({ doc: (id: string) => ({ id }) })),
    getAll: async (...refs: { id: string }[]) =>
      refs.map((ref) => ({ id: ref.id, data: () => nodes[ref.id] })),
  })),
}));
vi.mock("firebase-admin/app", () => ({ getApp: vi.fn() }));
vi.mock("../../../../server/utils/handlers", () => ({
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  editorFreshCachedEventHandler: (fn: any) => fn,
  wantsLatest: () => latest,
}));
vi.mock("../../../../server/utils/edgePublication", () => ({
  fetchEdgesForNode: async (_db: unknown, nodeId: string) =>
    Object.entries(edges)
      .filter(([, e]) => e.source === nodeId || e.target === nodeId)
      .map(([id, e]) => ({ id, ...e })),
}));

vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) => err;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
});
globalThis.getRouterParam = vi.fn(() => "article-1");

const call = () =>
  handler({} as never) as unknown as Promise<{
    topics: { nodeId: string; name: string | null; published: boolean }[];
    mentions: { nodeId: string; name: string | null; published: boolean }[];
  }>;

describe("GET /api/articles/[id]/relations", () => {
  beforeEach(() => {
    latest = false;
    nodes = {
      "person-1": { type: "person", name: "Anna Nowak", published: true },
      "person-2": { type: "person", name: "Bogdan Zyx", published: true },
      "topic-a": { type: "topic", name: "Sprawa", published: true },
    };
    edges = {};
  });

  it("reads a mention the pipeline wrote, which points at the article", async () => {
    // `ingest/person.post.ts` writes person -> article and produced most of
    // them. Reading only outgoing edges left the section showing a fraction of
    // what the pipeline had found.
    edges.m1 = {
      source: "person-1",
      target: "article-1",
      type: "mentions",
      published: true,
    };

    const { mentions } = await call();
    expect(mentions).toMatchObject([
      { nodeId: "person-1", name: "Anna Nowak" },
    ]);
  });

  it("reads a mention the article page wrote, which points away from it", async () => {
    edges.m1 = {
      source: "article-1",
      target: "person-1",
      type: "mentions",
      published: true,
    };

    const { mentions } = await call();
    expect(mentions).toMatchObject([{ nodeId: "person-1" }]);
  });

  it("draws one chip when both writers recorded the same person", async () => {
    edges.m1 = {
      source: "person-1",
      target: "article-1",
      type: "mentions",
      published: true,
    };
    edges.m2 = {
      source: "article-1",
      target: "person-1",
      type: "mentions",
      published: false,
    };

    latest = true;
    const { mentions } = await call();
    // And it is the published one that is kept: it is what the public would be
    // shown, so it is what decides whether the chip reads as a draft.
    expect(mentions).toMatchObject([{ nodeId: "person-1", published: true }]);
  });

  it("keeps a tag only in the direction it is stored", async () => {
    edges.t1 = {
      source: "article-1",
      target: "topic-a",
      type: "tagged",
      published: true,
    };
    // A topic pointing at the article is not a thing anything writes, and
    // reading it would put the article itself on the far end.
    edges.t2 = {
      source: "topic-a",
      target: "article-1",
      type: "tagged",
      published: true,
    };

    const { topics } = await call();
    expect(topics).toHaveLength(1);
    expect(topics[0]).toMatchObject({ nodeId: "topic-a" });
  });

  it("hides an unapproved mention from the public", async () => {
    edges.m1 = {
      source: "article-1",
      target: "person-2",
      type: "mentions",
      published: false,
    };

    expect((await call()).mentions).toEqual([]);
    latest = true;
    expect((await call()).mentions).toMatchObject([{ nodeId: "person-2" }]);
  });

  it("shows a blog post's group once the post is live, and to nobody before", async () => {
    const post = { type: "article", name: "Wpis", blog: { slug: "wpis" } };
    edges.m1 = {
      source: "article-1",
      target: "person-1",
      type: "mentions",
      published: true,
    };
    latest = true;

    nodes["article-1"] = { ...post, published: false };
    expect(await call()).toEqual({ topics: [], mentions: [] });
    nodes["article-1"] = { ...post, published: true };
    expect((await call()).mentions).toMatchObject([{ nodeId: "person-1" }]);
  });

  it("names a draft post to nobody who asks about somebody it names", async () => {
    const post = { type: "article", name: "Wpis", blog: { slug: "wpis" } };
    vi.mocked(globalThis.getRouterParam).mockReturnValue("person-1");
    edges.m1 = {
      source: "post-1",
      target: "person-1",
      type: "mentions",
      published: true,
    };
    latest = true;

    nodes["post-1"] = { ...post, published: false };
    const before = await call();
    nodes["post-1"] = { ...post, published: true };
    const after = await call();
    vi.mocked(globalThis.getRouterParam).mockReturnValue("article-1");

    expect(before.mentions).toEqual([]);
    expect(after.mentions).toMatchObject([{ name: "Wpis" }]);
  });

  it("names nobody to the public whose page is not public", async () => {
    // Taking a page down leaves its relations as they were, so a published
    // mention of a removed person still names them.
    nodes["person-2"] = { ...nodes["person-2"], deleted: true };
    nodes["topic-a"] = { ...nodes["topic-a"], published: false };
    const live = { source: "article-1", published: true };
    edges = {
      m1: { ...live, target: "person-1", type: "mentions" },
      m2: { ...live, target: "person-2", type: "mentions" },
      m3: { ...live, target: "nobody", type: "mentions" },
      t1: { ...live, target: "topic-a", type: "tagged" },
    };

    const shown = await call();
    expect(shown.mentions.map((mention) => mention.name)).toEqual([
      "Anna Nowak",
    ]);
    expect(shown.topics).toEqual([]);

    // Signed in, the drafts are back, and the removed person is not.
    latest = true;
    const draft = await call();
    expect(draft.mentions.map((mention) => mention.nodeId)).toEqual([
      "nobody",
      "person-1",
    ]);
    expect(draft.topics).toMatchObject([{ name: "Sprawa" }]);
  });
});
