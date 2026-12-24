import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../server/api/stats/progress.get";
import { buildStructuralFilterOps } from "../../../server/utils/nodeFilters";

vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>;
  const passThrough = (fn: unknown) => fn;
  globals.defineCachedFunction = passThrough;
  globals.defineCachedEventHandler = passThrough;
  globals.defineEventHandler = passThrough;
  globals.setResponseHeader = () => {};
  globals.createError = (error: unknown) => error;
  globals.getValidatedQuery = async (
    event: { query: unknown },
    parser: (q: unknown) => unknown,
  ) => parser(event.query);
});

vi.mock("h3", async (importOriginal) => ({
  ...(await importOriginal<typeof import("h3")>()),
  getQuery: (event: { query: Record<string, unknown> }) => event.query,
}));
// The token check standing in for Firebase: a token is a reader.
vi.mock("~~/server/utils/auth", () => ({
  getOptionalUser: async (event: { token?: string }) =>
    event.token ? { uid: "reader" } : null,
}));

// Whatever is asked, the type op alone, which is the path that counts.
vi.mock("~~/server/utils/nodeFilters", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~~/server/utils/nodeFilters")>()),
  buildStructuralFilterOps: vi.fn(async () => ({
    ops: [{}],
    fields: [],
    empty: false,
  })),
}));
vi.mock("~~/server/utils/nodeScan", () => ({
  readMatching: async () => {
    throw new Error("the counted path does not scan");
  },
}));
vi.mock("firebase-functions/logger", () => ({ logger: { warn: () => {} } }));

/** A query as strict as the SDK is when it resumes a read that broke off: it
 * restarts after the last document it got, ordered by every field the query
 * filters with an inequality, and that document carries only what was
 * selected. A field missing from it throws, as the SDK does. */
type Where = [field: string, op: string, value: unknown];
function query(wheres: Where[] = [], selected?: string[]) {
  return {
    where: (field: string, op: string, value: unknown) =>
      query([...wheres, [field, op, value]], selected),
    select: (...fields: string[]) => query(wheres, fields),
    count: () => ({ get: async () => ({ data: () => ({ count: 7 }) }) }),
    get: async () => {
      for (const [field, op] of wheres) {
        if (op !== "==" && selected && !selected.includes(field)) {
          throw new Error(
            `Field "${field}" is missing in the provided DocumentSnapshot.`,
          );
        }
      }
      return {
        docs: [{ get: (path: string) => path === "stats.isApproved" }],
      };
    },
  };
}

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({ collection: () => query() }),
}));

const ask = (query: Record<string, string>, token?: string) =>
  (handler as unknown as (event: unknown) => Promise<unknown>)({
    query,
    token,
    context: {},
  });

beforeEach(() => vi.mocked(buildStructuralFilterOps).mockClear());

describe("GET /api/stats/progress", () => {
  it("selects what a broken read of the people with notes resumes from", async () => {
    expect(await ask({})).toMatchObject({ total: 7, withNotes: 1 });
  });

  // With one unpublished person on a company's board, the count behind these
  // two says which party is on record for them.
  const filters = { place: "firm", parties: "PSL" };

  it("counts nothing behind a filter for a logged out reader", async () => {
    for (const query of [
      filters,
      { ...filters, latest: "true" },
      { election: "parliament-2023" },
    ]) {
      await expect(ask(query)).rejects.toMatchObject({ statusCode: 401 });
    }
    expect(buildStructuralFilterOps).not.toHaveBeenCalled();
  });

  it("counts behind a filter for a signed-in one", async () => {
    const stats = await ask({ ...filters, latest: "true" }, "token");

    expect(stats).toMatchObject({ total: 7 });
    expect(buildStructuralFilterOps).toHaveBeenCalledWith(
      expect.anything(),
      { ...filters, type: "person" },
      "all",
    );
  });
});
