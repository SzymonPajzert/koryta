// The class `firebase-admin/firestore` re-exports, from its source: under the
// Nuxt environment the package itself comes without it.
import {
  Timestamp,
  type DocumentData,
  type Firestore,
} from "@google-cloud/firestore";
import { describe, expect, it, vi } from "vitest";
import {
  planArticle,
  restore,
  timeInMap,
} from "../../scripts/migrate/restore-article-dates";

vi.mock("firebase-admin/firestore", () => import("@google-cloud/firestore"));

const map = { _seconds: 1_788_267_847, _nanoseconds: 59_000_000 };

describe("timeInMap", () => {
  it("reads the time a map holds, to the nanosecond", () => {
    expect(timeInMap(map)).toEqual(new Timestamp(1_788_267_847, 59_000_000));
    expect(timeInMap({ _seconds: 1_788_267_847 })?.nanoseconds).toBe(0);
  });

  it.each([
    ["a time", new Timestamp(1, 0)],
    ["no date", undefined],
    ["an empty one", null],
    ["text", "2026-09-01"],
  ])("has nothing to do with %s", (_, value) => {
    expect(timeInMap(value)).toBeUndefined();
  });

  it.each([
    ["no seconds", {}],
    ["seconds in words", { _seconds: "1788267847" }],
    ["a time before the web", { _seconds: 0 }],
    ["a time to come", { _seconds: 4_000_000_000 }],
  ])("finds no time in a map with %s", (_, value) => {
    expect(timeInMap(value)).toBeNull();
  });
});

describe("planArticle", () => {
  it("gives a stored map its time back", () => {
    expect(planArticle({ publishedDate: map })).toEqual({
      date: new Timestamp(1_788_267_847, 59_000_000),
    });
  });

  it("passes over an article that has a time, or no date", () => {
    expect(planArticle({ publishedDate: new Timestamp(1, 0) })).toBeUndefined();
    expect(planArticle({})).toBeUndefined();
  });

  it.each([
    ["removed", { deleted: true }],
    ["merged", { merged_into: "inny" }],
    ["edited and not reviewed", { revisions: { has_unapproved: true } }],
    ["dated with an empty map", { publishedDate: {} }],
  ])("leaves one alone that is %s", (_, fields) => {
    expect(planArticle({ publishedDate: map, ...fields })).toHaveProperty(
      "left",
    );
  });
});

describe("restore", () => {
  const stored = new Map<string, DocumentData>();
  const refTo = (collection: string, id: string) => ({
    id,
    path: `${collection}/${id}`,
    parent: { id: collection },
    get: async () => ({ data: () => stored.get(`${collection}/${id}`) }),
  });
  let made = 0;
  /** Enough of Firestore for a run: what it reads, and a batch. */
  const db = {
    collection: (name: string) => ({
      doc: (id = `new-${++made}`) => refTo(name, id),
      where: () => ({
        get: async () => {
          const docs = [...stored]
            .filter(([path]) => path.startsWith(`${name}/`))
            .map(([path, data]) => {
              const ref = refTo(name, path.split("/")[1]!);
              return { id: ref.id, ref, data: () => data };
            });
          return { docs, size: docs.length };
        },
      }),
    }),
    batch: () => {
      const writes: (() => void)[] = [];
      const write = ({ path }: { path: string }, data: DocumentData) =>
        writes.push(() => stored.set(path, { ...stored.get(path), ...data }));
      return {
        set: write,
        update: write,
        commit: async () => writes.forEach((make) => make()),
      };
    },
  } as unknown as Firestore;
  const article = (name: string, revision: string) => ({
    type: "article",
    name,
    publishedDate: map,
    revision_id: refTo("revisions", revision),
    stats: { nodeGroupSize: 0, isApproved: true },
  });

  it("dates an article as it is by then, edited while the run goes", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "log").mockImplementation(() => {});
    stored.set("nodes/first", article("Pierwszy", "r1"));
    stored.set("nodes/second", article("Drugi", "r2"));

    await restore(db, ({ page }) => {
      if (page !== "first") return;
      stored.set("nodes/second", article("Drugi, poprawiony", "edit"));
    });

    const page = stored.get("nodes/second")!;
    expect(page.publishedDate).toBeInstanceOf(Timestamp);
    expect(stored.get(page.revision_id.path)).toMatchObject({
      status: "approved",
      data: { name: "Drugi, poprawiony", publishedDate: page.publishedDate },
    });
  });
});
