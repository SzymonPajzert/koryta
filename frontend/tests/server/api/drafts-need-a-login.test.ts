import { describe, it, expect, vi, beforeEach } from "vitest";
import revisionById from "../../../server/api/revisions/[id].get";
import revisionsByNode from "../../../server/api/revisions/byNode.get";
import nodesWithRevisions from "../../../server/api/nodes/revisions.get";

/** Whether Firestore was reached at all, and what the routes said about
 * caching. Hoisted with the nitro globals the routes reach for unimported. */
const state = vi.hoisted(() => {
  const state = {
    reads: 0,
    cacheControl: undefined as string | undefined,
    /** What every query and every read by id answers with. */
    docs: [] as { id: string; data: () => Record<string, unknown> }[],
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) => err;
  // server/utils/fetch.ts, which /api/nodes/revisions pages through, wraps
  // one at module load.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedFunction = (fn: any) => fn;
  globalThis.getRouterParam = (() => "rev-1") as never;
  globalThis.getQuery = (() => ({ nodeId: "person-1" })) as never;
  globalThis.getValidatedQuery = (async (
    _event: unknown,
    parse: (q: unknown) => unknown,
  ) => parse({})) as never;
  return state;
});

/** A Firestore that answers every query with `state.docs`, nothing unless a
 * test says so, and counts the asking. */
function fakeQuery(): unknown {
  const query = {
    where: () => query,
    orderBy: () => query,
    limit: () => query,
    offset: () => query,
    count: () => ({ get: async () => ({ data: () => ({ count: 0 }) }) }),
    get: async () => {
      state.reads += 1;
      const { docs } = state;
      return { docs, empty: docs.length === 0, size: docs.length };
    },
    doc: () => ({
      get: async () => {
        state.reads += 1;
        const [doc] = state.docs;
        return {
          exists: !!doc,
          data: () => doc?.data(),
          get: (field: string) => doc?.data()[field],
        };
      },
    }),
  };
  return query;
}

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({ collection: () => fakeQuery() }),
  Timestamp: { now: () => "now" },
  FieldValue: { delete: () => "DELETED" },
}));
vi.mock("firebase-admin/app", () => ({ getApp: () => ({}) }));
// `getUser` as it behaves: a bearer header is a reader, no header is a 401.
vi.mock("../../../server/utils/auth", () => ({
  getUser: async (event: { headers?: Record<string, string> }) => {
    if (!event.headers?.authorization) {
      throw { statusCode: 401, message: "brak tokenu" };
    }
    return {
      uid: "reader",
      admin: event.headers.authorization === "Bearer admin",
    };
  },
}));
vi.mock("h3", async (importOriginal) => ({
  ...(await importOriginal<typeof import("h3")>()),
  defineEventHandler: (fn: unknown) => fn,
  getValidatedQuery: async (_event: unknown, parse: (q: unknown) => unknown) =>
    parse({}),
  setResponseHeader: (_event: unknown, name: string, value: string) => {
    if (name === "Cache-Control") state.cacheControl = value;
  },
}));

/** Every route that hands out drafts or revisions whole, by the url it is
 * served at. */
const routes = {
  "/api/revisions/[id]": revisionById,
  "/api/revisions/byNode": revisionsByNode,
  "/api/nodes/revisions": nodesWithRevisions,
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const call = (route: any, signedIn: boolean, token = "token") =>
  route({
    headers: signedIn ? { authorization: `Bearer ${token}` } : {},
    context: {},
  });

beforeEach(() => {
  state.reads = 0;
  state.cacheControl = undefined;
  state.docs = [];
});

describe("a draft blog post", () => {
  beforeEach(() => {
    state.docs = [
      {
        id: "post-1",
        // Read as the page and as its revision alike.
        data: () => ({
          node_id: "post-1",
          type: "article",
          name: "Wzór grupy",
          content: "Tajny szkic.",
          blog: { slug: "wzor-grupy" },
          published: false,
        }),
      },
    ];
  });

  it("is not among the pages with revisions", async () => {
    expect((await call(nodesWithRevisions, true)).nodes).toEqual({});
  });

  it("shows its revisions to an admin alone", async () => {
    for (const route of [revisionsByNode, revisionById]) {
      await expect(call(route, true)).rejects.toMatchObject({
        statusCode: 404,
      });
      expect(JSON.stringify(await call(route, true, "admin"))).toContain(
        "Tajny szkic.",
      );
    }
  });
});

describe.each(Object.entries(routes))("%s", (_url, route) => {
  it("refuses a logged out caller before reading anything", async () => {
    // /api/revisions/byNode answered a curl with no token on production on
    // 2026-10-01 and again on 2026-10-14, every revision's parties included,
    // and none of the others read a token at all.
    await expect(call(route, false)).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(state.reads).toBe(0);
  });

  it("answers a signed in reader, and lets nothing keep the answer", async () => {
    // A missing revision is a 404 from /api/revisions/[id]; whatever the
    // answer, it was reached past the login and not stored on the way out.
    await call(route, true).catch((error: { statusCode?: number }) => {
      expect(error.statusCode).toBe(404);
    });
    expect(state.reads).toBeGreaterThan(0);
    expect(state.cacheControl).toMatch(/no-store/);
  });
});
