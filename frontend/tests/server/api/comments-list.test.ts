import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../server/api/comments/list.get";

const { wheres, docs, getUser } = vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>;
  globals.defineEventHandler = (fn: unknown) => fn;

  return {
    wheres: [] as unknown[][],
    docs: [] as { id: string; data: () => Record<string, unknown> }[],
    getUser: vi.fn(async () => ({ uid: "reader" })),
  };
});

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({
    collection: () => {
      const query: Record<string, unknown> = {
        where: (...args: unknown[]) => {
          wheres.push(args);
          return query;
        },
        limit: () => query,
        get: async () => ({ docs }),
      };
      return query;
    },
  }),
}));
vi.mock("firebase-admin/app", () => ({ getApp: vi.fn() }));
vi.mock("~~/server/utils/auth", () => ({ getUser }));

let query: Record<string, string> = {};
(globalThis as Record<string, unknown>).getQuery = () => query;

const setHeader = vi.fn();
const call = () =>
  (handler as unknown as (event: unknown) => Promise<{ id: string }[]>)({
    node: { res: { setHeader } },
  });

const comment = (id: string, createdAt: string) => ({
  id,
  data: () => ({ content: id, nodeId: "person-1", createdAt }),
});

beforeEach(() => {
  wheres.length = 0;
  docs.length = 0;
  query = {};
  setHeader.mockClear();
});

describe("/api/comments/list", () => {
  it("answers nobody who is not signed in, and reads nothing for them", async () => {
    getUser.mockRejectedValueOnce({ statusCode: 401 });
    query = { onlyLeads: "true" };

    await expect(call()).rejects.toMatchObject({ statusCode: 401 });
    expect(wheres).toEqual([]);
  });

  it("lists one page's comments, oldest first, from no cache", async () => {
    // „Dodałem testowy komentarz, ale nie jest widoczny”: the list was held for
    // six hours, for the comment's author too.
    query = { nodeId: "person-1" };
    docs.push(
      comment("later", "2026-09-18T11:42:10Z"),
      comment("earlier", "2026-09-01T08:00:00Z"),
    );

    const comments = await call();

    expect(wheres).toEqual([["nodeId", "==", "person-1"]]);
    expect(comments.map((each) => each.id)).toEqual(["earlier", "later"]);
    expect(setHeader).toHaveBeenCalledWith(
      "Cache-Control",
      "private, no-store",
    );
  });
});
