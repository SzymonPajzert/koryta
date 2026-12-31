import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import {
  ALREADY_PUBLIC,
  parseList,
  pickRows,
  publishPeople,
  undoPeople,
  type ReceiptPage,
  type Row,
} from "../../scripts/ops/publish-people";
import { whyNotNow } from "../../scripts/ops/reviewedRun";
import publishEdges from "../../server/api/edges/publish.post";
import publishNode from "../../server/api/nodes/publish.post";
import { notifyRevisionReviewed } from "../../server/utils/revisionNotifications";
import { updated } from "../server/updated";

/**
 * A Firestore double over an in-memory map. Everything the publication writes
 * comes from the site's own helpers, not from mocks of them, so what is
 * checked is the documents a run leaves. A batch applies whole or not at all.
 */
const { DELETE, FakeTimestamp, fake, importRunning, request } = vi.hoisted(
  () => {
    class FakeTimestamp {
      toMillis = () => 0;
      static now = () => new FakeTimestamp();
      static fromDate = () => new FakeTimestamp();
    }
    /* eslint-disable @typescript-eslint/no-explicit-any */
    const request = { body: {} as unknown };
    Object.assign(globalThis, {
      defineEventHandler: (handler: any) => handler,
      createError: (error: any) => Object.assign(new Error(), error),
      readValidatedBody: async (_event: any, parse: any) => parse(request.body),
      useStorage: () => ({ clear: async () => {} }),
      useRuntimeConfig: () => ({ public: {} }),
    });
    return {
      DELETE: Symbol("delete"),
      FakeTimestamp,
      fake: { db: {} as any },
      importRunning: vi.fn(async () => false),
      request,
    };
    /* eslint-enable @typescript-eslint/no-explicit-any */
  },
);

vi.mock("firebase-admin/firestore", () => ({
  Timestamp: FakeTimestamp,
  FieldValue: { delete: () => DELETE },
  getFirestore: () => fake.db,
}));
vi.mock("firebase-admin/app", () => ({ getApp: vi.fn() }));
vi.mock("../../server/utils/auth", () => ({
  requireAdmin: async () => OWNER,
}));
vi.mock("../../server/utils/revisionNotifications", () => ({
  notifyRevisionReviewed: vi.fn(),
}));
vi.mock("../../server/utils/declarationPeopleCount", () => ({
  restageDeclarationPeople: vi.fn(),
}));
vi.mock("../../server/utils/jobs", () => ({
  peopleImportRunning: importRunning,
}));

type Doc = Record<string, unknown>;
type Ref = { id: string; path: string };

const OWNER = { uid: "owner" };
let stored: Map<string, Doc>;
let ids: number;
/** Makes the next commit fail, as a lost connection would. */
let failNext: boolean;

/** The document as it is now, whatever is written after. */
const snapshot = ({ id, path }: Ref) => {
  const data = stored.get(path);
  return { id, exists: !!data, data: () => data && { ...data } };
};

const docRef = (collection: string, id: string) => {
  const ref = { id, path: `${collection}/${id}`, parent: { id: collection } };
  return { ...ref, get: async () => snapshot(ref) };
};

const query = (collection: string, filters: [string, string, unknown][]) => {
  const found = {
    where: (field: string, op: string, value: unknown) =>
      query(collection, [...filters, [field, op, value]]),
    // What the site's lookups of an article ask for besides; more is no harm.
    select: () => found,
    limit: () => found,
    get: async () => {
      const docs = [...stored]
        .filter(([path]) => path.startsWith(`${collection}/`))
        .filter(([, data]) =>
          filters.every(([field, op, value]) =>
            op === "in"
              ? (value as unknown[]).includes(data[field])
              : data[field] === value,
          ),
        )
        .map(([path]) =>
          snapshot(docRef(collection, path.slice(collection.length + 1))),
        );
      return { docs, empty: docs.length === 0 };
    },
  };
  return found;
};

