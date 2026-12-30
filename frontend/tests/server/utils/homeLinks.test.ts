import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import {
  LONG_UP_DAYS,
  NEWEST_PEOPLE,
  PEOPLE_SHOWN,
  PLACES_SHOWN,
  homeLinks,
  idAtHour,
} from "../../../server/utils/homeLinks";

vi.mock("firebase-admin/firestore", () => ({
  FieldPath: { documentId: () => "__name__" },
  getFirestore: vi.fn(),
}));

type Doc = Record<string, unknown>;
type Snapshot = {
  id: string;
  data: () => Doc | undefined;
  get: (field: string) => unknown;
};

let nodes: Map<string, Doc>;
let audit: Doc[];
/** Documents each read handed back, by collection. */
let reads: { nodes: number; audit: number };

const snapshot = (id: string, data: Doc | undefined): Snapshot => ({
  id,
  data: () => data,
  get: (field) => data?.[field],
});

type Window = {
  filters: [string, unknown][];
  from: string;
  to: string | null;
  limit: number;
};
const WHOLE: Window = { filters: [], from: "", to: null, limit: Infinity };

/** The part of a query this module asks: equalities, and a window of ids. */
function query(collection: "nodes" | "audit", at = WHOLE) {
  const next = (more: Partial<Window>) => query(collection, { ...at, ...more });
  return {
    where: (field: string, _op: "==", value: unknown) =>
      next({ filters: [...at.filters, [field, value]] }),
    orderBy: () => next({}),
    select: () => next({}),
    startAt: (from: string) => next({ from }),
    endBefore: (to: string) => next({ to }),
    limit: (limit: number) => next({ limit }),
    doc: (id: string) => ({ id }),
    get: async () => {
      const rows: [string, Doc][] =
        collection === "nodes"
          ? [...nodes].sort(([a], [b]) => (a < b ? -1 : 1))
          : audit.map((row, i) => [`a${i}`, row]);
      const docs = rows
        .filter(([id]) => id >= at.from && (at.to === null || id < at.to))
        .filter(([, data]) => at.filters.every(([f, v]) => data[f] === v))
        .slice(0, at.limit)
        .map(([id, data]) => snapshot(id, data));
      reads[collection] += docs.length;
      return { docs };
    },
  };
}

const db = {
  collection: (name: "nodes" | "audit") => query(name),
  getAll: async (...args: ({ id: string } | { fieldMask: string[] })[]) => {
    const refs = args.filter((arg): arg is { id: string } => "id" in arg);
    reads.nodes += refs.length;
    return refs.map(({ id }) => snapshot(id, nodes.get(id)));
  },
} as unknown as Firestore;

const HOUR = 60 * 60 * 1000;
/** Hours until each of the newest has had a turn. */
const ROUND = NEWEST_PEOPLE / PEOPLE_SHOWN;
const NOW = Date.UTC(2026, 11, 30, 21);
const linksAt = (hours = 0) => homeLinks(db, new Date(NOW + hours * HOUR));

/** An id like the ones Firestore makes up, the same on every run. */
let seed = 1;
const randomId = () =>
  Array.from({ length: 20 }, () => {
    seed = (seed * 48271) % 2147483647;
    return "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"[
      seed % 62
    ];
  }).join("");

const page = (id: string, type: "person" | "place", more: Doc = {}) =>
  nodes.set(id, { type, name: `Nazwa ${id}`, published: true, ...more });

/** The row of a page put up `ago` hours before NOW. */
const publish = (id: string, ago: number, more: Doc = {}) =>
  audit.push({
    collection: "nodes",
    action: "publish",
    target_id: id,
    at: new Date(NOW - ago * HOUR).toISOString(),
    ...more,
  });

const ids = (links: { id: string }[]) => links.map(({ id }) => id);

beforeEach(() => {
  nodes = new Map();
  audit = [];
  reads = { nodes: 0, audit: 0 };
  seed = 1;
});

