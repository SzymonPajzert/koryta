import { describe, it, expect, vi } from "vitest";
import handler from "../../../server/api/stats/progress.get";

vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedFunction = (fn: any) => fn;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedEventHandler = (fn: any) => fn;
  globalThis.getValidatedQuery = (async (
    event: { query: unknown },
    parser: (q: unknown) => unknown,
  ) => parser(event.query)) as never;
});

// No filters: the type op alone, which is the path that counts.
vi.mock("~~/server/utils/nodeFilters", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~~/server/utils/nodeFilters")>()),
  buildStructuralFilterOps: async () => ({
    ops: [{}],
    fields: [],
    empty: false,
  }),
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

describe("GET /api/stats/progress", () => {
  it("selects what a broken read of the people with notes resumes from", async () => {
    const stats = await (handler as unknown as (event: unknown) => unknown)({
      query: {},
    });

    expect(stats).toMatchObject({ total: 7, withNotes: 1 });
  });
});