const batch = () => {
  const writes: (() => void)[] = [];
  return {
    set: ({ path }: Ref, data: Doc) =>
      writes.push(() => stored.set(path, { ...data })),
    update: ({ path }: Ref, data: Doc) =>
      writes.push(() =>
        stored.set(path, updated(stored.get(path)!, data, DELETE)),
      ),
    commit: async () => {
      if (failNext) throw new Error("connection lost");
      for (const write of writes) write();
    },
  };
};

const db = {
  collection: (name: string) => ({
    doc: (id?: string) => docRef(name, id ?? `new-${++ids}`),
    ...query(name, []),
  }),
  getAll: async (...refs: Ref[]) => refs.map(snapshot),
  batch,
  runTransaction: async <T>(run: (tx: unknown) => Promise<T>) => {
    const tx = batch();
    const result = await run({ ...tx, get: async (ref: Ref) => snapshot(ref) });
    await tx.commit();
    return result;
  },
} as unknown as Firestore;

/** The import's revision of a document, waiting for a reviewer. */
function revise(collection: string, id: string, data: Doc, own: Doc = {}) {
  stored.set(`revisions/rev-${id}`, {
    node_id: id,
    collection,
    data,
    status: "pending",
    update_user: "pipeline-people-import",
    update_automatic: true,
    update_time: "2026-12-01T03:00:00.000Z",
    ...own,
  });
}

function draft(collection: string, id: string, data: Doc) {
  stored.set(`${collection}/${id}`, { ...data, published: false });
  revise(collection, id, data);
}

/** A draft person with a seat at the waterworks since 2020 and a run in
 * powiat 0217 in 2024, and the list's row about them. */
function person(id: string, n: number, name: string): Row {
  draft("nodes", id, { type: "person", name, parties: ["PO"] });
  draft("edges", `${id}-post`, {
    type: "employed",
    name: "Rada Nadzorcza",
    source: id,
    target: "waterworks",
    start_date: "2020-03-01",
  });
  run(`${id}-run`, id, "teryt0217");
  return {
    n,
    page: id,
    expect: { name, parties: ["PO"] },
    edges: [`${id}-post`, `${id}-run`],
    warnings: [],
  };
}

function run(id: string, source: string, target: string, own: Doc = {}) {
  draft("edges", id, {
    type: "election",
    name: "kandydatura",
    source,
    target,
    position: "Rada powiatu",
    start_date: "2024-01-01",
    party: "PO",
    ...own,
  });
}

function change(path: string, fields: Doc) {
  stored.set(path, { ...stored.get(path), ...fields });
}

const read = (path: string) => stored.get(path);
const state = () => JSON.stringify([...stored]);
const isUp = (path: string) => read(path)?.published === true;

let anna: Row;
let receipt: ReceiptPage[];

const publish = (
  rows: readonly Row[],
  commit = true,
  again?: ReadonlySet<number>,
) =>
  publishPeople(db, rows, { user: OWNER, commit, again }, (page) =>
    receipt.push(page),
  );
const undo = (commit = true) =>
  undoPeople(db, receipt, { user: OWNER, commit });

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-23T11:00:00Z"), toFake: ["Date"] });
  vi.spyOn(console, "log").mockImplementation(() => {});
  vi.spyOn(console, "info").mockImplementation(() => {});
  vi.mocked(notifyRevisionReviewed).mockClear();
  importRunning.mockReset().mockResolvedValue(false);
  fake.db = db;
  stored = new Map();
  ids = 0;
  failNext = false;
  receipt = [];
  for (const [id, data] of Object.entries({
    waterworks: { type: "place", name: "Wodociągi", isPublic: true },
    bakery: { type: "place", name: "Piekarnia", isPublic: false },
    clinic: {
      type: "place",
      name: "Przychodnia",
      isPublic: true,
      supervisoryBody: "rada-spoleczna",
    },
    teryt0217: { type: "region", name: "Powiat strzeliński" },
    teryt1405: { type: "region", name: "Powiat grodziski" },
  })) {
    stored.set(`nodes/${id}`, { ...data, published: true });
  }
  anna = person("anna", 1, "Anna Zmyślona");
});

