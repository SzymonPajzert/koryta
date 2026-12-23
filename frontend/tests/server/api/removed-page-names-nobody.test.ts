import { describe, it, expect, vi, beforeEach } from "vitest";
import page from "../../../server/api/nodes/[id].get";
import teaser from "../../../server/api/nodes/[id]/teaser.get";
import crops from "../../../server/api/nodes/[id]/declaration-crops.get";
import mentions from "../../../server/api/nodes/[id]/mentions.get";
import region from "../../../server/api/nodes/[id]/region.get";
import nodeList from "../../../server/api/nodes/index.get";
import nodesWithRevisions from "../../../server/api/nodes/revisions.get";
import successions from "../../../server/api/edges/successions.get";
import byReference from "../../../server/api/edges/byReference.get";
import references from "../../../server/api/edges/[id]/references.get";
import topic from "../../../server/api/topics/[id].get";
import search from "../../../server/api/search.get";
import localGraph from "../../../server/api/graph/local/[id].get";
import localGraphPost from "../../../server/api/graph/local/[id].post";
import articleGraph from "../../../server/api/graph/article/[id].get";
import articleRelations from "../../../server/api/articles/[id]/relations.get";
import articleNotes from "../../../server/api/articles/[id]/notes.get";
import revisionById from "../../../server/api/revisions/[id].get";
import revisionsByNode from "../../../server/api/revisions/byNode.get";
import revisionHistory from "../../../server/api/revisions/node.get";
import myProposals from "../../../server/api/revisions/mine.get";
import myInteractions from "../../../server/api/interactions/mine.get";
import factList from "../../../server/api/extractions/index.get";
import factById from "../../../server/api/extractions/[id].get";
import activity from "../../../server/api/activity/feed.get";
import queueTiers from "../../../server/api/stats/queueTiers.get";
import { resetFeedTargetCache } from "../../../server/utils/feedTargets";
import { resetNoteNodeNames } from "../../../server/utils/notes";
import { generateChunksLower } from "../../../shared/search";

/** Who is named to whom, over the routes that name a person: one removed page
 * and one draft, asked for by each kind of reader.
 *
 * The routes run whole, token check included, against a Firestore held in
 * memory. A new route that names people belongs in `ROUTES`.
 */

type Doc = Record<string, unknown>;
type Request = {
  params?: Record<string, string>;
  query?: Record<string, string>;
  body?: Doc;
};
type Reader = "logged out" | "signed in" | "admin";
const READERS: Reader[] = ["logged out", "signed in", "admin"];

const store = vi.hoisted(() => {
  const globals = globalThis as Record<string, unknown>;
  const passThrough = (fn: unknown) => fn;
  globals.defineEventHandler = passThrough;
  globals.defineCachedEventHandler = passThrough;
  globals.defineCachedFunction = passThrough;
  globals.setResponseHeader = () => {};
  globals.createError = (options: { statusCode: number; message?: string }) =>
    Object.assign(new Error(options.message), options);
  globals.getRequestHeader = (
    event: { headers: Record<string, string> },
    name: string,
  ) => event.headers[name.toLowerCase()];
  globals.getRouterParam = (event: { params: Doc }, name: string) =>
    event.params[name];
  globals.getQuery = (event: { query: Doc }) => event.query;
  globals.getValidatedQuery = async (
    event: { query: Doc },
    parse: (query: unknown) => unknown,
  ) => parse(event.query);
  return { collections: {} as Record<string, Record<string, Doc>> };
});

vi.mock("h3", async (importOriginal) => ({
  ...(await importOriginal<typeof import("h3")>()),
  defineEventHandler: (fn: unknown) => fn,
  setResponseHeader: () => {},
  getQuery: (event: { query: Doc }) => event.query,
  getRouterParam: (event: { params: Doc }, name: string) => event.params[name],
  getValidatedQuery: async (
    event: { query: Doc },
    parse: (query: unknown) => unknown,
  ) => parse(event.query),
  readBody: async (event: { body: Doc }) => event.body,
}));

