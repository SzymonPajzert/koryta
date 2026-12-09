import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import handlerModule from "../../../../server/api/nodes/index.get";

/** A signed-in reader's list put together in memory - the people tied to more
 * companies than one query takes, as a sector's are - is kept for a minute as
 * ids and sort fields, and each page of it is read by id. */
type Clause = { field: string; op: string; value: unknown };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Data = Record<string, any>;

const { db, store, reads, companies } = vi.hoisted(() => {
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

  const getPath = (data: unknown, path: string): unknown =>
    path
      .split(".")
      .reduce<unknown>((o, k) => (o as Data | undefined)?.[k], data);

  // More than one array-contains-any takes, so the list is read in chunks.
  const companies = Array.from({ length: 35 }, (_, i) => `company${i}`);
  const store = new Map<string, Data>();
  /** Person queries run, and people read by id. */
  const reads = { queries: 0, byId: [] as string[] };

  function query(clauses: Clause[]): unknown {
    const matching = () =>
      [...store.entries()]
        .filter(([id, data]) =>
          clauses.every((c) => {
            const value = c.field === "__name__" ? id : getPath(data, c.field);
            if (c.op === "==") return value === c.value;
            if (c.op === "array-contains-any") {
              return (
                Array.isArray(value) &&
                value.some((v) => (c.value as unknown[]).includes(v))
              );
            }
            throw new Error(`the fake does not know ${c.op}`);
          }),
        )
        .sort(([a], [b]) => (a < b ? -1 : 1));
    const q = {
      where: (field: string, op: string, value: unknown) =>
        query([...clauses, { field, op, value }]),
      orderBy: () => q,
      offset: () => q,
      limit: () => q,
      select: () => q,
      doc: (id: string) => ({ id }),
      count: () => ({
        get: async () => ({ data: () => ({ count: matching().length }) }),
      }),
      get: async () => {
        if (clauses.some((c) => c.value === "person")) reads.queries++;
        return {
          docs: matching().map(([id, data]) => ({
            id,
            data: () => structuredClone(data),
          })),
        };
      },
    };
    return q;
  }

  return {
    db: {
      collection: () => query([]),
      getAll: async (...args: unknown[]) =>
        args
          .filter((ref): ref is { id: string } =>
            Boolean((ref as { id?: string } | null)?.id),
          )
          .map((ref) => {
            const data = store.get(ref.id);
            if (data?.type === "person") reads.byId.push(ref.id);
            return {
              id: ref.id,
              exists: data !== undefined,
              data: () => (data ? structuredClone(data) : undefined),
            };
          }),
    },
    store,
    reads,
    companies,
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

async function list(query: Record<string, unknown>, signedIn = true) {
  // @ts-expect-error the default export may already be the handler
  const handler = handlerModule.default || handlerModule;
  return (await handler({
    query,
    headers: signedIn ? { authorization: "Bearer token" } : {},
    context: {},
  })) as Listed;
}

const ids = (listed: Listed) => Object.keys(listed.nodes);

/** A made-up person tied to one company. */
function person(
  name: string,
  company: string,
  interesting: number,
  published = false,
): Data {
  return {
    type: "person",
    name,
    parties: [],
    published,
    stats: {
      isApproved: published,
      votes: { interesting },
      edges: {
        all: { targetNodeIds: [company] },
        approved: { targetNodeIds: published ? [company] : [] },
      },
    },
  };
}

/** The companies' people, the most interesting first, two to a page. */
const byVotes = {
  type: "person",
  place: companies,
  limit: "2",
  page: "1",
  sortBy: "stats.votes.interesting",
  sortDesc: "true",
};

let clock = Date.UTC(2026, 11, 9);

describe("GET /api/nodes, a signed-in list read in memory", () => {
  beforeEach(() => {
    // An hour on for each test, so no list kept by the one before is served.
    vi.useFakeTimers({ toFake: ["Date"] });
    clock += 60 * 60 * 1000;
    vi.setSystemTime(clock);

    store.clear();
    store.set("anna", person("Anna Testowa", companies[0]!, 3, true));
    store.set("bartosz", person("Bartosz Przykładowy", companies[1]!, 5));
    store.set("celina", person("Celina Zmyślona", companies[31]!, 2));
    store.set("dawid", person("Dawid Wymyślony", companies[34]!, 4));
    store.set("ewa", person("Ewa Nieprawdziwa", "elsewhere", 9));
    reads.queries = 0;
    reads.byId = [];
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("reads the list once, then each page by id, in every order it offers", async () => {
    const first = await list(byVotes);
    expect(ids(first)).toEqual(["bartosz", "dawid"]);
    expect(first.total).toBe(4);
    // Two chunks of companies, and the page came with the list.
    expect(reads.queries).toBe(2);
    expect(reads.byId).toEqual([]);

    const second = await list({ ...byVotes, page: "2" });
    expect(ids(second)).toEqual(["anna", "celina"]);
    expect(second.total).toBe(4);
    expect(reads.byId).toEqual(["anna", "celina"]);

    const byName = await list({
      ...byVotes,
      sortBy: "name",
      sortDesc: "false",
    });
    expect(ids(byName)).toEqual(["anna", "bartosz"]);
    const leastFirst = await list({ ...byVotes, sortDesc: "false" });
    expect(ids(leastFirst)).toEqual(["celina", "anna"]);
    expect(reads.queries).toBe(2);
  });

  it("shows a vote or a publication made after the list was kept", async () => {
    await list(byVotes);

    const bartosz = store.get("bartosz")!;
    bartosz.published = true;
    bartosz.stats.isApproved = true;
    bartosz.stats.votes.interesting = 1;

    const page = await list(byVotes);
    // The row as it is now, where the kept list puts it.
    expect(ids(page)).toEqual(["bartosz", "dawid"]);
    expect(page.nodes.bartosz).toMatchObject({
      visibility: true,
      stats: { votes: { interesting: 1 } },
    });
    expect(reads.queries).toBe(2);
    expect(reads.byId).toEqual(["bartosz", "dawid"]);
  });

  it("leaves out a person merged away since the list was kept", async () => {
    await list(byVotes);
    store.get("bartosz")!.deleted = true;

    const page = await list(byVotes);
    expect(ids(page)).toEqual(["dawid"]);
    expect(page.total).toBe(4);
  });

  it("reads another list afresh", async () => {
    await list(byVotes);
    await list({ ...byVotes, place: companies.slice(1) });
    expect(reads.queries).toBe(4);

    await list({ ...byVotes, visibility: "private" });
    expect(reads.queries).toBe(6);
  });

  it("keeps a logged out reader's list apart", async () => {
    await list(byVotes);

    const guest = await list(byVotes, false);
    expect(reads.queries).toBe(4);
    // Published people only, and nothing of their drafts.
    expect(ids(guest)).toEqual(["anna"]);
    expect(guest.nodes.anna!.stats.edges).not.toHaveProperty("all");

    // Nor does the guest's list take the place of the signed-in one.
    expect(ids(await list(byVotes))).toEqual(["bartosz", "dawid"]);
    expect(reads.queries).toBe(4);
  });

  it("reads the list again after a minute", async () => {
    await list(byVotes);

    vi.setSystemTime(clock + 59 * 1000);
    await list(byVotes);
    expect(reads.queries).toBe(2);

    vi.setSystemTime(clock + 61 * 1000);
    await list(byVotes);
    expect(reads.queries).toBe(4);
  });

  it("reads afresh an order it keeps no field for, and a list asked whole", async () => {
    await list({ ...byVotes, sortBy: "elections" });
    await list({ ...byVotes, sortBy: "elections" });
    expect(reads.queries).toBe(4);

    await list({ ...byVotes, limit: undefined });
    await list({ ...byVotes, limit: undefined });
    expect(reads.queries).toBe(8);
  });
});