describe("publishing a list", () => {
  it("puts the page up with the relations listed, in the owner's name", async () => {
    run("anna-doubt", "anna", "teryt1405", { start_date: "2010-01-01" });

    const outcome = await publish([anna]);

    expect(outcome).toEqual({
      done: [1],
      relations: 2,
      refused: [],
      stopped: null,
    });
    expect(read("nodes/anna")).toMatchObject({
      published: true,
      content_changed_at: "2026-12-23T11:00:00.000Z",
      revision_id: { id: "rev-anna" },
    });
    expect(read("revisions/rev-anna")).toMatchObject({
      status: "approved",
      review_user: "owner",
    });
    expect(isUp("edges/anna-post")).toBe(true);
    expect(isUp("edges/anna-run")).toBe(true);
    // A run the list leaves out stays a draft.
    expect(isUp("edges/anna-doubt")).toBe(false);
    const audit = [...stored].filter(([path]) => path.startsWith("audit/"));
    expect(audit.map(([, row]) => `${row.user} ${row.action}`).sort()).toEqual([
      "owner approve",
      "owner approve",
      "owner approve",
      "owner publish",
      "owner publish",
      "owner publish",
    ]);
  });

  it("leaves what the publish dialog's two requests leave", async () => {
    // With a party only the run names: whatever the endpoints do about it, a
    // list has to do too.
    run("anna-run", "anna", "teryt0217", { party: "PSL" });
    stored.set("declarationPublications/anna", { status: "held" });
    const before = new Map(stored);

    request.body = { node_id: "anna", published: true };
    await publishNode({} as never);
    request.body = { edge_ids: anna.edges, published: true };
    await publishEdges({} as never);
    const dialog = comparable();
    stored = before;
    await publish([anna]);

    expect(comparable()).toEqual(dialog);
  });

  it("leaves what the site's triggers write on the page meanwhile", async () => {
    run("anna-run", "anna", "teryt0217", { party: "PSL" });
    const meanwhile = {
      nameChunksLower: ["anna"],
      stats: { nodeGroupSize: 4, factsCount: 2, isApproved: false },
    };

    await publishPeople(db, [anna], { user: OWNER, commit: true }, () =>
      change("nodes/anna", meanwhile),
    );

    expect(read("nodes/anna")).toMatchObject({
      ...meanwhile,
      parties: ["PO", "PSL"],
      published: true,
    });
  });

  it.each<[string, Doc]>([
    ["corrects the name", { name: "Anna Poprawiona" }],
    ["sets the parties", { parties: ["PSL"], partiesSource: "manual" }],
  ])(
    "leaves the page down where somebody %s meanwhile",
    async (_what, fields) => {
      // Read once for the plan, then again right before it is written.
      let reads = 0;
      const { collection } = db;
      const watched = {
        ...db,
        collection: (name: string) => {
          const found = collection(name);
          return {
            ...found,
            doc: (id?: string) => {
              const ref = found.doc(id as string);
              const get = async () => {
                const page = await ref.get();
                if (ref.path === "nodes/anna" && ++reads === 1) {
                  change(ref.path, fields);
                }
                return page;
              };
              return { ...ref, get };
            },
          };
        },
      } as unknown as Firestore;

      const outcome = await publishPeople(
        watched,
        [anna],
        { user: OWNER, commit: true },
        (page) => receipt.push(page),
      );

      expect(outcome.refused).toEqual([
        expect.objectContaining({
          page: "anna",
          why: "somebody changed it this minute, run it again",
        }),
      ]);
      expect(outcome.done).toEqual([]);
      expect(receipt).toEqual([]);
      expect(read("nodes/anna")).toMatchObject({ ...fields, published: false });
    },
  );

  it("mails nobody", async () => {
    await publish([anna]);

    expect(notifyRevisionReviewed).not.toHaveBeenCalled();
    expect([...stored.keys()].some((path) => path.startsWith("mail/"))).toBe(
      false,
    );
  });

  it("names „Inne” on a page with a run on a local list and no party", async () => {
    const data = { type: "person", name: "Anna Zmyślona", parties: [] };
    draft("nodes", "anna", data);
    run("anna-run", "anna", "teryt0217", { party: null });
    const row = { ...anna, expect: { ...anna.expect, parties: [] } };

    await publish([row]);

    expect(read("nodes/anna")).toMatchObject({
      parties: ["Inne"],
      published: true,
    });
    const { revision } = receipt[0]!;
    expect(read("nodes/anna")?.revision_id).toMatchObject({ id: revision });
    expect(read(`revisions/${revision}`)).toMatchObject({
      status: "approved",
      update_automatic: true,
      update_user: "owner",
    });

    // The page keeps it once hidden, which is no reason to refuse the row.
    await undo();
    expect(await publish([row], true, new Set([1]))).toMatchObject({
      done: [1],
    });
  });

  it("closes the declaration the page was held for", async () => {
    stored.set("declarationPublications/anna", {
      status: "held",
      reason: "two_places",
    });

    await publish([anna]);
    expect(read("declarationPublications/anna")).toMatchObject({
      status: "published",
      handPublished: { uid: "owner", held: "two_places" },
    });

    await undo();
    expect(read("declarationPublications/anna")).toMatchObject({
      status: "held",
      reason: "two_places",
    });
  });

  it("writes nothing on a dry run, nor on a second run", async () => {
    const before = state();
    expect(await publish([anna], false)).toMatchObject({ done: [1] });
    expect(state()).toBe(before);
    expect(receipt).toEqual([]);

    await publish([anna]);
    const after = state();
    expect(await publish([anna])).toMatchObject({
      done: [],
      refused: [{ n: 1, why: ALREADY_PUBLIC }],
    });
    expect(state()).toBe(after);
    expect(receipt).toHaveLength(1);
  });

  it("names a page in the receipt before it goes up", async () => {
    change("nodes/anna", { revision_id: { id: "rev-anna" } });
    failNext = true;

    await expect(publish([anna])).rejects.toThrow("connection lost");

    expect(isUp("nodes/anna")).toBe(false);
    expect(receipt).toMatchObject([{ n: 1, page: "anna" }]);
    failNext = false;
    expect(await undo()).toMatchObject({
      done: [],
      refused: [{ why: "not public any more" }],
    });
  });
});

