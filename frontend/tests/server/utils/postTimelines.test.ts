import { beforeEach, describe, expect, it, vi } from "vitest";
import { postTimelines } from "../../../server/utils/postTimelines";

const { logger } = vi.hoisted(() => {
  // Computed once a day behind nitro's cache; here the function itself runs.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedFunction = ((fn: any) => fn) as any;
  return { logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() } };
});
vi.mock("firebase-functions/logger", () => ({ logger }));
vi.mock("firebase-admin/app", () => ({ getApp: vi.fn() }));
vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => db,
  FieldPath: { documentId: () => "__name__" },
}));

type Row = Record<string, unknown>;
type Post = Row & { id: string; start_date: string };

let nodes: Record<string, Row> = {};
/** The published employments, in the order of the index: newest start first,
 * then by id, both going down. */
let posts: Post[] = [];
/** What each read of nodes asked for. */
let fieldMasks: (string[] | undefined)[] = [];

const snapshot = (rows: (Row & { id: string })[]) => ({
  docs: rows.map(({ id, ...data }) => ({ id, data: () => data })),
  size: rows.length,
  empty: rows.length === 0,
});

/** One page of `posts`, after the cursor and up to the limit. */
function postQuery() {
  let after: [string, string] | null = null;
  let limit = Infinity;
  const query = {
    where: () => query,
    orderBy: () => query,
    limit: (count: number) => ((limit = count), query),
    startAfter: (date: string, id: string) => ((after = [date, id]), query),
    get: async () => {
      const from = after
        ? posts.findIndex(
            (post) =>
              post.start_date < after![0] ||
              (post.start_date === after![0] && post.id < after![1]),
          )
        : 0;
      return snapshot(from < 0 ? [] : posts.slice(from, from + limit));
    },
  };
  return query;
}

const db = {
  collection: (name: string) =>
    name === "edges"
      ? postQuery()
      : {
          doc: (id: string) => ({ id }),
          // The regions, which say where a company sits: none here.
          where: () => ({ select: () => ({ get: async () => snapshot([]) }) }),
        },
  getAll: async (...args: unknown[]) => {
    const { fieldMask } = args.at(-1) as { fieldMask?: string[] };
    fieldMasks.push(fieldMask);
    const refs = (fieldMask ? args.slice(0, -1) : args) as { id: string }[];
    return refs.map(({ id }) => ({
      id,
      exists: id in nodes,
      data: () => nodes[id],
    }));
  },
};

const post = (id: string, start_date: string, source: string): Post => ({
  id,
  source,
  target: "orlen",
  type: "employed",
  published: true,
  start_date,
});

beforeEach(() => {
  logger.warn.mockClear();
  fieldMasks = [];
  nodes = {
    anna: { name: "Anna Nowak", type: "person", published: true },
    draft: { name: "Ktoś Nowy", type: "person", published: false },
    orlen: { name: "Orlen", type: "place", published: true },
  };
  nodes.anna!.parties = ["PiS"];
});

describe("postTimelines", () => {
  it("counts the oldest posts too, however many are newer", async () => {
    posts = [
      ...Array.from({ length: 20_600 }, (_, i) =>
        post(
          `newer${String(20_600 - i).padStart(5, "0")}`,
          "2020-01-01",
          "draft",
        ),
      ),
      post("first", "2001-09-09", "anna"),
    ];

    const { home } = await postTimelines("2026-09-09");

    expect(home.posts).toBe(1);
    expect(home.months[0]).toBe("2001-09");
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("leaves the heavy fields of a page behind", async () => {
    posts = [post("first", "2001-09-09", "anna")];

    await postTimelines("2026-09-09");

    expect(fieldMasks).toHaveLength(1);
    expect(fieldMasks[0]).toEqual(expect.arrayContaining(["type", "parties"]));
    expect(fieldMasks[0]).not.toContain("stats");
    expect(fieldMasks[0]).not.toContain("activity");
  });
});
