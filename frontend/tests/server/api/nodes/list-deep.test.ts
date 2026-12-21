import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import handlerModule from "../../../../server/api/nodes/index.get";

/** A page more than a thousand rows into a list is cut from the list's ids,
 * read once, instead of asked of Firestore with an offset: Firestore bills
 * every document an offset passes over. The fake below bills reads the same
 * way, so each test can say what a page cost. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = Record<string, any>;

const { db, store, billed } = vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedFunction = (fn: any) => fn;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedEventHandler = (fn: any) => fn;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
  globalThis.setResponseHeader = (() => {}) as never;
  globalThis.getValidatedQuery = (async (
    event: { query: unknown },
    parser: (q: unknown) => unknown,
  ) => parser(event.query)) as never;

  type Spec = {
    clauses: { field: string; value: unknown }[];
    order?: { field: string; dir: "asc" | "desc" };
    offset: number;
    limit?: number;
    keysOnly: boolean;
  };

  const getPath = (data: unknown, path: string): unknown =>
    path
      .split(".")
      .reduce<unknown>((o, k) => (o as Data | undefined)?.[k], data);

  const store = new Map<string, Data>();
  const billed = { reads: 0 };

  /** In id order, or in the order asked: a document without the field it is
   * ordered on is left out, as Firestore leaves it out, and ties stay in id
   * order. */
  function matching(spec: Spec): [string, Data][] {
    const rows = [...store.entries()]
      .filter(([id, data]) =>
        spec.clauses.every(
          (c) =>
            (c.field === "__name__" ? id : getPath(data, c.field)) === c.value,
        ),
      )
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const order = spec.order;
    if (!order) return rows;
    return rows
      .filter(([, data]) => getPath(data, order.field) !== undefined)
      .sort(([, a], [, b]) => {
        const x = getPath(a, order.field) as number;
        const y = getPath(b, order.field) as number;
        if (x === y) return 0;
        return (x > y ? 1 : -1) * (order.dir === "desc" ? -1 : 1);
      });
  }

  function query(spec: Spec): unknown {
    return {
      where: (field: string, op: string, value: unknown) => {
        if (op !== "==") throw new Error(`the fake does not know ${op}`);
        return query({ ...spec, clauses: [...spec.clauses, { field, value }] });
      },
      orderBy: (field: string, dir: "asc" | "desc" = "asc") =>
        query({ ...spec, order: { field, dir } }),
      offset: (offset: number) => query({ ...spec, offset }),
      limit: (limit: number) => query({ ...spec, limit }),
      select: (...fields: string[]) =>
        query({ ...spec, keysOnly: fields.length === 0 }),
      doc: (id: string) => ({ id }),
      count: () => ({
        get: async () => {
          const count = matching(spec).length;
          billed.reads += Math.max(1, Math.ceil(count / 1000));
          return { data: () => ({ count }) };
        },
      }),
      get: async () => {
        if (spec.order?.field === "unindexed") {
          throw Object.assign(new Error("The query requires an index."), {
            code: 9,
          });
        }
        const all = matching(spec);
        const end =
          spec.limit === undefined ? all.length : spec.offset + spec.limit;
        const docs = all.slice(spec.offset, end);
        // Each document the offset passes over, and each one returned.
        billed.reads += Math.min(spec.offset, all.length) + docs.length;
        return {
          docs: docs.map(([id, data]) => ({
            id,
            data: () => (spec.keysOnly ? {} : structuredClone(data)),
          })),
        };
      },
    };
  }

  return {
    db: {
      collection: () => query({ clauses: [], offset: 0, keysOnly: false }),
      getAll: async (...refs: { id: string }[]) => {
        billed.reads += refs.length;
        return refs.map((ref) => ({
          id: ref.id,
          exists: store.has(ref.id),
          data: () => structuredClone(store.get(ref.id)),
        }));
      },
    },
    store,
    billed,
  };
});

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => db,
  FieldPath: { documentId: () => "__name__" },
  Filter: { where: vi.fn(), or: vi.fn() },
}));
vi.mock("firebase-functions/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("../../../../server/utils/auth", () => ({
  getOptionalUser: async (event: { headers?: Record<string, string> }) =>
    event.headers?.authorization ? { uid: "editor" } : null,
  getUser: async (event: { headers?: Record<string, string> }) => {
    if (!event.headers?.authorization) throw { statusCode: 401 };
    return { uid: "editor" };
  },
}));
vi.mock("h3", async (importOriginal) => ({
  ...(await importOriginal<typeof import("h3")>()),
  getQuery: (event: { query?: Record<string, string> }) => event.query ?? {},
}));

type Listed = { nodes: Record<string, Data>; total: number };

/** The page, and the reads it was billed. */
async function list(query: Record<string, string>, signedIn = false) {
  // @ts-expect-error the default export may already be the handler
  const handler = handlerModule.default || handlerModule;
  const before = billed.reads;
  const listed = (await handler({
    query,
    headers: signedIn ? { authorization: "Bearer token" } : {},
    context: {},
  })) as Listed;
  return {
    ...listed,
    ids: Object.keys(listed.nodes),
    reads: billed.reads - before,
  };
}