/** The documents a publication leaves, but for the ids and the clock. */
function comparable() {
  return [...stored]
    .map(([path, data]) => {
      const [collection, id] = path.split("/") as [string, string];
      const pointer = data.revision_id as { id: string } | undefined;
      const name = (id = "") => id.replace(/^new-\d+$/, "new");
      return JSON.stringify([
        collection,
        name(id),
        { ...data, revision_id: name(pointer?.id) },
      ]);
    })
    .sort();
}

const ARTICLE = {
  url: "https://gazeta.example/nowa-prezeska",
  name: "Nowa prezeska",
  date: "2026-05-08",
};

/** Anna with no party and no candidacy, and the row that says what ties her to
 * politics: a sentence an article supports, unless told otherwise. */
function untied(own: Partial<Row> = {}): Row {
  const name = "Anna Zmyślona";
  draft("nodes", "anna", { type: "person", name, parties: [] });
  return {
    ...anna,
    expect: { name, parties: [] },
    edges: ["anna-post"],
    tie: { description: "Była wojewoda", articles: [ARTICLE] },
    ...own,
  };
}

/** The documents of a kind that the runs have made: „edges”, „nodes”. */
const made = (collection: string) =>
  [...stored].filter(([path]) => path.startsWith(`${collection}/new-`));