vi.mock("firebase-functions/logger", () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("firebase-admin/app", () => ({ getApp: () => ({}) }));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({
    verifyIdToken: async (token: string) => ({
      uid: "reader",
      admin: token === "admin",
    }),
    getUser: async () => ({ customClaims: { admin: true } }),
    getUsers: async () => ({ users: [] }),
    listUsers: async () => ({ users: [] }),
  }),
}));

vi.mock("firebase-admin/firestore", () => {
  const at = (data: Doc | undefined, field: string) =>
    field
      .split(".")
      .reduce<unknown>((value, key) => (value as Doc | undefined)?.[key], data);

  // What a mask or a `select` leaves out reads as absent, as it does from
  // Firestore: a check of a field the route did not ask for passes nothing.
  const only = (data: Doc, fields: string[]): Doc => {
    const kept: Doc = {};
    for (const field of fields) {
      const path = field.split(".");
      let into = kept;
      for (const key of path.slice(0, -1)) into = (into[key] ??= {}) as Doc;
      into[path.at(-1)!] = at(data, field);
    }
    return kept;
  };

  const snapshot = (collection: string, id: string, fields?: string[]) => {
    const stored = store.collections[collection]?.[id];
    const data = stored && fields ? only(stored, fields) : stored;
    return {
      id,
      ref: { id, path: `${collection}/${id}` },
      exists: data !== undefined,
      data: () => (data ? structuredClone(data) : undefined),
      get: (field: string) => at(data, field),
    };
  };
  type Snapshot = ReturnType<typeof snapshot>;

  const holds = (held: unknown, op: string, wanted: unknown): boolean => {
    const list = Array.isArray(held) ? held : [];
    if (op === "==") return held === wanted;
    // Instants, every one of them ISO text here.
    if (op === ">=") return String(held) >= String(wanted);
    if (op === "<") return String(held) < String(wanted);
    if (op === "in") return (wanted as unknown[]).includes(held);
    if (op === "array-contains") return list.includes(wanted);
    if (op === "array-contains-any")
      return (wanted as unknown[]).some((value) => list.includes(value));
    throw new Error(`the fake does not know "${op}"`);
  };

  const query = (name: string, read: () => Snapshot[]): Doc => ({
    where: (field: string, op: string, wanted: unknown) =>
      query(name, () =>
        read().filter((doc) => holds(doc.get(field), op, wanted)),
      ),
    orderBy: () => query(name, read),
    offset: (count: number) => query(name, () => read().slice(count)),
    limit: (count: number) => query(name, () => read().slice(0, count)),
    select: (...fields: string[]) =>
      query(name, () => read().map((doc) => snapshot(name, doc.id, fields))),
    count: () => ({
      get: async () => ({ data: () => ({ count: read().length }) }),
    }),
    get: async () => {
      const docs = read();
      return { docs, size: docs.length, empty: docs.length === 0 };
    },
  });

  const db = {
    collection: (name: string) => ({
      ...query(name, () =>
        Object.keys(store.collections[name] ?? {}).map((id) =>
          snapshot(name, id),
        ),
      ),
      doc: (id: string) => ({
        id,
        path: `${name}/${id}`,
        get: async () => snapshot(name, id),
      }),
    }),
    getAll: async (...args: { path?: string; fieldMask?: string[] }[]) => {
      const mask = args.find((arg) => arg.fieldMask)?.fieldMask;
      return args
        .filter((arg) => arg.path !== undefined)
        .map((ref) => {
          const [name, id] = ref.path!.split("/");
          return snapshot(name!, id!, mask);
        });
    },
  };
  return {
    getFirestore: () => db,
    FieldPath: { documentId: () => "id" },
    FieldValue: { delete: () => null },
    Filter: { where: () => null, or: () => null },
    Timestamp: {
      now: () => null,
      fromDate: (date: Date) => date.toISOString(),
    },
  };
});