const placeId = (i: number) => `place${String(i).padStart(5, "0")}`;

/** 2,500 published places and 300 drafts, in id order. Every seventh has no
 * notes count at all, and the counts repeat, so an order by them has ties. */
function seed() {
  store.clear();
  for (let i = 0; i < 2800; i++) {
    const notes = i % 7 === 0 ? {} : { notesCount: i % 13 };
    store.set(placeId(i), {
      type: "place",
      name: `Spółka ${i}`,
      stats: { isApproved: i < 2500, ...notes },
    });
  }
}

/** Ids of the published places from `from` up to `to`, in id order. */
const published = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => placeId(from + i));

const pageOf = (page: number) => ({
  type: "place",
  limit: "100",
  page: String(page),
});

let clock = Date.UTC(2026, 11, 21);

describe("GET /api/nodes, a page deep in a list", () => {
  beforeEach(() => {
    // An hour on for each test, so no list kept by the one before is served.
    vi.useFakeTimers({ toFake: ["Date"] });
    clock += 60 * 60 * 1000;
    vi.setSystemTime(clock);
    seed();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the list's ids once, then each deep page's rows by id", async () => {
    // Rows 900-999 are still asked with an offset: 1,000 documents billed.
    const shallow = await list(pageOf(10));
    expect(shallow.ids).toEqual(published(900, 1000));
    expect(shallow.reads).toBe(1000 + 3);

    const first = await list(pageOf(11));
    expect(first.ids).toEqual(published(1000, 1100));
    expect(first.total).toBe(2500);
    expect(first.reads).toBe(2500 + 100);

    for (let page = 12; page <= 25; page++) {
      const next = await list(pageOf(page));
      expect(next.ids).toEqual(published((page - 1) * 100, page * 100));
      expect(next.reads).toBe(100);
    }

    const pastTheEnd = await list(pageOf(26));
    expect(pastTheEnd.ids).toEqual([]);
    expect(pastTheEnd.total).toBe(2500);
    expect(pastTheEnd.reads).toBe(0);
  });

  it("goes on in the order the offset read gave, ties and gaps included", async () => {
    const byNotes = (page: number) => ({
      ...pageOf(page),
      sortBy: "notesCount",
      sortDesc: "true",
    });
    const expected = [...store.entries()]
      .filter(([, d]) => d.stats.isApproved && d.stats.notesCount !== undefined)
      .sort(([a, x], [b, y]) =>
        x.stats.notesCount === y.stats.notesCount
          ? a < b
            ? -1
            : 1
          : y.stats.notesCount - x.stats.notesCount,
      )
      .map(([id]) => id);

    const walked: string[] = [];
    let total = 0;
    for (let page = 1; page <= 22; page++) {
      const next = await list(byNotes(page));
      walked.push(...next.ids);
      total = next.total;
    }
    // Page 10 from the offset read, 11 on from the kept ids: no row twice,
    // none skipped where the one hands over to the other.
    expect(walked).toEqual(expected);
    expect(total).toBe(expected.length);
  });

  it("leaves off a row unpublished since the ids were kept, until they are read again", async () => {
    await list(pageOf(11));
    store.get(placeId(1050))!.stats.isApproved = false;

    const page = await list(pageOf(11));
    expect(page.ids).toEqual(
      published(1000, 1100).filter((id) => id !== placeId(1050)),
    );
    expect(page.total).toBe(2500);
    expect(page.reads).toBe(100);

    // Ten minutes on, the list is read again, and the page is whole.
    vi.setSystemTime(clock + 10 * 60 * 1000 + 1000);
    const later = await list(pageOf(11));
    expect(later.total).toBe(2499);
    expect(later.ids).toEqual(
      published(1000, 1101).filter((id) => id !== placeId(1050)),
    );
  });

  it("keeps a signed-in reader's ids apart, and for a minute", async () => {
    const signedIn = await list(pageOf(11), true);
    // Drafts included.
    expect(signedIn.total).toBe(2800);
    expect(signedIn.reads).toBe(2800 + 100);

    const guest = await list(pageOf(11));
    expect(guest.total).toBe(2500);
    expect(guest.reads).toBe(2500 + 100);

    vi.setSystemTime(clock + 59 * 1000);
    expect((await list(pageOf(12), true)).reads).toBe(100);

    vi.setSystemTime(clock + 61 * 1000);
    expect((await list(pageOf(12), true)).reads).toBe(2800 + 100);
    // The guest's ids are kept for ten minutes.
    expect((await list(pageOf(12))).reads).toBe(100);
  });

  it("puts a deep page together in memory when its query has no index", async () => {
    const page = await list({ ...pageOf(11), sortBy: "unindexed" });
    expect(page.ids).toEqual(published(1000, 1100));
    expect(page.total).toBe(2500);
  });
});