describe("a tie the row carries", () => {
  const mention = () =>
    [...stored].find(([, { type }]) => type === "mentions")!;

  it("goes onto the page with it: the description, the pale party and the article", async () => {
    const row = untied();
    row.tie!.party = "PSL";

    expect(await publish([row], false)).toMatchObject({
      done: [1],
      relations: 2,
    });
    expect(console.log).toHaveBeenCalledWith(
      expect.stringContaining("tie: Była wojewoda; PSL pale"),
    );
    expect(await publish([row])).toMatchObject({ done: [1], relations: 2 });

    expect(read("nodes/anna")).toMatchObject({
      published: true,
      content: "Była wojewoda",
      connectedParties: ["PSL"],
      parties: [],
    });
    const [[path, article]] = made("nodes");
    expect(article).toMatchObject({
      type: "article",
      name: ARTICLE.name,
      sourceURL: ARTICLE.url,
      published: true,
    });
    const [edge, data] = mention();
    expect(data).toMatchObject({
      source: path.slice("nodes/".length),
      target: "anna",
      published: true,
    });
    // The receipt has the page as it was left, the new relation included.
    const { revision, edges } = receipt[0]!;
    expect(read("nodes/anna")?.revision_id).toMatchObject({ id: revision });
    const id = edge.slice("edges/".length);
    expect(edges).toEqual({
      "anna-post": "rev-anna-post",
      [id]: (data.revision_id as Ref).id,
    });
    const audit = [...stored].filter(
      ([, row]) => row.action === "publish" && row.target_id === id,
    );
    expect(audit).toMatchObject([[expect.anything(), { user: "owner" }]]);
  });

  it("joins a relative's page and cites the article there, with nothing on the page itself", async () => {
    stored.set("nodes/jan", {
      type: "person",
      name: "Jan Zmyślony",
      published: true,
    });
    stored.set("nodes/press", {
      type: "article",
      name: "Żona wójta",
      sourceURL: "http://www.gazeta.example/nowa-prezeska/",
      published: true,
    });
    const row = untied({
      tie: { relative: { page: "jan", is: "żona" }, articles: [ARTICLE] },
    });

    expect(await publish([row])).toMatchObject({ done: [1], relations: 3 });

    expect(made("nodes")).toEqual([]);
    expect(mention()[1]).toMatchObject({ source: "press", target: "anna" });
    const related = [...stored.values()].find(
      ({ type }) => type === "connection",
    );
    expect(related).toMatchObject({
      source: "anna",
      target: "jan",
      name: "żona",
      references: ["press"],
      published: true,
    });
    expect(read("nodes/anna")?.revision_id).toMatchObject({ id: "rev-anna" });
  });

  it("rests on the page's own Wikipedia article where no press says it", async () => {
    const row = untied({ tie: { description: "Była posłanka", articles: [] } });
    draft("nodes", "anna", {
      ...read("nodes/anna"),
      wikipedia: "https://pl.wikipedia.org/wiki/Anna_Zmyślona",
    });

    expect(await publish([row])).toMatchObject({ done: [1], relations: 1 });
    expect(read("nodes/anna")?.content).toBe("Była posłanka");
  });

  it("takes the relation somebody has typed already, and makes no second one", async () => {
    stored.set("nodes/jan", {
      type: "person",
      name: "Jan Zmyślony",
      published: true,
    });
    const row = untied({
      tie: { relative: { page: "jan", is: "żona" }, articles: [ARTICLE] },
    });
    draft("edges", "typed", {
      type: "connection",
      name: "małżonka",
      source: "jan",
      target: "anna",
    });

    expect(await publish([row])).toMatchObject({ done: [1], relations: 3 });
    expect(isUp("edges/typed")).toBe(true);
    const related = [...stored.values()].filter(
      ({ type }) => type === "connection",
    );
    expect(related).toHaveLength(1);
  });

  it("goes down with the page, and up again as the same documents", async () => {
    stored.set("nodes/jan", {
      type: "person",
      name: "Jan Zmyślony",
      published: true,
    });
    const row = untied({
      tie: {
        description: "Była wojewoda",
        relative: { page: "jan", is: "żona" },
        articles: [ARTICLE],
      },
    });
    await publish([row]);
    const paths = () =>
      [...stored.keys()].filter((path) => /^(nodes|edges)\//.test(path));
    const before = paths();

    expect(await undo()).toMatchObject({ done: [1], relations: 3 });
    for (const [id] of Object.entries(receipt[0]!.edges)) {
      expect(isUp(`edges/${id}`)).toBe(false);
    }
    expect(isUp("nodes/anna")).toBe(false);
    expect(isUp("nodes/jan")).toBe(true);

    expect(await publish([row], true, new Set([1]))).toMatchObject({
      done: [1],
      relations: 3,
    });
    expect(paths()).toEqual(before);
    expect(receipt[1]).toEqual(receipt[0]);
    expect(mention()[1].published).toBe(true);
  });

  it("goes up under the name with its hyphen", async () => {
    const row = untied({ rename: "Anna Zmyślona-Przykładna" });

    await publish([row]);
    expect(read("nodes/anna")).toMatchObject({
      name: "Anna Zmyślona-Przykładna",
      published: true,
    });
    await undo();
    expect(await publish([row], true, new Set([1]))).toMatchObject({
      done: [1],
    });
  });
});

describe("a row the list no longer describes", () => {
  /** What went wrong, as a change of the database or of the row. */
  const cases: [why: string, wrong: () => unknown][] = [
    ["no such page", () => ({ page: "nobody" })],
    ["a place page", () => ({ page: "waterworks" })],
    ["removed", () => change("nodes/anna", { deleted: true })],
    [
      "merged into another page",
      () => change("nodes/anna", { deleted: true, merged_into: "ewa" }),
    ],
    [ALREADY_PUBLIC, () => change("nodes/anna", { published: true })],
    ["marked as two people", () => change("nodes/anna", { needs_split: true })],
    [
      "its name is Anna Inna now",
      () => change("nodes/anna", { name: "Anna Inna" }),
    ],
    [
      "its parties: PSL now, PO read",
      () => change("nodes/anna", { parties: ["PSL"] }),
    ],
    [
      "a person's proposal waits",
      () =>
        revise(
          "nodes",
          "note",
          { name: "Anna Inna" },
          {
            node_id: "anna",
            update_user: "reader",
            update_automatic: false,
          },
        ),
    ],
    [
      "its newest revision is not what the page says",
      () => change("nodes/anna", { birthDate: "1979-07-15" }),
    ],
    [
      "its newest revision is not what the page says",
      () => {
        stored.delete("revisions/rev-anna");
      },
    ],
    [
      "relation anna-run is gone",
      () => change("edges/anna-run", { deleted: true }),
    ],
    [
      "relation anna-run is gone",
      () => change("edges/anna-run", { source: "ewa" }),
    ],
    [
      "relation anna-post is public, the page is not",
      () => change("edges/anna-post", { published: true }),
    ],
    [
      // Live and not on the list, so it would show unread.
      "relation other is public, the page is not",
      () => {
        run("other", "anna", "teryt1405");
        change("edges/other", { published: true });
      },
    ],
    [
      "relation anna-post leads to Schronisko, not public",
      () => {
        draft("nodes", "shelter", { name: "Schronisko", isPublic: true });
        change("edges/anna-post", { target: "shelter" });
      },
    ],
    [
      "two places in one election: 2024 Powiat strzeliński, 2024 Powiat grodziski",
      () => {
        run("anna-far", "anna", "teryt1405", { position: "Wójt" });
        return { edges: [...anna.edges, "anna-far"] };
      },
    ],
    [
      "no paid public post would show",
      () => change("edges/anna-post", { target: "bakery" }),
    ],
    [
      "no paid public post would show",
      () => change("edges/anna-post", { target: "clinic" }),
    ],
    ["no paid public post would show", () => ({ edges: ["anna-run"] })],
    [
      "no party, candidacy or tie would show",
      () => ({ ...untied(), tie: undefined }),
    ],
    [
      "no source for its tie",
      () => untied({ tie: { description: "Była wojewoda", articles: [] } }),
    ],
    [
      "its description is „Prezeska wodociągów” now",
      () => {
        const row = untied();
        draft("nodes", "anna", {
          ...read("nodes/anna"),
          content: "Prezeska wodociągów",
        });
        return row;
      },
    ],
    [
      "its tie leads to Jan Zmyślony, not public",
      () => {
        draft("nodes", "jan", { type: "person", name: "Jan Zmyślony" });
        return untied({
          tie: { relative: { page: "jan", is: "żona" }, articles: [ARTICLE] },
        });
      },
    ],
    [
      "its tie leads to Nowa prezeska, not public",
      () => {
        draft("nodes", "press", {
          type: "article",
          name: ARTICLE.name,
          sourceURL: ARTICLE.url,
        });
        return untied();
      },
    ],
    [
      "unsettled: dwie osoby?; brak artykułu",
      () => ({ warnings: ["dwie osoby?", "brak artykułu"] }),
    ],
  ];

  it.each(cases)("is refused: %s", async (why, wrong) => {
    const ewa = person("ewa", 2, "Ewa Zmyślona");
    const row: Row = Object.assign({}, anna, wrong());
    const before = state();

    expect(await publish([row, ewa], false)).toMatchObject({ done: [2] });
    expect(state()).toBe(before);
    const outcome = await publish([row, ewa]);

    expect(outcome.refused).toMatchObject([
      { n: 1, name: "Anna Zmyślona", why: expect.stringContaining(why) },
    ]);
    // The others go on.
    expect(outcome.done).toEqual([2]);
    expect(isUp("nodes/ewa")).toBe(true);
    expect(receipt.map(({ page }) => page)).toEqual(["ewa"]);
  });
});

describe("when nothing may be written", () => {
  it.each([
    ["2026-12-23T00:44:00Z", false],
    ["2026-12-23T00:45:00Z", true],
    ["2026-12-23T05:44:00Z", true],
    ["2026-12-23T05:45:00Z", false],
    // Two hours ahead of UTC in summer.
    ["2026-07-01T04:44:00Z", true],
    ["2026-07-01T04:45:00Z", false],
  ])("at %s the night is on: %s", async (at, night) => {
    expect((await whyNotNow(new Date(at))) !== null).toBe(night);
  });

  it("stops before the next page once an import starts, and dry runs go on", async () => {
    const ewa = person("ewa", 2, "Ewa Zmyślona");
    importRunning.mockResolvedValueOnce(false).mockResolvedValue(true);

    const outcome = await publish([anna, ewa]);

    expect(outcome).toMatchObject({
      done: [1],
      refused: [],
      stopped: "a people import is running",
    });
    expect(isUp("nodes/ewa")).toBe(false);
    expect(await publish([ewa], false)).toMatchObject({ done: [2] });
    expect(await undo()).toMatchObject({
      done: [],
      stopped: "a people import is running",
    });
    expect(isUp("nodes/anna")).toBe(true);
  });
});

describe("a page taken down after it went up", () => {
  it("stays down when the list is run again, unless --again names it", async () => {
    const ewa = person("ewa", 2, "Ewa Zmyślona");
    await publish([anna]);
    vi.setSystemTime(new Date("2026-12-24T09:00:00Z"));
    request.body = { node_id: "anna", published: false };
    await publishNode({} as never);

    expect(await publish([anna, ewa])).toMatchObject({
      done: [2],
      refused: [{ n: 1, why: "taken down on 2026-12-24" }],
    });
    expect(isUp("nodes/anna")).toBe(false);

    expect(await publish([anna, ewa], true, new Set([1]))).toMatchObject({
      done: [1],
      refused: [{ n: 2, why: ALREADY_PUBLIC }],
    });
  });
});

describe("--undo", () => {
  it("hides the page and what went up with it, and nothing else", async () => {
    const ewa = person("ewa", 2, "Ewa Zmyślona");
    await publish([anna]);
    const [annasReceipt] = receipt;
    await publish([ewa]);
    receipt = [annasReceipt!];
    // The counters of the site's functions are no change of the page.
    change("nodes/anna", { stats: { isApproved: true }, revisions: {} });

    expect(await undo(false)).toMatchObject({ done: [1] });
    expect(isUp("nodes/anna")).toBe(true);
    expect(await undo()).toEqual({
      done: [1],
      relations: 2,
      refused: [],
      stopped: null,
    });

    for (const path of ["nodes/anna", "edges/anna-post", "edges/anna-run"]) {
      expect(isUp(path)).toBe(false);
    }
    for (const path of ["nodes/ewa", "edges/ewa-post", "nodes/waterworks"]) {
      expect(isUp(path)).toBe(true);
    }
    const after = state();
    expect(await undo()).toMatchObject({
      done: [],
      refused: [{ why: "not public any more" }],
    });
    expect(state()).toBe(after);
  });

  it.each([
    [
      "edited since",
      () => change("nodes/anna", { revision_id: { id: "later" } }),
    ],
    [
      "its relations changed since",
      () => change("edges/anna-post", { revision_id: { id: "later" } }),
    ],
    [
      "its relations changed since",
      () => change("edges/anna-run", { published: false }),
    ],
    [
      "its relations changed since",
      () => {
        run("later", "anna", "teryt0217", { start_date: "2018-01-01" });
        change("edges/later", { published: true });
      },
    ],
  ])("leaves alone a page %s", async (why, edit) => {
    await publish([anna]);
    edit();
    const before = state();

    expect(await undo()).toMatchObject({ done: [], refused: [{ n: 1, why }] });
    expect(state()).toBe(before);
  });
});

describe("the list and the rows of it", () => {
  const rows = [1, 2, 3, 4, 5].map((n) => ({ n }));
  const picked = (options: Parameters<typeof pickRows>[1]) =>
    pickRows(rows, options).map(({ n }) => n);

  it("takes --only, then --drop, then --limit", () => {
    expect(picked({})).toEqual([1, 2, 3, 4, 5]);
    expect(picked({ drop: ["2,4"] })).toEqual([1, 3, 5]);
    expect(picked({ only: ["2-4"] })).toEqual([2, 3, 4]);
    expect(picked({ only: ["1-4"], drop: ["2, 3"], limit: "1" })).toEqual([1]);
  });

  it("strikes out what every --drop names, not only the last", () => {
    expect(picked({ drop: ["1,2", "4"] })).toEqual([3, 5]);
  });

  it.each([
    { drop: ["4,17"] },
    { drop: [""] },
    { drop: ["4", ""] },
    { drop: ["4;5"] },
    { only: ["7-9"] },
    { limit: "0" },
    { limit: "ten" },
  ])("refuses %o rather than guess", (options) => {
    expect(() => picked(options)).toThrow();
  });

  it("refuses a list with a number or a page twice, or a field missing", () => {
    const row = { ...anna, who: "for the reader" };
    const text = (...list: unknown[]) => JSON.stringify(list);

    expect(parseList(text(row))).toEqual([anna]);
    expect(() => parseList(text(row, { ...row, page: "ewa" }))).toThrow(
      "Two rows have the same n",
    );
    expect(() => parseList(text(row, { ...row, n: 2 }))).toThrow(
      "Two rows have the same page",
    );
    expect(() => parseList(text({ ...row, warnings: undefined }))).toThrow(
      "0.warnings",
    );
    const tie = { articles: [ARTICLE], kind: "for the reader" };
    expect(() => parseList(text({ ...row, tie }))).toThrow(
      "a tie says something or names somebody",
    );
    const party = { ...tie, description: "Była wojewoda", party: "KO" };
    expect(() => parseList(text({ ...row, tie: party }))).toThrow(
      "no such party",
    );
  });
});