const REMOVED = "Zdjęty";
const DRAFT = "Szkicowa";

/** Everybody here worked at a company of one powiat's. */
const TIES = { targetNodeIds: ["teryt2215", "woj:22"], experienceMonths: 1 };

const person = (name: string, fields: Doc = {}): Doc => ({
  type: "person",
  name,
  parties: ["PSL"],
  published: true,
  revision_id: "approved",
  nameChunksLower: generateChunksLower(name, "person"),
  stats: {
    isApproved: fields.published !== false,
    nodeGroupSize: 1,
    queueTier: 1,
    edges: { approved: TIES, all: TIES },
  },
  ...fields,
});

const post = (source: string, start: string, end: string | null): Doc => ({
  source,
  target: "firm",
  type: "employed",
  name: "Zarząd",
  start_date: start,
  end_date: end,
  published: true,
  revision_id: "approved",
});

const revision = (nodeId: string, name: string): Doc => ({
  node_id: nodeId,
  data: { type: "person", name },
  status: "pending",
  update_user: "reader",
  update_time: "2026-11-01T00:00:00.000Z",
});

const fact = (nodeId: string, name: string): Doc => ({
  personNodeId: nodeId,
  personNodeName: name,
  person: name,
  organization: "MPWiK",
  articleUrl: "https://example.com/a",
  createdAt: "2026-11-01T00:00:00.000Z",
});

/** A vote cast a minute ago, which is inside the window /aktywnosc shows. */
const vote = (on: Doc): Doc => ({
  ...on,
  userUid: "reader",
  categoryVotes: { interesting: 2 },
  updatedAt: new Date(Date.now() - 60_000).toISOString(),
});

beforeEach(() => {
  resetFeedTargetCache();
  resetNoteNodeNames();
  store.collections = {
    nodes: {
      firm: { type: "place", name: "MPWiK", published: true },
      teryt2215: {
        type: "region",
        name: "Powiat wejherowski",
        teryt: "2215",
        published: true,
      },
      article: {
        type: "article",
        name: "Artykuł",
        published: true,
        sourceURL: "https://example.com/a",
      },
      anna: person("Anna Nowak"),
      // Removed with nothing else changed: published, reviewed, counted.
      removed: person(`Jan ${REMOVED}`, { deleted: true }),
      waiting: person(`Józef ${REMOVED}`, { deleted: true, revision_id: null }),
      mergedIntoRemoved: person(`J. ${REMOVED}`, {
        deleted: true,
        merged_into: "removed",
      }),
      mergedIntoAnna: person("A. Nowak", {
        deleted: true,
        merged_into: "anna",
      }),
      draft: person(`Ewa ${DRAFT}`, { published: false }),
      topic: { type: "topic", name: "Temat", published: true },
      // An article and a story are removed the same way, and are called after
      // people too.
      removedArticle: {
        type: "article",
        name: `${REMOVED} prezesem`,
        published: true,
        deleted: true,
        sourceURL: "https://example.com/b",
      },
      removedTopic: {
        type: "topic",
        name: `Sprawa ${REMOVED}`,
        published: true,
        deleted: true,
      },
    },
    edges: {
      e1: post("anna", "2015-01-01", "2018-01-01"),
      e2: post("removed", "2018-01-01", "2020-01-01"),
      e3: post("anna", "2020-01-01", "2021-01-01"),
      e4: post("draft", "2021-01-01", "2023-01-01"),
      e5: {
        ...post("anna", "2023-01-01", null),
        references: ["removedArticle"],
      },
      e6: { ...post("removed", "2023-01-01", null), references: ["article"] },
      e7: { ...post("removed", "2024-01-01", null), revision_id: null },
      e8: {
        source: "article",
        target: "removed",
        type: "mentions",
        published: true,
      },
      e9: {
        source: "removedArticle",
        target: "topic",
        type: "tagged",
        published: true,
      },
      e10: {
        source: "teryt2215",
        target: "firm",
        type: "owns",
        published: true,
      },
    },
    revisions: {
      ofRemoved: revision("removed", `Jan ${REMOVED}`),
      ofMerged: revision("mergedIntoRemoved", `J. ${REMOVED}`),
      ofPost: {
        ...revision("e2", ""),
        collection: "edges",
        data: { source: "removed", target: "firm", name: "Zarząd" },
      },
      ofAnna: revision("anna", "Anna Nowak"),
      ofDuplicate: revision("mergedIntoAnna", "A. Nowak"),
      ofDraft: revision("draft", `Ewa ${DRAFT}`),
    },
    extractions: {
      ofRemoved: fact("removed", `Jan ${REMOVED}`),
      ofMerged: fact("mergedIntoRemoved", `J. ${REMOVED}`),
      ofAnna: fact("anna", "Anna Nowak"),
      ofDuplicate: fact("mergedIntoAnna", "A. Nowak"),
    },
    votes: {
      removed_reader: vote({ nodeId: "removed" }),
      mergedIntoRemoved_reader: vote({ nodeId: "mergedIntoRemoved" }),
      ofRemoved_reader: vote({ extractionId: "ofRemoved" }),
      ofMerged_reader: vote({ extractionId: "ofMerged" }),
      ofAnna_reader: vote({ extractionId: "ofAnna" }),
    },
    notes: Object.fromEntries(
      ["removed", "mergedIntoRemoved", "mergedIntoAnna"].map((nodeId) => [
        `${nodeId}_reader`,
        {
          nodeId,
          userUid: "reader",
          sources: [{ note: "Źródło", articleNodeId: "article" }],
        },
      ]),
    ),
  };
});

