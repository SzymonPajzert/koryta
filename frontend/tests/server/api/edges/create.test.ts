import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../../server/api/edges/create.post";
import { recordAudit } from "../../../../server/utils/audit";
import { getUser } from "../../../../server/utils/auth";
import {
  BLOG_EDITOR_ONLY,
  BLOG_URL_NOT_A_SOURCE,
} from "../../../../shared/blog";

/** Every document, keyed by `collection/id`. */
let stored: Record<string, Record<string, unknown> | undefined> = {};
let writes: { path: string; data: Record<string, unknown> }[] = [];
/** Partial updates, which is how a fact is told what it became. */
let updates: { path: string; data: Record<string, unknown> }[] = [];

function docRef(collection: string, id: string) {
  const path = `${collection}/${id}`;
  return {
    id,
    path,
    parent: { id: collection },
    get: vi.fn(async () => ({
      id,
      exists: stored[path] !== undefined,
      data: () => stored[path],
    })),
    update: vi.fn(async (data: Record<string, unknown>) => {
      updates.push({ path, data });
    }),
  };
}

let generated = 0;

const mockDb = {
  collection: vi.fn((collection: string) => ({
    doc: vi.fn((id?: string) =>
      docRef(collection, id ?? `generated-${++generated}`),
    ),
    where: vi.fn((field: string, _op: string, value: unknown) => ({
      get: vi.fn(async () => ({
        docs: Object.entries(stored)
          .filter(
            ([path, data]) =>
              path.startsWith(`${collection}/`) && data?.[field] === value,
          )
          .map(([path, data]) => ({
            id: path.slice(collection.length + 1),
            data: () => data,
          })),
      })),
    })),
  })),
  getAll: vi.fn((...refs: ReturnType<typeof docRef>[]) =>
    Promise.all(refs.map((ref) => ref.get())),
  ),
  batch: vi.fn(() => ({
    set: vi.fn((ref: { path: string }, data: Record<string, unknown>) => {
      writes.push({ path: ref.path, data });
      stored[ref.path] = data;
    }),
    update: vi.fn((ref: { path: string }, data: Record<string, unknown>) => {
      updates.push({ path: ref.path, data });
    }),
    commit: vi.fn(async () => {}),
  })),
};

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(() => mockDb),
  Timestamp: class {
    toMillis() {
      return 0;
    }
    static now() {
      return new this();
    }
  },
  FieldValue: {
    delete: () => "delete",
    arrayUnion: (...values: unknown[]) => ({ arrayUnion: values }),
  },
}));
vi.mock("firebase-admin/app", () => ({ getApp: vi.fn() }));

const { mockEstablished } = vi.hoisted(() => ({
  /** Whether the caller is an administrator past their trial. */
  mockEstablished: vi.fn(async () => true),
}));
vi.mock("../../../../server/utils/contributors", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("../../../../server/utils/contributors")
  >()),
  isEstablishedAdmin: mockEstablished,
}));
vi.mock("../../../../server/utils/auth", () => ({
  getUser: vi.fn().mockResolvedValue({ uid: "reader-uid" }),
}));
vi.mock("../../../../server/utils/audit", () => ({ recordAudit: vi.fn() }));
const { mockFileApprovedParties } = vi.hoisted(() => ({
  mockFileApprovedParties: vi.fn(async () => [] as string[]),
}));
vi.mock("../../../../server/utils/pageParties", () => ({
  fileApprovedParties: mockFileApprovedParties,
}));

let body: Record<string, unknown> = {};

vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) => err;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
});
globalThis.readBody = vi.fn(async () => body);
const clearCache = vi.fn(async () => {});
// eslint-disable-next-line @typescript-eslint/no-explicit-any
globalThis.useStorage = (() => ({ clear: clearCache })) as any;

const edgeWrites = () =>
  writes.filter((write) => write.path.startsWith("edges/"));
const revisionWrites = () =>
  writes.filter((write) => write.path.startsWith("revisions/"));

