import { describe, it, expect, vi, beforeEach } from "vitest";
import { fetchNodes } from "../../../server/utils/fetch";

const { cached, asked, stored } = vi.hoisted(() => {
  const cached: { getKey?: (path: string, options?: object) => string } = {};
  (globalThis as Record<string, unknown>).defineCachedFunction = (
    fn: unknown,
    options: object,
  ) => {
    Object.assign(cached, options);
    return fn;
  };
  return {
    cached,
    asked: [] as unknown[][],
    stored: {} as Record<string, Record<string, unknown>>,
  };
});

vi.mock("firebase-admin/firestore", () => {
  const query = (held: [string, Record<string, unknown>][]) => ({
    where: (field: string, op: string, value: unknown) => {
      asked.push([field, op, value]);
      return query(held.filter(([, data]) => data[field] === value));
    },
    get: async () => ({
      docs: held.map(([id, data]) => ({ id, data: () => ({ ...data }) })),
    }),
  });
  return {
    getFirestore: () => ({ collection: () => query(Object.entries(stored)) }),
    Filter: {},
  };
});

beforeEach(() => {
  asked.length = 0;
  Object.assign(stored, {
    live: { type: "person", name: "Jan Kowalski", published: true },
    draft: { type: "person", name: "Szkic", published: false },
    old: { type: "person", name: "Bez pola" },
    gone: { type: "person", name: "Usunięty", published: true, deleted: true },
    firm: { type: "place", name: "Orlen", published: true },
  });
});

describe("fetchNodes", () => {
  it("asks the database for the public pages alone, so no draft is read", async () => {
    const pages = await fetchNodes("person", { publicOnly: true });
    expect(Object.keys(pages)).toEqual(["live"]);
    expect(asked).toEqual([
      ["type", "==", "person"],
      ["published", "==", true],
    ]);
  });

  it("reads drafts too unless told not to, and keeps the two apart in the cache", async () => {
    expect(Object.keys(await fetchNodes("person"))).toEqual([
      "live",
      "draft",
      "old",
    ]);
    const key = cached.getKey!;
    expect(key("person", { publicOnly: true })).not.toBe(key("person"));
  });
});