/** The answer, or the status code of the refusal. */
async function ask(route: unknown, reader: Reader, request: Request) {
  const signedIn = reader !== "logged out";
  try {
    return await (route as (event: unknown) => Promise<unknown>)({
      context: {},
      headers: signedIn ? { authorization: `Bearer ${reader}` } : {},
      params: request.params ?? {},
      // What `authFetch` puts on the url for whoever is signed in.
      query: { ...request.query, ...(signedIn ? { latest: "true" } : {}) },
      body: { ...request.body, ...(signedIn ? { latest: true } : {}) },
    });
  } catch (error) {
    const { statusCode } = error as { statusCode?: number };
    if (!statusCode) throw error;
    return statusCode;
  }
}

/** Every route that names people, as each reader asks it. */
const ROUTES: Record<string, [unknown, Request]> = {
  "the page": [page, { params: { id: "removed" } }],
  "a page merged into it": [page, { params: { id: "mergedIntoRemoved" } }],
  "the teaser": [teaser, { params: { id: "removed" } }],
  "the declarations of a draft": [crops, { params: { id: "removed" } }],
  "the company's board": [successions, { query: { companyId: "firm" } }],
  "the person's handovers": [successions, { query: { personId: "removed" } }],
  "a colleague's handovers": [successions, { query: { personId: "anna" } }],
  search: [search, { query: { q: REMOVED } }],
  "the list of people": [nodeList, { query: { type: "person" } }],
  "a page of the table": [nodeList, { query: { type: "person", limit: "50" } }],
  "a region's people": [region, { params: { id: "teryt2215" } }],
  "the company's graph": [localGraph, { params: { id: "firm" } }],
  "the person's graph": [localGraph, { params: { id: "removed" } }],
  "the table's graph": [localGraphPost, { params: { id: "firm" } }],
  "an article's graph": [articleGraph, { params: { id: "article" } }],
  "an article's people": [articleRelations, { params: { id: "article" } }],
  "an article's relations": [byReference, { query: { articleId: "article" } }],
  "an article's notes": [articleNotes, { params: { id: "article" } }],
  "a removed story": [topic, { params: { id: "removedTopic" } }],
  "a story's articles": [topic, { params: { id: "topic" } }],
  "a colleague's articles": [mentions, { params: { id: "anna" } }],
  "the sources of a post": [references, { params: { id: "e5" } }],
  "pages with revisions": [nodesWithRevisions, {}],
  "the revisions": [revisionsByNode, { query: { nodeId: "removed" } }],
  "the revisions of a page merged into it": [
    revisionsByNode,
    { query: { nodeId: "mergedIntoRemoved" } },
  ],
  "the history": [revisionHistory, { query: { nodeId: "removed" } }],
  "the history of its post": [revisionHistory, { query: { nodeId: "e2" } }],
  "one revision": [revisionById, { params: { id: "ofRemoved" } }],
  "the facts from articles": [factList, {}],
  "the person's facts": [factList, { query: { personNodeId: "removed" } }],
  "the facts by article": [factList, { query: { groupBy: "article" } }],
  "one fact": [factById, { params: { id: "ofRemoved" } }],
  "one fact of a page merged into it": [
    factById,
    { params: { id: "ofMerged" } },
  ],
  "/aktywnosc": [activity, {}],
  "the examples on /pomoc": [queueTiers, {}],
};

