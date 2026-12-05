import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import {
  blogPostNodeBySlug,
  blogPostNodeSummary,
  blogPostNodes,
} from "../../../server/utils/blogNodes";

const { logger } = vi.hoisted(() => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
}));

vi.mock("firebase-functions/logger", () => ({ logger }));

type Doc = Record<string, unknown>;

/** `nodes` as the two reads query it, with every query written down. */
function fakeNodes(nodes: Record<string, Doc>) {
  const queries: { query: string; fields?: string[] }[] = [];
  const snapshot = (entries: [string, Doc][]) => ({
    docs: entries.map(([id, data]) => ({ id, data: () => data })),
  });
  const blogOf = (data: Doc) => (data.blog ?? {}) as Doc;
  const db = {
    collection: (name: string) => {
      if (name !== "nodes") throw new Error(`read of ${name}`);
      return {
        orderBy: (field: string, direction: string) => ({
          select: (...fields: string[]) => ({
            get: async () => {
              queries.push({ query: `orderBy ${field} ${direction}`, fields });
              // A document without the field is not in the index.
              const dated = Object.entries(nodes)
                .filter(([, data]) => blogOf(data).date !== undefined)
                .sort(([, a], [, b]) =>
                  String(blogOf(b).date).localeCompare(String(blogOf(a).date)),
                );
              return snapshot(
                dated.map(([id, data]) => [
                  id,
                  Object.fromEntries(
                    Object.entries(data).filter(([key]) =>
                      fields.includes(key),
                    ),
                  ),
                ]),
              );
            },
          }),
        }),
        where: (field: string, op: string, value: unknown) => ({
          limit: (count: number) => ({
            get: async () => {
              queries.push({ query: `where ${field} ${op} ${String(value)}` });
              return snapshot(
                Object.entries(nodes)
                  .filter(([, data]) => blogOf(data).slug === value)
                  .slice(0, count),
              );
            },
          }),
        }),
      };
    },
  };
  return { db: db as unknown as Firestore, queries };
}

const blog = (fields: Doc = {}) => ({
  slug: "grupa-wzor",
  description: "Opis wpisu.",
  date: "2026-12-05",
  authors: ["Zespół Koryta.pl"],
  ...fields,
});

const postNode = (fields: Doc = {}, blogFields: Doc = {}): Doc => ({
  type: "article",
  name: "Wzór grupy",
  sourceURL: "https://koryta.pl/blog/grupa-wzor",
  content: "Tekst wpisu.\n",
  published: true,
  blog: blog(blogFields),
  ...fields,
});

beforeEach(() => {
  vi.clearAllMocks();
});

describe("blogPostNodeSummary", () => {
  it("lists a post node by its name and its blog map", () => {
    expect(
      blogPostNodeSummary({
        id: "p1",
        data: postNode(
          {},
          { tags: ["sejm"], image: "/social-card.png", readingMinutes: 4 },
        ) as never,
      }),
    ).toEqual({
      slug: "grupa-wzor",
      path: "/blog/grupa-wzor",
      title: "Wzór grupy",
      description: "Opis wpisu.",
      date: "2026-12-05",
      authors: ["Zespół Koryta.pl"],
      tags: ["sejm"],
      image: "/social-card.png",
      draft: false,
      readingMinutes: 4,
    });
  });

  it("states no reading time the node does not hold, and marks a draft", () => {
    expect(
      blogPostNodeSummary({
        id: "p1",
        data: postNode({ published: false }) as never,
      }),
    ).toMatchObject({ draft: true, readingMinutes: null });
  });

  it("reads authors and tags stored as maps", () => {
    const summary = blogPostNodeSummary({
      id: "p1",
      data: postNode(
        {},
        { authors: { "0": "Anna", "1": "Jan" }, tags: { "0": "sejm" } },
      ) as never,
    });

    expect(summary.authors).toEqual(["Anna", "Jan"]);
    expect(summary.tags).toEqual(["sejm"]);
  });
});

describe("blogPostNodes", () => {
  it("lists live post nodes, drafts too, newest first, without the markdown", async () => {
    const { db, queries } = fakeNodes({
      older: postNode({}, { slug: "starszy", date: "2026-11-01" }),
      draft: postNode(
        { published: false },
        { slug: "szkic", date: "2026-11-15" },
      ),
      newer: postNode({}, { slug: "nowszy", date: "2026-12-01" }),
      removed: postNode({ deleted: true }, { slug: "usuniety" }),
      plain: { type: "article", name: "Artykuł", published: true },
      person: {
        type: "person",
        name: "Anna Nowak",
        blog: blog({ slug: "nie-wpis" }),
      },
      unnamed: postNode({}, { slug: "" }),
    });

    const nodes = await blogPostNodes(db);

    expect(nodes.map((node) => node.id)).toEqual(["newer", "draft", "older"]);
    expect(queries).toEqual([
      { query: "orderBy blog.date desc", fields: expect.any(Array) },
    ]);
    expect(queries[0]!.fields).not.toContain("content");
    expect(nodes[0]!.data).not.toHaveProperty("content");
  });
});

describe("blogPostNodeBySlug", () => {
  it("reads the whole node holding the slug", async () => {
    const { db, queries } = fakeNodes({ p1: postNode() });

    const node = await blogPostNodeBySlug(db, "grupa-wzor");

    expect(node).toMatchObject({
      id: "p1",
      data: { content: "Tekst wpisu.\n" },
    });
    expect(queries).toEqual([{ query: "where blog.slug == grupa-wzor" }]);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("prefers the published node, then the lowest id, and says the slug is shared", async () => {
    const { db } = fakeNodes({
      c: postNode({ published: false }),
      b: postNode({ published: true }),
      a: postNode({ published: false }),
      gone: postNode({ deleted: true, published: true }),
    });

    expect((await blogPostNodeBySlug(db, "grupa-wzor"))?.id).toBe("b");
    expect(logger.warn).toHaveBeenCalledWith("[blog] post nodes share a slug", {
      slug: "grupa-wzor",
      ids: ["b", "a", "c"],
    });
  });

  it("takes the lowest id among drafts", async () => {
    const { db } = fakeNodes({
      b: postNode({ published: false }),
      a: postNode({ published: false }),
    });

    expect((await blogPostNodeBySlug(db, "grupa-wzor"))?.id).toBe("a");
  });

  it("finds nothing where only a removed post or a person holds the slug", async () => {
    const { db } = fakeNodes({
      gone: postNode({ deleted: true }),
      person: { type: "person", name: "Anna Nowak", blog: blog() },
    });

    expect(await blogPostNodeBySlug(db, "grupa-wzor")).toBeNull();
  });
});