describe("the newest people", () => {
  it("each get an hour's turn, and nobody older does", async () => {
    // Person 0 went public last. Half as many again as there are turns for.
    const count = NEWEST_PEOPLE * 1.5;
    for (let i = 0; i < count; i++) {
      page(`n${i}`, "person");
      publish(`n${i}`, i);
    }

    const shown = new Set<string>();
    for (let hour = 0; hour < ROUND; hour++) {
      const { newest } = await linksAt(hour);
      expect(newest).toHaveLength(PEOPLE_SHOWN);
      ids(newest).forEach((id) => shown.add(id));
    }

    expect(shown).toEqual(
      new Set(Array.from({ length: NEWEST_PEOPLE }, (_, i) => `n${i}`)),
    );
  });

  it("come round at another hour the next day", async () => {
    for (let i = 0; i < NEWEST_PEOPLE; i++) {
      page(`n${i}`, "person");
      publish(`n${i}`, i);
    }
    const [today, tomorrow] = [await linksAt(0), await linksAt(24)];
    expect(ids(tomorrow.newest)).not.toEqual(ids(today.newest));
  });

  it("count from the last time the page went up", async () => {
    for (let i = 0; i < NEWEST_PEOPLE; i++) {
      page(`n${i}`, "person");
      publish(`n${i}`, i + 2);
    }
    page("back", "person");
    publish("back", 5000);
    publish("back", 1);

    const shown = new Set<string>();
    for (let hour = 0; hour < ROUND; hour++) {
      ids((await linksAt(hour)).newest).forEach((id) => shown.add(id));
    }
    expect(shown).toContain("back");
    expect(shown).not.toContain(`n${NEWEST_PEOPLE - 1}`);
  });

  it("leave out whoever has no public page now", async () => {
    page("up", "person");
    page("down", "person", { published: false });
    page("removed", "person", { deleted: true });
    page("nameless", "person", { name: "" });
    page("company", "place");
    for (const id of ["up", "down", "removed", "nameless", "company", "gone"]) {
      publish(id, 1);
    }
    // Relations are published into the same log.
    publish("up", 0, { collection: "edges" });
    publish("up", 0, { action: "unpublish" });

    expect((await linksAt()).newest).toEqual([{ id: "up", name: "Nazwa up" }]);
  });

  it("are none before anybody is published", async () => {
    page("person", "person");
    const { newest, people } = await linksAt();
    expect(newest).toEqual([]);
    expect(ids(people)).toEqual(["person"]);
  });
});

describe("the other pages", () => {
  it("are all reached in time, only the public ones", async () => {
    for (let i = 0; i < 300; i++) page(randomId(), "person");
    for (let i = 0; i < 300; i++) page(randomId(), "place");
    page("hidden", "person", { published: false });
    page("removed", "place", { deleted: true });

    const seen = new Set<string>();
    for (let hour = 0; hour < 24 * 10; hour++) {
      const { people, places } = await linksAt(hour);
      // Fewer where both halves of the list come upon the same people.
      expect(people.length).toBeGreaterThanOrEqual(PEOPLE_SHOWN / 2);
      // One less where a removed page still marked published stands.
      expect(places.length).toBeGreaterThanOrEqual(PLACES_SHOWN - 1);
      expect(people.every(({ id }) => nodes.get(id)!.type === "person")).toBe(
        true,
      );
      expect(places.every(({ id }) => nodes.get(id)!.type === "place")).toBe(
        true,
      );
      ids([...people, ...places]).forEach((id) => seen.add(id));
    }

    expect(seen.size).toBe(600);
    expect(seen).not.toContain("hidden");
    expect(seen).not.toContain("removed");
  });

  it("go on from the first id past the last, each once", async () => {
    // Fewer pages than a list shows, whatever hour it is.
    for (const id of ["0a", "Ka", "za"]) page(id, "person");
    for (let hour = 0; hour < 24; hour++) {
      expect(ids((await linksAt(hour)).people).sort()).toEqual([
        "0a",
        "Ka",
        "za",
      ]);
    }
  });

  it("are half of them people whose page has been up for long", async () => {
    for (let i = 0; i < 500; i++) {
      const id = randomId();
      page(id, "person");
      publish(id, 24 * LONG_UP_DAYS - 1);
    }
    const long = ["before the log 1", "before the log 2", "old 1", "old 2"];
    for (const id of long) page(id, "person");
    publish("old 1", 24 * LONG_UP_DAYS + 1);
    publish("old 2", 24 * LONG_UP_DAYS + 2);

    const { people } = await linksAt();
    expect(people).toHaveLength(PEOPLE_SHOWN);
    expect(ids(people).slice(0, 4).sort()).toEqual(long);
  });

  it("do not name again whoever is among the newest", async () => {
    page("new", "person");
    page("old", "person");
    publish("new", 1);
    const { newest, people } = await linksAt();
    expect(ids(newest)).toEqual(["new"]);
    expect(ids(people)).toEqual(["old"]);
  });
});

it("reads no page it does not show, once the day's newest are known", async () => {
  for (let i = 0; i < 1000; i++) {
    const id = randomId();
    page(id, i % 2 ? "person" : "place");
    if (i % 2) publish(id, i);
  }
  await linksAt();
  // The log whole and every public person. Nobody has been up for long.
  expect(reads.audit).toBe(500);
  expect(reads.nodes).toBe(500 + 1.5 * PEOPLE_SHOWN + PLACES_SHOWN);
});

it("starts each hour at a different place of the ids", () => {
  const starts = Array.from({ length: 24 * 130 }, (_, hour) => idAtHour(hour));
  expect(new Set(starts).size).toBe(starts.length);
  expect(starts.every((id) => /^[0-9A-Za-z]{4}$/.test(id))).toBe(true);
});