/** What an admin needs to see what was taken down and to put it back. */
const FOR_ADMINS = new Set([
  "the page",
  "a page merged into it",
  "pages with revisions",
  "the revisions",
  "the revisions of a page merged into it",
  "the history",
  "the history of its post",
  "one revision",
]);

describe("a removed page", () => {
  describe.each(Object.entries(ROUTES))("%s", (name, [route, request]) => {
    it.each(READERS)("says no name to a reader who is %s", async (reader) => {
      const answer = JSON.stringify(await ask(route, reader, request));
      if (reader === "admin" && FOR_ADMINS.has(name)) {
        expect(answer).toContain(REMOVED);
      } else {
        expect(answer).not.toContain(REMOVED);
      }
    });
  });

  it("is a 404, and marked removed for the admin who opens it", async () => {
    const request = { params: { id: "removed" } };
    expect(await ask(page, "logged out", request)).toBe(404);
    expect(await ask(page, "signed in", request)).toBe(404);
    expect(await ask(page, "admin", request)).toMatchObject({
      node: { id: "removed", deleted: true },
    });
  });

  it("is no draft to find declarations for", async () => {
    const request = { params: { id: "removed" } };
    for (const reader of ["signed in", "admin"] as const) {
      expect(await ask(crops, reader, request)).toBe(404);
    }
  });

  it("has no handovers of its own", async () => {
    for (const reader of READERS) {
      expect(
        await ask(successions, reader, { query: { personId: "removed" } }),
      ).toEqual({ posts: [], hidden: 0 });
    }
  });

  it("leaves the others on the board", async () => {
    for (const reader of READERS) {
      const board = (await ask(successions, reader, {
        query: { companyId: "firm" },
      })) as { current: { personName: string }[] };
      expect(board.current.map((holder) => holder.personName)).toEqual([
        "Anna Nowak",
      ]);
    }
  });

  it("takes a removed company's board with it", async () => {
    store.collections.nodes!.firm!.deleted = true;
    for (const reader of READERS) {
      expect(
        await ask(successions, reader, { query: { companyId: "firm" } }),
      ).toEqual({ successions: [], current: [], hidden: 0 });
    }
    expect(await ask(page, "signed in", { params: { id: "firm" } })).toBe(404);
  });

  it("stays among a post's sources, to be detached, with no name", async () => {
    expect(
      await ask(references, "signed in", { params: { id: "e5" } }),
    ).toMatchObject({
      sources: [{ id: "removedArticle", name: null, sourceURL: null }],
    });
  });

  it("leaves the facts and the examples about others", async () => {
    const { facts } = (await ask(factList, "signed in", {})) as {
      facts: Doc[];
    };
    expect(facts.map((entry) => entry.id)).toEqual(["ofAnna", "ofDuplicate"]);
    expect(
      await ask(factById, "signed in", { params: { id: "ofDuplicate" } }),
    ).toMatchObject({ fact: { personNodeName: "A. Nowak" } });
    expect(await ask(queueTiers, "logged out", {})).toMatchObject({
      tiers: [{ examples: [{ id: "anna" }] }, {}, {}],
    });
  });

  it("is a line with no name or link on /aktywnosc", async () => {
    const { batches } = (await ask(activity, "signed in", {})) as {
      batches: { targets: Doc[] }[];
    };
    const named = batches
      .flatMap((batch) => batch.targets)
      .map(({ name, href }) => [name, href]);
    expect(named).toHaveLength(2);
    expect(named).toContainEqual(["bez nazwy", null]);
    expect(named).toContainEqual([
      "Anna Nowak · MPWiK",
      "/ekstrakcje/kategoryzacja?fact=ofAnna",
    ]);
  });

  // What somebody typed or voted on themselves is their own record.
  it("stays in the record of whoever proposed or voted on it", async () => {
    for (const record of [myProposals, myInteractions]) {
      expect(JSON.stringify(await ask(record, "signed in", {}))).toContain(
        REMOVED,
      );
    }
  });
});

