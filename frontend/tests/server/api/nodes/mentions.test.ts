import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../../server/api/nodes/[id]/mentions.get";

/** The double from `articles/relations.test.ts`: this is the same join read
 * from the other end, so it needs the same two tables. */
let edges: Record<string, Record<string, unknown>> = {};
let nodes: Record<string, Record<string, unknown>> = {};
let latest = false;

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(() => ({
    collection: vi.fn(() => ({
      // Refuses what the real `doc()` refuses, synchronously and before any
      // read: an id that is not a string, is empty, or has a `/` in it.
      doc: (id: unknown) => {
        if (typeof id !== "string" || id === "" || id.includes("/")) {
          throw new Error(`not a valid document id: ${String(id)}`);
        }
        return { id };
      },
    })),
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
globalThis.getRouterParam = vi.fn(() => "person-1");

const call = () =>
  handler({} as never) as unknown as Promise<{
    mentions: {
      nodeId: string;
      name: string | null;
      published: boolean;
      publishedDate: string | null;
    }[];
  }>;

const article = (name: string, extra: Record<string, unknown> = {}) => ({
  type: "article",
  name,
  published: true,
  sourceURL: `https://example.pl/${name}`,
  ...extra,
});

describe("GET /api/nodes/[id]/mentions", () => {
  beforeEach(() => {
    latest = false;
    globalThis.getRouterParam = vi.fn(() => "person-1");
    nodes = {
      "person-1": { type: "person", name: "Anna Nowak", published: true },
      "article-1": article("a"),
      "article-2": article("b"),
    };
    edges = {};
  });

  it("reads a mention the pipeline wrote, pointing person -> article", async () => {
    // `ingest/person.post.ts` writes them this way round and produced most of
    // the ones in the database.
    edges.m1 = {
      source: "person-1",
      target: "article-1",
      type: "mentions",
      published: true,
    };

    const { mentions } = await call();
    expect(mentions).toHaveLength(1);
    expect(mentions[0]).toMatchObject({ nodeId: "article-1", name: "a" });
  });

  it("reads one the app wrote, pointing article -> person", async () => {
    edges.m1 = {
      source: "article-1",
      target: "person-1",
      type: "mentions",
      published: true,
    };

    const { mentions } = await call();
    expect(mentions.map((m) => m.nodeId)).toEqual(["article-1"]);
  });

  it("shows one article once when both writers recorded it", async () => {
    edges.m1 = {
      source: "person-1",
      target: "article-1",
      type: "mentions",
      published: false,
    };
    edges.m2 = {
      source: "article-1",
      target: "person-1",
      type: "mentions",
      published: true,
    };
    latest = true;

    const { mentions } = await call();
    expect(mentions).toHaveLength(1);
    // The published copy is the one kept: it is what the public would be shown.
    expect(mentions[0]!.published).toBe(true);
  });

  it("hides a draft mention from the public and shows it to a reader", async () => {
    edges.m1 = {
      source: "article-1",
      target: "person-1",
      type: "mentions",
      published: false,
    };

    expect((await call()).mentions).toEqual([]);
    latest = true;
    expect((await call()).mentions).toHaveLength(1);
  });

  it("withholds a draft article even when the edge is live", async () => {
    nodes["article-1"] = article("a", { published: false });
    edges.m1 = {
      source: "article-1",
      target: "person-1",
      type: "mentions",
      published: true,
    };

    expect((await call()).mentions).toEqual([]);
  });

  it("leaves a draft blog post off the pages of its group, for everybody", async () => {
    // A live one is listed as any article is.
    const blog = { slug: "wzor-grupy" };
    nodes["article-1"] = article("a", { published: false, blog });
    nodes["article-2"] = article("b", { blog });
    const member = { target: "person-1", type: "mentions", published: true };
    edges.m1 = { ...member, source: "article-1" };
    edges.m2 = { ...member, source: "article-2" };

    const ids = async () => (await call()).mentions.map((m) => m.nodeId);
    expect(await ids()).toEqual(["article-2"]);
    latest = true;
    expect(await ids()).toEqual(["article-2"]);
  });

  it("ignores relations that are not mentions, and ends that are not articles", async () => {
    nodes["place-1"] = { type: "place", name: "Spółka", published: true };
    edges.e1 = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      published: true,
    };
    // A mentions edge the ingest paths have written pointing at a non-article.
    edges.e2 = {
      source: "person-1",
      target: "place-1",
      type: "mentions",
      published: true,
    };

    expect((await call()).mentions).toEqual([]);
  });

  it("leaves out a page that is no press article, for a signed-in reader too", async () => {
    nodes["article-1"] = article("a", {
      sourceURL: "https://bip.example.pl/oswiadczenie.pdf",
    });
    edges.m1 = {
      source: "person-1",
      target: "article-1",
      type: "mentions",
      published: true,
    };
    edges.m2 = { ...edges.m1, target: "article-2" };
    // Cited as a relation's source, too.
    edges.e1 = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      published: true,
      references: ["article-1"],
    };

    const ids = async () => (await call()).mentions.map((m) => m.nodeId);
    expect(await ids()).toEqual(["article-2"]);
    latest = true;
    expect(await ids()).toEqual(["article-2"]);
  });

  it("keeps an article stored without its address", async () => {
    nodes["article-1"] = article("a", { sourceURL: undefined });
    edges.m1 = {
      source: "person-1",
      target: "article-1",
      type: "mentions",
      published: true,
    };

    expect((await call()).mentions).toMatchObject([
      { nodeId: "article-1", sourceURL: null },
    ]);
  });

  it("skips a deleted edge", async () => {
    edges.m1 = {
      source: "person-1",
      target: "article-1",
      type: "mentions",
      published: true,
      deleted: true,
    };

    expect((await call()).mentions).toEqual([]);
  });

  it("says an article stored with an empty name, or none, has no name", async () => {
    nodes["article-1"] = article("", { sourceURL: "https://example.pl/a" });
    nodes["article-2"] = article("b");
    delete nodes["article-2"]!.name;
    for (const [i, id] of ["article-1", "article-2"].entries()) {
      edges[`m${i}`] = {
        source: "person-1",
        target: id,
        type: "mentions",
        published: true,
      };
    }

    const { mentions } = await call();
    expect(mentions.map((m) => m.name)).toEqual([null, null]);
  });

  describe("an article one of the node's relations cites", () => {
    beforeEach(() => {
      nodes["place-1"] = { type: "place", name: "Spółka", published: true };
    });

    const job = (extra: Record<string, unknown> = {}) => ({
      source: "person-1",
      target: "place-1",
      type: "employed",
      published: true,
      references: ["article-1"],
      ...extra,
    });

    it("counts as mentioning both ends of the relation", async () => {
      // An article that is the evidence for "A works at B" names A and B, even
      // where nobody recorded a `mentions` edge for either of them.
      edges.e1 = job();

      const fromPerson = await call();
      expect(fromPerson.mentions).toHaveLength(1);
      expect(fromPerson.mentions[0]).toMatchObject({
        nodeId: "article-1",
        name: "a",
        published: true,
      });

      globalThis.getRouterParam = vi.fn(() => "place-1");
      expect((await call()).mentions.map((m) => m.nodeId)).toEqual([
        "article-1",
      ]);
    });

    it("reads a list the sanitizer stored as a map", async () => {
      edges.e1 = job({ references: { 0: "article-1", 1: "article-2" } });

      expect((await call()).mentions.map((m) => m.nodeId).sort()).toEqual([
        "article-1",
        "article-2",
      ]);
    });

    it("is listed once when it also mentions the node", async () => {
      edges.m1 = {
        source: "article-1",
        target: "person-1",
        type: "mentions",
        published: true,
      };
      edges.e1 = job();
      edges.e2 = job({ target: "place-2" });

      expect((await call()).mentions.map((m) => m.nodeId)).toEqual([
        "article-1",
      ]);
    });

    it("follows the relation's publication, not only the article's", async () => {
      edges.e1 = job({ published: false });

      expect((await call()).mentions).toEqual([]);
      latest = true;
      const { mentions } = await call();
      expect(mentions).toHaveLength(1);
      expect(mentions[0]!.published).toBe(false);
    });

    it("withholds a draft article even when the relation is live", async () => {
      nodes["article-1"] = article("a", { published: false });
      edges.e1 = job();

      expect((await call()).mentions).toEqual([]);
    });

    it("skips a cited id that is not an article, or not there at all", async () => {
      edges.e1 = job({ references: ["place-1", "gone"] });

      expect((await call()).mentions).toEqual([]);
    });

    it("skips a deleted relation", async () => {
      edges.e1 = job({ deleted: true });

      expect((await call()).mentions).toEqual([]);
    });

    it("gets past a cited id that could name no document", async () => {
      // `create.post.ts` asks only for a non-empty string, and older documents
      // hold whatever they were written with. One bad citation on one relation
      // must not take the node's whole list down with it.
      edges.m1 = {
        source: "article-2",
        target: "person-1",
        type: "mentions",
        published: true,
      };
      edges.e1 = job({ references: [42, "", "a/b", null, "article-1"] });

      expect((await call()).mentions.map((m) => m.nodeId).sort()).toEqual([
        "article-1",
        "article-2",
      ]);
    });
  });

  describe("an article stored as more than one node", () => {
    const mentioning = (articleId: string, published = true) => ({
      source: articleId,
      target: "person-1",
      type: "mentions",
      published,
    });

    it("is one card when the two share an address", async () => {
      // `normalizeUrl` calls these one page: `www.`, the trailing slash and
      // the fragment all go.
      nodes["article-1"] = article("Radni o spółce", {
        sourceURL: "https://www.example.pl/radni/",
      });
      nodes["article-2"] = article("Radni o spółce", {
        sourceURL: "https://example.pl/radni#komentarze",
      });
      edges.m1 = mentioning("article-1", false);
      edges.m2 = mentioning("article-2");
      latest = true;

      const { mentions } = await call();
      // The published one, as for one node named twice.
      expect(mentions.map((m) => m.nodeId)).toEqual(["article-2"]);
    });

    it("is one card for an article and a page of its comments", async () => {
      // Dariusz Bielski's page listed this one twice.
      const title =
        "Świnoujście - iswinoujscie.pl » Dariusz Bielski dziękuje wszystkim wyborcom, którzy oddali na niego swój głos";
      nodes["article-1"] = article(title, {
        sourceURL:
          "https://www.iswinoujscie.pl/artykuly/56911/?page=1#komentarz",
      });
      nodes["article-2"] = article(title, {
        sourceURL: "https://www.iswinoujscie.pl/artykuly/56911/",
      });
      edges.m1 = mentioning("article-1");
      edges.m2 = mentioning("article-2");

      const { mentions } = await call();
      // The article's own address, though the comments came first.
      expect(mentions.map((m) => m.nodeId)).toEqual(["article-2"]);
    });

    it("keeps two numbered pages apart that share a title", async () => {
      // Two pages of a list of news, not one article: neither is the
      // article's own address.
      nodes["article-1"] = article("Aktualności", {
        sourceURL: "https://gmina.pl/aktualnosci?page=2",
      });
      nodes["article-2"] = article("Aktualności", {
        sourceURL: "https://gmina.pl/aktualnosci?page=3",
      });
      edges.m1 = mentioning("article-1");
      edges.m2 = mentioning("article-2");

      expect((await call()).mentions).toHaveLength(2);
    });

    it("keeps pages apart that only share a title", async () => {
      nodes["article-1"] = article("Aktualności", {
        sourceURL: "https://gazeta.example.pl/aktualnosci",
      });
      nodes["article-2"] = article("Aktualności", {
        sourceURL: "https://gazeta.example.pl/artykul.php?id=1001",
      });
      nodes["article-3"] = article("Aktualności", {
        sourceURL: "https://gazeta.example.pl/artykul.php?id=1002",
      });
      for (const id of ["article-1", "article-2", "article-3"]) {
        edges[`m-${id}`] = mentioning(id);
      }

      expect((await call()).mentions).toHaveLength(3);
    });

    it("keeps pages a page number apart when their titles differ or are missing", async () => {
      // A site that numbers its pages with `page`.
      nodes["article-1"] = article("Sesja rady 12 maja", {
        sourceURL: "https://gmina.pl/index.php?page=12",
      });
      nodes["article-2"] = article("Sesja rady 13 maja", {
        sourceURL: "https://gmina.pl/index.php?page=13",
      });
      nodes["article-3"] = article("", {
        sourceURL: "https://gmina.pl/index.php?page=14",
      });
      nodes["article-4"] = article("", {
        sourceURL: "https://gmina.pl/index.php?page=15",
      });
      for (const id of ["article-1", "article-2", "article-3", "article-4"]) {
        edges[`m-${id}`] = mentioning(id);
      }

      expect((await call()).mentions).toHaveLength(4);
    });
  });

  it("puts the newest first and the undated last", async () => {
    nodes["article-1"] = article("a", {
      publishedDate: { toDate: () => new Date("2024-01-01") },
    });
    nodes["article-2"] = article("b", {
      // The shape the sanitizer used to leave behind, still in the database.
      publishedDate: { _seconds: Date.parse("2025-06-01") / 1000 },
    });
    nodes["article-3"] = article("c");
    for (const [i, id] of ["article-1", "article-2", "article-3"].entries()) {
      edges[`m${i}`] = {
        source: "person-1",
        target: id,
        type: "mentions",
        published: true,
      };
    }

    const { mentions } = await call();
    expect(mentions.map((m) => m.nodeId)).toEqual([
      "article-2",
      "article-1",
      "article-3",
    ]);
    expect(mentions[1]!.publishedDate).toBe("2024-01-01T00:00:00.000Z");
  });
});