describe("POST /api/edges/create", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    generated = 0;
    writes = [];
    updates = [];
    stored = {};
    body = {};
  });

  it("writes a relation as a draft", async () => {
    body = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      name: "prezes",
    };
    const result = await handler({} as never);

    expect(result.created).toBe(true);
    expect(edgeWrites()[0]?.data).toMatchObject({
      source: "person-1",
      target: "place-1",
      type: "employed",
      published: false,
    });
  });

  it("lands the same relation stated twice on one document", async () => {
    // Promoting the same extracted fact twice is a button that does this, and
    // the form could always be submitted twice. Two documents saying one thing
    // is what every count and every graph then drew twice.
    body = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      name: "prezes",
      start_date: "2020-01-01",
    };
    const first = await handler({} as never);
    writes = [];
    const second = await handler({} as never);

    expect(second.id).toBe(first.id);
    expect(second.created).toBe(false);
    expect(edgeWrites()).toHaveLength(0);
  });

  it("does not overwrite a relation that is already live", async () => {
    body = { source: "person-1", target: "place-1", type: "employed" };
    const first = await handler({} as never);
    // An admin has since published it.
    stored[`edges/${first.id}`] = {
      ...stored[`edges/${first.id}`],
      published: true,
    };

    writes = [];
    const second = await handler({} as never);

    expect(second.created).toBe(false);
    expect(stored[`edges/${first.id}`]!.published).toBe(true);
  });

  it("tells two employment spells apart by their start date", async () => {
    body = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      name: "prezes",
      start_date: "2015-01-01",
    };
    const first = await handler({} as never);

    body = { ...body, start_date: "2022-01-01" };
    const second = await handler({} as never);

    expect(second.id).not.toBe(first.id);
    expect(second.created).toBe(true);
  });

  it("refuses a type that is not a declared relation", async () => {
    // It used to accept any truthy string, storing an edge nothing renders and
    // no migration knows about.
    body = { source: "a", target: "b", type: "wspolpracuje" };
    await expect(handler({} as never)).rejects.toThrow();
  });

  it("refuses an election position that is not one", async () => {
    body = {
      source: "person-1",
      target: "region-1",
      type: "election",
      position: "Krolowa",
    };
    await expect(handler({} as never)).rejects.toThrow();
  });

  it("still accepts the blank position the form sends for an empty box", async () => {
    body = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      position: "",
    };
    await expect(handler({} as never)).resolves.toMatchObject({
      created: true,
    });
  });

  it("records a win on a candidacy and nowhere else", async () => {
    body = {
      source: "person-1",
      target: "region-1",
      type: "election",
      elected: true,
    };
    await handler({} as never);
    expect(edgeWrites()[0]?.data.elected).toBe(true);

    // The dialog keeps its fields across a change of mind, so a box ticked on
    // a region can still be riding along once the reader has picked a company.
    writes = [];
    body = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      elected: true,
    };
    await handler({} as never);
    expect(edgeWrites()[0]?.data).not.toHaveProperty("elected");
  });

  it("keeps why a mandate ended with the day it did, on a candidacy only", async () => {
    const reasonOf = async (fields: Record<string, unknown>) => {
      writes = [];
      body = {
        source: "person-1",
        target: "region-1",
        end_reason: " odwołanie w referendum ",
        ...fields,
      };
      await handler({} as never);
      return edgeWrites()[0]?.data.end_reason;
    };

    const end_date = "2025-05-11";
    expect(await reasonOf({ type: "election", end_date })).toBe(
      "odwołanie w referendum",
    );
    expect(
      await reasonOf({ type: "election", start_date: "2024-01-01" }),
    ).toBeUndefined();
    expect(await reasonOf({ type: "employed", end_date })).toBeUndefined();
  });

  it("keeps the cited article on the relation", async () => {
    body = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      references: ["article-1"],
    };
    await handler({} as never);

    expect(edgeWrites()[0]?.data.references).toEqual(["article-1"]);
  });

  it("does not take a blog post of ours as a source", async () => {
    stored["nodes/article-1"] = { type: "article", name: "Artykuł" };
    stored["nodes/post-1"] = {
      type: "article",
      name: "Wzór grupy",
      blog: { slug: "wzor-grupy" },
      published: true,
    };
    body = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      references: ["article-1", "post-1"],
    };

    await expect(handler({} as never)).rejects.toMatchObject({
      statusCode: 422,
      message: BLOG_URL_NOT_A_SOURCE,
    });
    expect(edgeWrites()).toHaveLength(0);
  });

  it("leaves a blog post's group to the blog editor, from either end", async () => {
    // Pointing at a post, a mention would make it a hub joining its group.
    stored["nodes/post-1"] = {
      type: "article",
      name: "Wzór grupy",
      blog: { slug: "wzor-grupy" },
    };
    stored["nodes/person-1"] = { type: "person", name: "Anna Nowak" };

    for (const [source, target] of [
      ["post-1", "person-1"],
      ["person-1", "post-1"],
    ]) {
      body = { source, target, type: "mentions" };
      await expect(handler({} as never)).rejects.toMatchObject({
        statusCode: 409,
        message: BLOG_EDITOR_ONLY,
      });
    }
    expect(edgeWrites()).toHaveLength(0);

    // Every other relation of the person is written as ever.
    body = { source: "person-1", target: "place-1", type: "employed" };
    expect((await handler({} as never)).created).toBe(true);
  });

  it("still takes a mention between a plain article and a person", async () => {
    stored["nodes/article-1"] = { type: "article", name: "Artykuł" };
    body = { source: "article-1", target: "person-1", type: "mentions" };

    expect((await handler({} as never)).created).toBe(true);
  });

  it("does not tag a blog post into a topic", async () => {
    // Tagged, a post would draw its whole group into the topic's graph.
    stored["nodes/post-1"] = {
      type: "article",
      name: "Wzór grupy",
      blog: { slug: "wzor-grupy" },
    };
    stored["nodes/topic-1"] = { type: "topic", name: "Temat" };
    body = { source: "post-1", target: "topic-1", type: "tagged" };

    await expect(handler({} as never)).rejects.toMatchObject({
      statusCode: 409,
      message: BLOG_EDITOR_ONLY,
    });
    expect(edgeWrites()).toHaveLength(0);

    // A plain article is tagged as ever.
    stored["nodes/article-1"] = { type: "article", name: "Artykuł" };
    body = { source: "article-1", target: "topic-1", type: "tagged" };
    expect((await handler({} as never)).created).toBe(true);
  });

  describe("made from an extracted fact", () => {
    // „Utwórz powiązanie” names the fact it was clicked on, so every card that
    // draws the fact can say it is already in the graph rather than offer it
    // to the next reader, who picks the far end afresh.
    const promotion = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      name: "prezes",
      extraction: "fact-1",
    };

    beforeEach(() => {
      // An employment matched to person-1, and the company it is promoted to.
      stored["extractions/fact-1"] = {
        fact_type: "employment",
        personNodeId: "person-1",
      };
      stored["nodes/place-1"] = { type: "place", name: "Spółka Wodna" };
    });

    it("tells the fact which relation it became", async () => {
      body = promotion;
      const result = await handler({} as never);

      expect(result.created).toBe(true);
      expect(updates).toEqual([
        {
          path: "extractions/fact-1",
          data: { promotedEdgeIds: { arrayUnion: [result.id] } },
        },
      ]);
    });

    it("tells it too when the relation was already there", async () => {
      // Somebody's „Dodaj” on the person's page, or an earlier promotion:
      // nothing new is written, but the fact does stand for that relation.
      body = promotion;
      const first = await handler({} as never);
      writes = [];
      updates = [];

      const second = await handler({} as never);

      expect(second).toEqual({ id: first.id, created: false });
      expect(edgeWrites()).toHaveLength(0);
      expect(updates).toEqual([
        {
          path: "extractions/fact-1",
          data: { promotedEdgeIds: { arrayUnion: [first.id] } },
        },
      ]);
    });

    it("leaves the fact alone when that relation was removed, and says so", async () => {
      // An administrator took it off the graph. Marking the fact would have
      // its card point at a relation that is not there, and writing it again
      // would undo the removal with nobody reviewing it.
      body = promotion;
      const first = await handler({} as never);
      stored[`edges/${first.id}`] = {
        ...stored[`edges/${first.id}`],
        deleted: true,
      };
      writes = [];
      updates = [];

      const second = await handler({} as never);

      expect(second).toEqual({ id: first.id, created: false, deleted: true });
      expect(edgeWrites()).toHaveLength(0);
      expect(updates).toHaveLength(0);
    });

    it("refuses a fact about somebody else, and writes nothing", async () => {
      stored["extractions/fact-1"] = {
        fact_type: "employment",
        personNodeId: "person-2",
      };
      body = promotion;

      await expect(handler({} as never)).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(edgeWrites()).toHaveLength(0);
      expect(updates).toHaveLength(0);
    });

    it("refuses a relation of another kind than the fact becomes", async () => {
      // An employment becomes `employed`; a `connection` to whatever id a
      // request names would mark it by a relation it could never have been.
      body = { ...promotion, type: "connection", target: "person-9" };
      stored["nodes/person-9"] = { type: "person" };

      await expect(handler({} as never)).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(edgeWrites()).toHaveLength(0);
      expect(updates).toHaveLength(0);
    });

    it("refuses a fact of a kind that becomes no relation", async () => {
      stored["extractions/fact-1"] = {
        fact_type: "party_membership",
        personNodeId: "person-1",
      };
      body = promotion;

      await expect(handler({} as never)).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(updates).toHaveLength(0);
    });

    it("refuses a far end that is not in the graph, or not of the kind asked for", async () => {
      body = { ...promotion, target: "does-not-exist" };
      await expect(handler({} as never)).rejects.toMatchObject({
        statusCode: 400,
      });

      stored["nodes/person-9"] = { type: "person" };
      body = { ...promotion, target: "person-9" };
      await expect(handler({} as never)).rejects.toMatchObject({
        statusCode: 400,
      });

      expect(edgeWrites()).toHaveLength(0);
      expect(updates).toHaveLength(0);
    });

    it("refuses a fact that is not there", async () => {
      delete stored["extractions/fact-1"];
      body = promotion;

      await expect(handler({} as never)).rejects.toMatchObject({
        statusCode: 400,
      });
      expect(edgeWrites()).toHaveLength(0);
    });

    it("touches no fact when none is named", async () => {
      body = { ...promotion, extraction: undefined };
      await handler({} as never);

      expect(updates).toHaveLength(0);
    });
  });

  describe("asked to publish the relation", () => {
    const ask = {
      source: "person-1",
      target: "place-1",
      type: "employed",
      name: "prezes",
      publish: true,
    };

    function asAdmin(claims: Record<string, boolean> = {}) {
      vi.mocked(getUser).mockResolvedValueOnce({
        uid: "admin-uid",
        admin: true,
        ...claims,
      } as never);
    }

    beforeEach(() => {
      stored["nodes/person-1"] = { name: "Jan Testowy", published: true };
      stored["nodes/place-1"] = { name: "Spółka Wodna", published: true };
    });

    function expectDraft() {
      expect(edgeWrites()).toHaveLength(1);
      expect(edgeWrites()[0]!.data).toMatchObject({ published: false });
      expect(edgeWrites()[0]!.data).not.toHaveProperty("revision_id");
      expect(revisionWrites()[0]!.data).toMatchObject({ status: "pending" });
      expect(recordAudit).not.toHaveBeenCalled();
      expect(mockFileApprovedParties).not.toHaveBeenCalled();
      expect(clearCache).not.toHaveBeenCalled();
    }

    it("puts an admin's live, approved in the same write", async () => {
      asAdmin();
      body = ask;
      const { id } = await handler({} as never);

      const [revision] = revisionWrites();
      expect(revision!.data).toMatchObject({
        status: "approved",
        review_user: "admin-uid",
        node_id: id,
      });
      const [edge] = edgeWrites();
      expect(edge!.data.published).toBe(true);
      expect((edge!.data.revision_id as { path: string }).path).toBe(
        revision!.path,
      );
      expect(recordAudit).toHaveBeenCalledWith(
        mockDb,
        expect.objectContaining({
          action: "publish",
          collection: "edges",
          target_id: id,
          user: "admin-uid",
        }),
        expect.anything(),
      );
      expect(clearCache).toHaveBeenCalled();
    });

    it("leaves a trial admin's a draft (decision on 2026-12-29)", async () => {
      asAdmin({ newAdmin: true });
      mockEstablished.mockResolvedValueOnce(false);
      body = ask;
      await handler({} as never);

      expectDraft();
    });

    it("brings a candidacy's parties onto the person's page", async () => {
      // The data as filed, whichever way it goes live: as it is added, or as
      // the draft it already was.
      stored["nodes/region-1"] = { name: "Przykładowo", published: true };
      const run = {
        ...ask,
        target: "region-1",
        type: "election",
        name: "kandydatura",
        party: "PSL",
        position: "Rada gminy",
      };
      asAdmin();
      body = run;
      const { id } = await handler({} as never);

      expect(mockFileApprovedParties).toHaveBeenCalledWith(
        mockDb,
        expect.objectContaining({ uid: "admin-uid" }),
        [
          {
            id,
            data: expect.objectContaining({ source: "person-1", party: "PSL" }),
          },
        ],
      );

      mockFileApprovedParties.mockClear();
      stored[`edges/${id}`] = { ...stored[`edges/${id}`], published: false };
      asAdmin();
      await handler({} as never);

      expect(mockFileApprovedParties).toHaveBeenCalledWith(
        mockDb,
        expect.objectContaining({ uid: "admin-uid" }),
        [{ id, data: expect.objectContaining({ party: "PSL" }) }],
      );
    });

    it("leaves an admin's a draft when they did not ask", async () => {
      asAdmin();
      body = { ...ask, publish: false };
      await handler({} as never);

      expectDraft();
    });

    it("leaves a reader's a draft whatever they send", async () => {
      body = ask;
      await handler({} as never);

      expectDraft();
    });

    it.each([
      ["a draft", { name: "Spółka Wodna", published: false }],
      ["removed", { name: "Spółka Wodna", published: true, deleted: true }],
      ["not there", undefined],
    ])("leaves it a draft when an end is %s", async (_, end) => {
      stored["nodes/place-1"] = end;
      asAdmin();
      body = ask;
      await handler({} as never);

      expectDraft();
    });

    it("publishes the draft already stored, as it stands", async () => {
      body = { ...ask, publish: undefined };
      const { id } = await handler({} as never);
      writes = [];

      asAdmin();
      body = ask;
      const again = await handler({} as never);

      expect(again).toEqual({ id, created: false });
      expect(writes).toHaveLength(0);
      expect(updates).toContainEqual({
        path: `edges/${id}`,
        data: expect.objectContaining({ published: true }),
      });
    });

    it.each([
      ["joins another page since a split", { source: "person-2" }, {}],
      ["lacks the end that was typed", {}, { end_date: "2021-03-01" }],
      ["lacks the source that was typed", {}, { references: ["article-1"] }],
    ])("leaves a stored draft one when it %s", async (_, onFile, typed) => {
      body = { ...ask, publish: undefined };
      const { id } = await handler({} as never);
      stored[`edges/${id}`] = { ...stored[`edges/${id}`], ...onFile };
      updates = [];

      asAdmin();
      body = { ...ask, ...typed };
      expect(await handler({} as never)).toEqual({ id, created: false });

      expect(updates).toHaveLength(0);
      expect(recordAudit).not.toHaveBeenCalled();
    });

    it("brings no removed relation back", async () => {
      body = { ...ask, publish: undefined };
      const { id } = await handler({} as never);
      stored[`edges/${id}`] = { ...stored[`edges/${id}`], deleted: true };
      writes = [];

      asAdmin();
      body = ask;
      const again = await handler({} as never);

      expect(again).toEqual({ id, created: false, deleted: true });
      expect(writes).toHaveLength(0);
      expect(updates).toHaveLength(0);
    });
  });
});