describe("a page merged into another", () => {
  it("answers as the page it went into, to every reader", async () => {
    for (const reader of READERS) {
      expect(
        await ask(page, reader, { params: { id: "mergedIntoAnna" } }),
      ).toMatchObject({ node: { id: "anna", name: "Anna Nowak" } });
    }
  });

  it("keeps its history for a signed in reader", async () => {
    const history = await ask(revisionsByNode, "signed in", {
      query: { nodeId: "mergedIntoAnna" },
    });
    expect(JSON.stringify(history)).toContain("A. Nowak");
  });

  it("keeps the notes left on it, under its name, and those on a removed page go to nobody", async () => {
    const { notes } = (await ask(articleNotes, "signed in", {
      params: { id: "article" },
    })) as { notes: Doc[] };
    expect(
      Object.fromEntries(notes.map((note) => [note.nodeId, note.nodeName])),
    ).toEqual({ mergedIntoAnna: "A. Nowak" });
  });
});

describe("a draft", () => {
  const handovers = (reader: Reader) =>
    ask(successions, reader, { query: { personId: "draft" } });

  it("has no handovers for a logged out reader", async () => {
    expect(await handovers("logged out")).toEqual({ posts: [], hidden: 0 });
  });

  it("has them for whoever is signed in", async () => {
    for (const reader of ["signed in", "admin"] as const) {
      expect(await handovers(reader)).toMatchObject({
        posts: [
          { companyName: "MPWiK", successor: { personName: "Anna Nowak" } },
          { companyName: "MPWiK", predecessor: { personName: "Anna Nowak" } },
        ],
      });
    }
  });

  it("is on a region's page for whoever is signed in", async () => {
    const request = { params: { id: "teryt2215" } };
    const named = async (reader: Reader) =>
      ((await ask(region, reader, request)) as { people: Doc[] }).people.map(
        (each) => each.name,
      );
    expect(await named("logged out")).toEqual(["Anna Nowak"]);
    for (const reader of ["signed in", "admin"] as const) {
      expect(await named(reader)).toEqual(["Anna Nowak", `Ewa ${DRAFT}`]);
    }
  });

  it("is a page for whoever is signed in", async () => {
    const request = { params: { id: "draft" } };
    expect(await ask(page, "logged out", request)).toBe(404);
    for (const reader of ["signed in", "admin"] as const) {
      expect(await ask(page, reader, request)).toMatchObject({
        node: { name: `Ewa ${DRAFT}`, published: false },
      });
    }
  });
});
