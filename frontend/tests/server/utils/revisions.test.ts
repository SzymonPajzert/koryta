import {
  describe,
  it,
  expect,
  vi,
  beforeAll,
  afterAll,
  beforeEach,
} from "vitest";
import {
  applyRevision,
  createRevisionTransaction,
  holdsRevision,
  INTERNAL_FIELDS,
  proposalId,
  proposeRevisionTransaction,
  revisionChangesNothing,
  sameStoredValue,
  sanitizeFirestoreData,
  withSeededNodeStats,
  withoutInternalFields,
} from "../../../server/utils/revisions";
import { skippedChangeFields } from "../../../shared/revisionChanges";
import { updated } from "../updated";
import type {
  Firestore,
  WriteBatch,
  DocumentReference,
} from "firebase-admin/firestore";
import { FieldValue } from "firebase-admin/firestore";

vi.mock("firebase-admin/firestore", () => {
  return {
    Timestamp: {
      now: vi.fn(() => ({ toMillis: () => 1234567890 })),
    },
    FieldValue: { delete: vi.fn(() => "<delete>") },
    // the rest are types and don't need mocking at runtime
  };
});

// Mock Firestore
const mockGet = vi.fn();
const mockWhere = vi.fn().mockReturnThis();
const mockCollection = vi.fn().mockReturnValue({
  where: mockWhere,
  get: mockGet,
  doc: vi.fn(),
});
const mockBatch = {
  set: vi.fn(),
} as unknown as WriteBatch;

const mockDb = {
  collection: mockCollection,
  batch: vi.fn().mockReturnValue(mockBatch),
} as unknown as Firestore;

describe("sanitizeFirestoreData", () => {
  it("keeps a top-level array field an array", () => {
    // The whole point: `parties` is queried with array-contains-any, which
    // matches nothing against a map and does not raise.
    expect(sanitizeFirestoreData({ parties: ["PiS", "PSL"] })).toEqual({
      parties: ["PiS", "PSL"],
    });
  });

  it("keeps an empty array an array", () => {
    // `{}` would not match the "no party" filter either, which looks for
    // `parties == []`.
    expect(sanitizeFirestoreData({ parties: [] })).toEqual({ parties: [] });
  });

  it("keeps arrays nested inside objects arrays", () => {
    expect(sanitizeFirestoreData({ note: { sources: ["a", "b"] } })).toEqual({
      note: { sources: ["a", "b"] },
    });
  });

  it("rewrites an array directly inside an array as a map", () => {
    // Firestore has no array-of-arrays, so this one really cannot be stored.
    expect(sanitizeFirestoreData({ grid: [["a", "b"], ["c"]] })).toEqual({
      grid: [{ 0: "a", 1: "b" }, { 0: "c" }],
    });
  });

  it("keeps an array of objects, including their own arrays", () => {
    expect(
      sanitizeFirestoreData({
        sources: [{ url: "u", tags: ["x"] }],
      }),
    ).toEqual({ sources: [{ url: "u", tags: ["x"] }] });
  });

  it("drops undefined and null fields", () => {
    expect(sanitizeFirestoreData({ a: 1, b: undefined, c: null })).toEqual({
      a: 1,
    });
  });

  it("drops undefined and null array elements rather than leaving holes", () => {
    // Firestore rejects an undefined element outright.
    expect(sanitizeFirestoreData({ tags: ["a", null, "b"] })).toEqual({
      tags: ["a", "b"],
    });
  });

  it("leaves primitives alone", () => {
    expect(sanitizeFirestoreData({ n: 1, s: "x", b: false })).toEqual({
      n: 1,
      s: "x",
      b: false,
    });
  });

  // A Firestore value type is an object, but it is a value: taken apart into
  // its private fields it becomes a map, and a map is not a timestamp to sort
  // on, not a reference to follow, and not a `toDate()` anybody can call. Every
  // article node written through `ensureArticleNode` carried a `publishedDate`
  // decomposed this way. Told apart by prototype, so this covers the whole
  // family rather than the three the SDK happens to export today.
  class FakeTimestamp {
    constructor(
      readonly _seconds: number,
      readonly _nanoseconds: number,
    ) {}
    toDate() {
      return new Date(this._seconds * 1000);
    }
  }

  it("keeps a Firestore value type whole rather than storing its fields", () => {
    const stamp = new FakeTimestamp(1_700_000_000, 0);
    const result = sanitizeFirestoreData({ publishedDate: stamp }) as {
      publishedDate: FakeTimestamp;
    };
    expect(result.publishedDate).toBe(stamp);
    expect(result.publishedDate).toBeInstanceOf(FakeTimestamp);
  });

  it("keeps one nested inside an object and inside an array", () => {
    const stamp = new FakeTimestamp(1_700_000_000, 0);
    const result = sanitizeFirestoreData({
      meta: { fetchedAt: stamp },
      spells: [{ start: stamp }],
    }) as {
      meta: { fetchedAt: FakeTimestamp };
      spells: { start: FakeTimestamp }[];
    };
    expect(result.meta.fetchedAt).toBe(stamp);
    expect(result.spells[0]!.start).toBe(stamp);
  });

  it("still descends into a plain object that merely looks like one", () => {
    // The guard is about the prototype, not the field names - a map that came
    // off `doc.data()` with these keys is still a map to sanitize.
    expect(
      sanitizeFirestoreData({
        publishedDate: { _seconds: 1, _nanoseconds: 2, gone: undefined },
      }),
    ).toEqual({ publishedDate: { _seconds: 1, _nanoseconds: 2 } });
  });
});

/** A stand-in for a Firestore document reference. `parent` is what says which
 * collection the document is in, and the revision records it. */
function targetRefIn(collection: string, id: string) {
  return { id, parent: { id: collection } } as DocumentReference;
}

const nodeRef = (id: string) => targetRefIn("nodes", id);

describe("createRevisionTransaction", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(mockCollection().doc).mockReturnValue({
      id: "new-rev-id",
    } as unknown as DocumentReference);
  });

  it("should create a revision and NOT update head when updateHead=false", () => {
    const user = { uid: "test-user" };
    const targetRef = nodeRef("node-1");
    const data = { title: "New Title" };

    createRevisionTransaction(mockDb, mockBatch, user, targetRef, data);

    // Should create revision
    expect(mockCollection).toHaveBeenCalledWith("revisions");
    expect(mockBatch.set).toHaveBeenCalledTimes(2);
    // Verify first call is setting revision
    const firstCallArgs = vi.mocked(mockBatch.set).mock.calls[0];
    expect(firstCallArgs[1]).toMatchObject({
      node_id: "node-1",
      data: data,
      update_user: "test-user",
    });
    // Without approve/published the target document is the data, plus the
    // counters every node has to carry to be found at all - see
    // `withSeededNodeStats`.
    const targetData = vi.mocked(mockBatch.set).mock.calls[1][1];
    expect(targetData).toEqual({
      ...data,
      stats: { nodeGroupSize: 0, isApproved: false },
    });
  });

  it("should set revision_id on the target but not in the revision data when approving", () => {
    const user = { uid: "test-user" };
    const targetRef = nodeRef("node-1");
    const data = { title: "New Title" };

    createRevisionTransaction(mockDb, mockBatch, user, targetRef, data, {
      approve: true,
    });

    const revisionDoc = vi.mocked(mockBatch.set).mock.calls[0][1] as {
      data: Record<string, unknown>;
    };
    expect(revisionDoc.data).not.toHaveProperty("revision_id");

    const targetData = vi.mocked(mockBatch.set).mock.calls[1][1] as Record<
      string,
      unknown
    >;
    expect(targetData.revision_id).toEqual({ id: "new-rev-id" });
  });

  it("should write the published flag onto the target document", () => {
    const user = { uid: "test-user" };
    const targetRef = nodeRef("node-1");
    const data = { title: "New Title" };

    createRevisionTransaction(mockDb, mockBatch, user, targetRef, data, {
      approve: true,
      published: false,
    });

    const revisionDoc = vi.mocked(mockBatch.set).mock.calls[0][1] as {
      data: Record<string, unknown>;
    };
    expect(revisionDoc.data).not.toHaveProperty("published");

    const targetData = vi.mocked(mockBatch.set).mock.calls[1][1] as Record<
      string,
      unknown
    >;
    expect(targetData.published).toBe(false);
  });

  it("records which collection the revision is for", () => {
    // `node_id` holds the target's id whether the target is a node or an edge,
    // so without this a reviewer applying an edge revision writes it onto a
    // node that does not exist.
    const user = { uid: "test-user" };
    const data = { source: "node-1", target: "node-2", type: "employed" };

    createRevisionTransaction(
      mockDb,
      mockBatch,
      user,
      targetRefIn("edges", "edge-1"),
      data,
    );

    expect(vi.mocked(mockBatch.set).mock.calls[0][1]).toMatchObject({
      node_id: "edge-1",
      collection: "edges",
    });
    // `stats.nodeGroupSize` is a node's search ranking; an edge has no name to
    // be found by and nothing reads a counter on one.
    expect(vi.mocked(mockBatch.set).mock.calls[1][1]).not.toHaveProperty(
      "stats",
    );
  });

  describe("withSeededNodeStats", () => {
    it("seeds a facts count on a person", () => {
      // /eksploruj/tabela orders by it, and Firestore drops a document that
      // lacks the ordered field rather than sorting it last.
      const seeded = withSeededNodeStats({ type: "person", name: "A" });
      expect(seeded.stats).toEqual({
        nodeGroupSize: 0,
        isApproved: false,
        factsCount: 0,
      });
    });

    it("seeds none on a company", () => {
      // An extracted fact is matched to a person node and to nothing else, so
      // a zero here would be a field written onto every company and region to
      // state what is true of them by construction.
      const seeded = withSeededNodeStats({ type: "place", name: "Orlen" });
      expect(seeded.stats).toEqual({ nodeGroupSize: 0, isApproved: false });
    });

    it("leaves a count that has already been taken alone", () => {
      const seeded = withSeededNodeStats({
        type: "person",
        stats: { factsCount: 9 },
      });
      expect((seeded.stats as { factsCount: number }).factsCount).toBe(9);
    });
  });

  describe("updating a document that already exists", () => {
    /** A published person as the export has them: the data a revision states,
     * and the fields the node owns and no revision carries. */
    const stored = {
      name: "Krystian Probierz",
      type: "person",
      published: true,
      revision_id: { id: "old-rev" },
      votes: { interesting: 3 },
      nameChunksLower: ["k", "kr"],
      stats: {
        isApproved: true,
        notesCount: 2,
        factsCount: 6,
        nodeGroupSize: 4,
        edges: { all: {}, approved: {} },
      },
    };

    /** What `set` was told to write to the node. */
    function targetWrite(
      options: Parameters<typeof createRevisionTransaction>[5],
    ) {
      createRevisionTransaction(
        mockDb,
        mockBatch,
        { uid: "test-user" },
        nodeRef("node-1"),
        { name: "Krystian Probierz", type: "person", parties: ["PiS"] },
        options,
      );
      return vi.mocked(mockBatch.set).mock.calls[1][1] as Record<
        string,
        unknown
      >;
    }

    it("keeps the stats the listings filter on", () => {
      // `/api/nodes` filters on `stats.isApproved == true`, and a Firestore
      // equality filter does not match a document that lacks the field at all -
      // so dropping this took a re-ingested person out of every listing while
      // leaving their page up.
      expect(targetWrite({ approve: true, stored }).stats).toEqual(
        stored.stats,
      );
    });

    it("keeps the votes cast on the document", () => {
      expect(targetWrite({ approve: true, stored }).votes).toEqual(
        stored.votes,
      );
    });

    it("keeps the page's visibility without being told it", () => {
      // The caller says what changed, not who may see it.
      expect(targetWrite({ approve: true, stored }).published).toBe(true);
    });

    it("lets the caller override the stored visibility", () => {
      // Publishing or hiding a document is exactly this decision.
      expect(
        targetWrite({ approve: true, stored, published: false }).published,
      ).toBe(false);
    });

    it("does not let a revision restore a stale count over the live one", () => {
      // Revisions written before the internal fields were stripped out carry a
      // snapshot of them. The document owns those fields; the revision does not
      // get to speak for them.
      createRevisionTransaction(
        mockDb,
        mockBatch,
        { uid: "test-user" },
        nodeRef("node-1"),
        { name: "Krystian Probierz", stats: { notesCount: 99 } },
        { approve: true, stored },
      );
      const targetData = vi.mocked(mockBatch.set).mock.calls[1][1] as Record<
        string,
        unknown
      >;
      expect(targetData.stats).toEqual(stored.stats);
    });

    it("keeps a removed page removed", () => {
      // An approved removal is a decision, and a scraper re-run is not a review
      // of it. `pageIsPublic` reads `deleted` too, so losing it would put the
      // page back up.
      const removed = { ...stored, deleted: true, delete_reason: "duplicate" };
      const targetData = targetWrite({ approve: true, stored: removed });
      expect(targetData.deleted).toBe(true);
      expect(targetData.delete_reason).toBe("duplicate");
    });

    it("carries nothing when there is no stored document to carry from", () => {
      // A document being created owns nothing yet, beyond the counters seeded
      // for it so that it can be found.
      expect(targetWrite({ approve: true, published: true })).toEqual({
        name: "Krystian Probierz",
        type: "person",
        parties: ["PiS"],
        revision_id: { id: "new-rev-id" },
        published: true,
        stats: { nodeGroupSize: 0, isApproved: true, factsCount: 0 },
      });
    });

    it("seeds the counters that decide whether a new node can be found", () => {
      // Not cosmetic, and not only the proposal form's problem: /api/search
      // orders by `stats.nodeGroupSize` and Firestore drops any document that
      // lacks the ordered field, so a person the scrapers had just ingested had
      // a page nobody could search their way to. Zero says "not counted yet";
      // `computeNodes` replaces it with the real group size.
      const created = targetWrite({ automatic: true, published: false });
      expect(created.stats).toEqual({
        nodeGroupSize: 0,
        isApproved: false,
        // A person, so the counter /eksploruj/tabela's „Liczba faktów” sort
        // orders by is seeded too: that `orderBy` drops a document without the
        // field rather than sorting it last.
        factsCount: 0,
      });
    });

    it("fills in a counter an existing document is missing", () => {
      // The nodes written before this was seeded keep arriving here on every
      // re-ingest; repairing them in passing is free and stops the count from
      // growing back between migration runs.
      const incomplete = {
        ...stored,
        stats: { isApproved: true, notesCount: 2 },
      };
      expect(targetWrite({ approve: true, stored: incomplete }).stats).toEqual({
        isApproved: true,
        notesCount: 2,
        nodeGroupSize: 0,
        factsCount: 0,
      });
    });

    it("still states the change itself", () => {
      // The carry-over is of what the node owns, not of what it said.
      expect(targetWrite({ approve: true, stored }).parties).toEqual(["PiS"]);
    });
  });
});

describe("applyRevision", () => {
  const user = { uid: "reviewer" };
  const revisionRef = { id: "rev-2" } as unknown as DocumentReference;

  /** The batch the latest `approveOver` wrote into. */
  let batch: {
    set: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
    commit: ReturnType<typeof vi.fn>;
  };

  /** The audit entries that batch filed, in order. The fake hands the target's
   * ref back for every collection, so they are told apart by their shape. */
  function writtenAudit() {
    return batch.set.mock.calls
      .map((call) => call[1] as Record<string, unknown>)
      .filter((written) => "action" in written);
  }

  /** Approve `revision` over a target that currently holds `stored`, and
   * return what the target says then. */
  async function approveOver(
    stored: Record<string, unknown>,
    data: Record<string, unknown>,
    publish?: boolean,
    overwriteNewer?: string[],
  ) {
    batch = { set: vi.fn(), update: vi.fn(), commit: vi.fn() };
    const targetRef = {
      id: "node-1",
      parent: { id: "nodes" },
      get: vi.fn().mockResolvedValue({ exists: true, data: () => stored }),
    };
    const db = {
      collection: vi.fn(() => ({ doc: vi.fn(() => targetRef) })),
      batch: vi.fn(() => batch),
    } as unknown as Firestore;

    await applyRevision(
      db,
      revisionRef,
      { node_id: "node-1", collection: "nodes", data } as never,
      user,
      { publish, overwriteNewer },
    );
    const write = batch.update.mock.calls.find(([ref]) => ref === targetRef);
    return write ? updated(stored, write[1], "<delete>") : stored;
  }

  it("keeps the counters and votes the node owns", async () => {
    // The same carry `createRevisionTransaction` makes, through the same
    // function - the two writing the same document by different rules is how
    // `stats` came to be dropped by one of them.
    const written = await approveOver(
      { stats: { isApproved: true, notesCount: 2 }, votes: { interesting: 3 } },
      { name: "Krystian Probierz" },
    );
    expect(written.stats).toMatchObject({ isApproved: true, notesCount: 2 });
    expect(written.votes).toEqual({ interesting: 3 });
  });

  it("writes nothing the approval does not change", async () => {
    // Written whole, a page put up or voted on since it was read went back to
    // how it was.
    const stats = { isApproved: false, nodeGroupSize: 1, notesCount: 2 };
    await approveOver(
      { name: "Krystian", content: "", published: false, stats },
      { name: "Krystian Probierz" },
    );
    expect(batch.update.mock.calls[0]![1]).toEqual({
      name: "Krystian Probierz",
      content: "<delete>",
      revision_id: revisionRef,
    });
    expect(batch.set).toHaveBeenCalledTimes(1);
  });

  it("writes nothing onto a page that says the revision already", async () => {
    // Firestore refuses an update without a field, so a second press on
    // „Zatwierdź” would end in an error.
    await approveOver(
      {
        name: "Krystian Probierz",
        published: true,
        revision_id: revisionRef,
        stats: { isApproved: true, nodeGroupSize: 1 },
      },
      { name: "Krystian Probierz" },
    );
    expect(batch.update.mock.calls).toEqual([
      [revisionRef, expect.objectContaining({ status: "approved" })],
    ]);
    expect(batch.commit).toHaveBeenCalledTimes(1);
  });

  it("points the node at the revision being approved", async () => {
    const written = await approveOver({}, { name: "Krystian Probierz" });
    expect(written.revision_id).toBe(revisionRef);
  });

  it("does not change who can see the page unless told to", async () => {
    expect((await approveOver({ published: true }, {})).published).toBe(true);
    expect((await approveOver({ published: false }, {})).published).toBe(false);
  });

  it("publishes when told to", async () => {
    expect((await approveOver({ published: false }, {}, true)).published).toBe(
      true,
    );
  });

  describe("filing a change of visibility", () => {
    // Approving with `publish` puts a page live as surely as /api/nodes/publish
    // does, and the publication count and /aktywnosc read only `publish` rows.

    it("files the publication after the approval, with the revision", async () => {
      await approveOver({ published: false }, {}, true);

      expect(writtenAudit()).toMatchObject([
        { action: "approve", revision_id: "rev-2" },
        {
          action: "publish",
          collection: "nodes",
          target_id: "node-1",
          revision_id: "rev-2",
          user: "reviewer",
        },
      ]);
      expect(batch.commit).toHaveBeenCalledTimes(1);
    });

    it("files a hiding as an unpublication", async () => {
      await approveOver({ published: true }, {}, false);

      expect(writtenAudit()).toMatchObject([
        { action: "approve" },
        { action: "unpublish", target_id: "node-1", revision_id: "rev-2" },
      ]);
    });

    it("files nothing more when the page already stood that way", async () => {
      // Re-approving a live page with "zatwierdź i opublikuj" is not a second
      // publication of it.
      await approveOver({ published: true }, {}, true);
      expect(writtenAudit()).toMatchObject([{ action: "approve" }]);
      expect(writtenAudit()).toHaveLength(1);

      await approveOver({}, {}, false);
      expect(writtenAudit()).toHaveLength(1);
    });

    it("files nothing more when not told about visibility", async () => {
      // /api/nodes/publish approves this way and files its own publication.
      await approveOver({ published: false }, {});
      expect(writtenAudit()).toHaveLength(1);
    });
  });

  it("applies a removal, which states `deleted` in its own data", async () => {
    const written = await approveOver(
      { published: true },
      { deleted: true, delete_reason: "duplicate" },
    );
    expect(written.deleted).toBe(true);
    expect(written.delete_reason).toBe("duplicate");
  });

  it("never publishes the page a removal deletes", async () => {
    // "Zatwierdź i opublikuj" on a removal used to file `approve` + `publish`,
    // which /aktywnosc folded into "opublikował/a" and the statistics counted
    // as a page gone live.
    const written = await approveOver(
      { published: false },
      { deleted: true, delete_reason: "duplicate" },
      true,
    );
    expect(written.published).toBe(false);
    expect(writtenAudit()).toMatchObject([{ action: "approve" }]);
    expect(writtenAudit()).toHaveLength(1);
  });

  it("never hides the page a removal deletes either", async () => {
    // The removal is what takes it down; an `unpublish` beside it would be a
    // second decision nobody made.
    const written = await approveOver(
      { published: true },
      { deleted: true, delete_reason: "duplicate" },
      false,
    );
    expect(written.published).toBe(true);
    expect(writtenAudit()).toHaveLength(1);
  });

  it("does not resurrect a removed page by approving an ordinary edit", async () => {
    // A removal is a decision on the record; a later content edit is not a
    // review of it.
    const written = await approveOver(
      { deleted: true, delete_reason: "duplicate" },
      { name: "Krystian Probierz" },
    );
    expect(written.deleted).toBe(true);
  });

  describe("an approval that would erase what the page holds now", () => {
    // Shaped on the approval of 2026-10-15: the page's creating revision,
    // filed in March and still pending, states its name, parties and type;
    // an import in October added a birth date and a register link, and is
    // what the page shows.
    const page = {
      type: "person",
      name: "Jan Testowy",
      parties: ["PSL", "PiS"],
      birthDate: "1970-01-03",
      rejestrIo: "https://rejestr.io/osoby/1",
      published: true,
      revision_id: { id: "import-rev" },
      stats: { isApproved: true },
    };
    const creating = { type: "person", name: "Jan Testowy", parties: ["PiS"] };

    beforeAll(() => {
      vi.stubGlobal("createError", (error: unknown) => error);
    });
    afterAll(() => {
      vi.unstubAllGlobals();
    });

    it("is refused with 409, naming the fields, and writes nothing", async () => {
      await expect(approveOver(page, creating)).rejects.toMatchObject({
        statusCode: 409,
        message: "Zatwierdzenie usunie z wpisu: data urodzenia, rejestr.io.",
        data: {
          erased: [
            { field: "birthDate", label: "data urodzenia", from: "1970-01-03" },
            { field: "rejestrIo", label: "rejestr.io" },
          ],
        },
      });
      expect(batch.set).not.toHaveBeenCalled();
      expect(batch.commit).not.toHaveBeenCalled();
    });

    it("names the parties and the pins a later edit gave the page", async () => {
      await expect(
        approveOver(
          {
            ...page,
            mainParty: "PSL",
            connectedParties: ["PO"],
            partiesSource: "manual",
            wikipediaSource: "manual",
          },
          creating,
        ),
      ).rejects.toMatchObject({
        message:
          "Zatwierdzenie usunie z wpisu: data urodzenia, partia główna, " +
          "partie ustawione ręcznie, powiązania z partiami, rejestr.io, " +
          "Wikipedia ustawiona ręcznie.",
      });
    });

    it("does not ask about a main party that was cleared", async () => {
      const written = await approveOver(
        { type: "person", name: "Jan Testowy", parties: ["PO"], mainParty: "" },
        creating,
      );
      expect(written.parties).toEqual(["PiS"]);
    });

    it("writes the older snapshot once the reviewer confirmed", async () => {
      const written = await approveOver(page, creating, undefined, [
        "birthDate",
        "rejestrIo",
      ]);
      expect(written.parties).toEqual(["PiS"]);
      expect(written).not.toHaveProperty("birthDate");
      expect(written).not.toHaveProperty("rejestrIo");
      expect(batch.commit).toHaveBeenCalledTimes(1);
    });

    it("lets through a revision that states what the page holds", async () => {
      // The fields the page owns are carried across, not erased.
      const { published: _p, revision_id: _r, stats: _s, ...data } = page;
      const written = await approveOver(page, { ...data, parties: ["PiS"] });
      expect(written.parties).toEqual(["PiS"]);
      expect(written.birthDate).toBe("1970-01-03");
    });

    it("does not ask about a removal, which takes the page away", async () => {
      const written = await approveOver(page, {
        deleted: true,
        delete_reason: "duplikat",
      });
      expect(written.deleted).toBe(true);
    });
  });
});

describe("applyRevision, on a relation", () => {
  const revisionRef = { id: "rev-2" } as unknown as DocumentReference;

  beforeAll(() => {
    vi.stubGlobal("createError", (error: unknown) => error);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  /** Approve a revision saying `data` of an edge that currently holds
   * `stored`, and return what the edge says then. */
  async function approveEdgeOver(
    stored: Record<string, unknown> | undefined,
    data: Record<string, unknown>,
    options?: { overwriteNewer: string[] },
  ) {
    const batch = { set: vi.fn(), update: vi.fn(), commit: vi.fn() };
    const targetRef = {
      id: "edge-1",
      parent: { id: "edges" },
      get: vi.fn().mockResolvedValue({
        exists: stored !== undefined,
        data: () => stored,
      }),
    };
    const db = {
      collection: vi.fn(() => ({ doc: vi.fn(() => targetRef) })),
      batch: vi.fn(() => batch),
    } as unknown as Firestore;

    await applyRevision(
      db,
      revisionRef,
      { node_id: "edge-1", collection: "edges", data } as never,
      { uid: "reviewer" },
      options,
    );
    return stored
      ? updated(stored, batch.update.mock.calls[0]![1], "<delete>")
      : (batch.set.mock.calls[0]![1] as Record<string, unknown>);
  }

  const filed = {
    source: "person-old",
    target: "place-old",
    type: "employed",
    name: "Prezes zarządu",
  };

  it.each([
    ["source", { source: "person-new", target: "place-old" }],
    ["target", { source: "person-old", target: "place-new" }],
  ])("leaves the %s where it was moved to", async (_end, ends) => {
    const written = await approveEdgeOver(
      { ...filed, ...ends, name: "Członek zarządu" },
      filed,
    );

    expect(written).toMatchObject({ ...ends, name: "Prezes zarządu" });
  });

  it("keeps the ends of a relation whose revision names neither", async () => {
    const { source, target, ...said } = filed;
    const written = await approveEdgeOver({ source, target }, said);

    expect(written).toMatchObject(filed);
  });

  it("takes the ends from the revision where nothing is stored", async () => {
    expect(await approveEdgeOver(undefined, filed)).toMatchObject(filed);
  });

  it("asks about what it would lose, not about the ends it keeps", async () => {
    const moved = { ...filed, source: "person-new", end_date: "2024-06-30" };
    const { source: _source, target: _target, ...said } = filed;

    await expect(approveEdgeOver(moved, said)).rejects.toMatchObject({
      statusCode: 409,
      data: {
        erased: [{ field: "end_date", label: "data do", from: "2024-06-30" }],
      },
    });
    const written = await approveEdgeOver(moved, said, {
      overwriteNewer: ["end_date"],
    });
    expect(written).toMatchObject({
      source: "person-new",
      target: "place-old",
    });
    expect(written).not.toHaveProperty("end_date");
  });
});

describe("applyRevision, on a proposal to take something off", () => {
  beforeAll(() => {
    vi.stubGlobal("createError", (error: unknown) => error);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
  });

  /** Approve `revision` over a relation that holds `stored`. */
  async function approveOver(
    stored: Record<string, unknown>,
    revision: Record<string, unknown>,
  ) {
    const batch = { set: vi.fn(), update: vi.fn(), commit: vi.fn() };
    const targetRef = {
      id: "edge-1",
      parent: { id: "edges" },
      get: vi.fn().mockResolvedValue({ data: () => stored }),
    };
    const db = {
      collection: vi.fn(() => ({ doc: vi.fn(() => targetRef) })),
      batch: vi.fn(() => batch),
    } as unknown as Firestore;

    await applyRevision(
      db,
      { id: "rev-2" } as unknown as DocumentReference,
      { node_id: "edge-1", collection: "edges", ...revision } as never,
      { uid: "reviewer" },
    );
    // The relation first, then the revision.
    const [relation, approval] = batch.update.mock.calls;
    return {
      relation: updated(stored, relation![1], "<delete>"),
      revision: approval![1] as Record<string, unknown>,
    };
  }

  const job = {
    source: "person-1",
    target: "place-1",
    type: "employed",
    name: "Prezes zarządu",
  };

  it("takes sources off the list the relation has now", async () => {
    // Since the proposal was filed the relation got an end and two sources,
    // and lost another.
    const { relation, revision } = await approveOver(
      {
        ...job,
        end_date: "2024-06-30",
        references: ["asked", "added", "added-too"],
        published: true,
      },
      {
        data: { ...job, references: ["gone"] },
        sources_off: ["asked"],
      },
    );

    const said = {
      ...job,
      end_date: "2024-06-30",
      references: ["added", "added-too"],
    };
    expect(relation).toMatchObject({ ...said, published: true });
    // An approved revision is what the relation says, and one to go back to.
    expect(revision).toMatchObject({ status: "approved", data: said });
    expect(revision.sources_off).toEqual(FieldValue.delete());
  });

  it("leaves a relation alone whose sources somebody took off already", async () => {
    const { relation } = await approveOver(
      { ...job, references: ["added"], published: true },
      { data: { ...job, references: [] }, sources_off: ["asked"] },
    );

    expect(relation).toMatchObject({ references: ["added"], published: true });
  });

  it("removes a relation that was stored as not deleted", async () => {
    const { relation } = await approveOver(
      { ...job, deleted: false, published: true },
      { data: { ...job, deleted: true } },
    );

    expect(relation.deleted).toBe(true);
  });

  it("refuses a removal once a merge or a split moved the relation", async () => {
    await expect(
      approveOver(
        { ...job, target: "place-2", published: true },
        { data: { ...job, deleted: true } },
      ),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});

describe("withoutInternalFields", () => {
  it("drops the pointer to the revision the document currently says it by", () => {
    // Carrying it into a proposal would freeze a stale answer into it.
    expect(
      withoutInternalFields({
        type: "election",
        committee: "KW PiS",
        revision_id: { id: "old-rev" },
        stats: { people: 3 },
        visibility: true,
      }),
    ).toEqual({ type: "election", committee: "KW PiS" });
  });
});

describe("proposeRevisionTransaction", () => {
  const pipeline = { uid: "pipeline-people-import" };
  const targetRef = {
    id: "edge-1",
    parent: { id: "edges" },
  } as unknown as DocumentReference;
  const data = { source: "p", target: "r", type: "election", party: "PiS" };
  /** What the pipeline files a candidacy's proposal under, see `proposalId`. */
  const key = "same-candidacy";
  const address = proposalId("edge-1", data, key);

  /** The revisions collection as the read before the write finds it. */
  let standing: Record<string, Record<string, unknown>>;
  let batch: {
    create: ReturnType<typeof vi.fn>;
    set: ReturnType<typeof vi.fn>;
    update: ReturnType<typeof vi.fn>;
  };
  let generated: number;
  /** The update time every stored proposal reads back with. */
  const readAt = { seconds: 1 };

  const db = {
    collection: () => ({
      doc: (id?: string) => {
        const docId = id ?? `generated-${++generated}`;
        return {
          id: docId,
          get: async () => ({
            exists: standing[docId] !== undefined,
            data: () => standing[docId],
            updateTime: standing[docId] ? readAt : undefined,
          }),
        };
      },
      where: (field: string, _op: string, value: unknown) =>
        matching([[field, value]]),
    }),
  } as unknown as Firestore;

  /** A query over `standing` for the revisions every clause fits. */
  function matching(clauses: [string, unknown][]) {
    return {
      where: (field: string, _op: string, value: unknown) =>
        matching([...clauses, [field, value]]),
      get: async () => ({
        docs: Object.entries(standing)
          .filter(([, revision]) =>
            clauses.every(([field, value]) => revision[field] === value),
          )
          .map(([id, revision]) => ({
            id,
            ref: { id },
            exists: true,
            data: () => revision,
            updateTime: readAt,
          })),
      }),
    };
  }

  function propose(
    options: { automatic?: boolean; key?: string } = { automatic: true, key },
    user = pipeline,
    proposed: Record<string, unknown> = data,
    target = targetRef,
  ) {
    return proposeRevisionTransaction(
      db,
      batch as unknown as WriteBatch,
      user,
      target,
      proposed,
      options,
    );
  }

  /** Every write the batch was asked for, of any kind. */
  function writes() {
    return [
      ...batch.create.mock.calls,
      ...batch.set.mock.calls,
      ...batch.update.mock.calls,
    ];
  }

  /** A proposal of `data` already filed, at the pipeline's address. */
  function filed(fields: Record<string, unknown>, id = address) {
    standing[id] = {
      node_id: "edge-1",
      collection: "edges",
      data,
      update_time: "2026-09-01T00:00:00.000Z",
      update_user: pipeline.uid,
      update_automatic: true,
      status: "pending",
      ...fields,
    };
  }

  beforeEach(() => {
    standing = {};
    generated = 0;
    batch = { create: vi.fn(), set: vi.fn(), update: vi.fn() };
  });

  it("files a new proposal and leaves the live document alone", async () => {
    // createRevisionTransaction cannot do this: it writes the target either
    // way, so it can record a change to a document being created but cannot
    // propose one about a document that is already there.
    const result = await propose();

    expect(result.outcome).toBe("created");
    expect(writes()).toHaveLength(1);
    const [ref, written] = batch.create.mock.calls[0]!;
    expect(ref).not.toBe(targetRef);
    expect(written).toMatchObject({
      node_id: "edge-1",
      data,
      update_user: "pipeline-people-import",
      update_automatic: true,
      status: "pending",
      collection: "edges",
    });
  });

  it("says which collection the target is in", async () => {
    // `node_id` is the target's id whatever the target is, so this is the only
    // thing that makes "the pending changes to edges" a query.
    await propose(undefined, pipeline, data, {
      id: "node-1",
      parent: { id: "nodes" },
    } as unknown as DocumentReference);

    expect(batch.create.mock.calls[0]![1]).toMatchObject({
      collection: "nodes",
    });
  });

  it("addresses the pipeline's proposal by what it proposes", async () => {
    // `committee_to_party` names about sixty committees, so most
    // candidacies stay pending; with a fresh id per run the pipeline would add
    // a revision per candidacy per night, forever.
    const result = await propose();

    expect(result.revisionRef.id).toBe(address);
  });

  it("writes nothing when a waiting proposal already says this", async () => {
    // What a night re-sending a person mostly does. Rewriting it anyway moved
    // `update_time`, which is what /admin/rewizje#powiazania is ordered by.
    filed({});

    const result = await propose();

    expect(result.outcome).toBe("unchanged");
    expect(writes()).toEqual([]);
  });

  it("moves only the content and its time when a waiting proposal said something else", async () => {
    // The same candidacy, but the stored edge it builds on has learned a
    // field since. Nothing about who filed it or where it stands changes.
    filed({ data: { ...data, party: "PO" } });

    const result = await propose();

    expect(result.outcome).toBe("refreshed");
    expect(batch.create).not.toHaveBeenCalled();
    expect(batch.set).not.toHaveBeenCalled();
    expect(batch.update).toHaveBeenCalledTimes(1);
    const [ref, written, precondition] = batch.update.mock.calls[0]!;
    expect(ref.id).toBe(address);
    expect(Object.keys(written).sort()).toEqual(["data", "update_time"]);
    expect(written.data).toEqual(data);
    // A verdict landing between the read and the commit fails the batch
    // instead of having its proposal rewritten under it.
    expect(precondition).toEqual({ lastUpdateTime: readAt });
  });

  it("leaves an approved proposal as the reviewer left it", async () => {
    // Writing it again is what put 14 approvals back to pending by 2026-10-09
    // and deleted who had given them.
    filed({
      status: "approved",
      review_user: "reviewer",
      review_time: "2026-09-02T00:00:00.000Z",
    });

    const result = await propose();

    expect(result.outcome).toBe("decided");
    expect(writes()).toEqual([]);
  });

  it("leaves a rejected proposal rejected, reason and all", async () => {
    // The same key is the same ask. A rejection the next upload undid would
    // send the reviewer the same candidacy every night.
    filed({
      status: "rejected",
      review_user: "reviewer",
      reject_reason: "inna osoba",
    });

    const result = await propose();

    expect(result.outcome).toBe("decided");
    expect(writes()).toEqual([]);
  });

  it("reads a proposal stored before statuses as still waiting", async () => {
    filed({ status: undefined });

    expect((await propose()).outcome).toBe("unchanged");
  });

  describe("another proposal the pipeline left waiting there", () => {
    /** What it offered on an earlier night: the office named another way. */
    const older = proposalId("edge-1", data, "the-same-run-read-otherwise");

    /** What was written onto each revision, by its id. */
    function updated() {
      return Object.fromEntries(
        batch.update.mock.calls.map(([ref, fields]) => [ref.id, fields]),
      );
    }

    it("is rejected as the new one is filed, in the pipeline's name", async () => {
      filed({ update_user: "the-uid-of-whoever-uploaded" }, older);

      const result = await propose(undefined, { uid: "whoever-uploads-now" });

      expect(result.outcome).toBe("created");
      expect(batch.create.mock.calls[0]![0].id).toBe(address);
      expect(updated()).toEqual({
        [older]: {
          status: "rejected",
          reject_reason: "zastąpiona nowszą propozycją",
          // Never a person's uid, which would read as a reviewer's no.
          review_user: "pipeline-people-import",
          review_time: expect.anything(),
        },
      });
      // A verdict landing between the read and the commit stands.
      expect(batch.update.mock.calls[0]![2]).toEqual({
        lastUpdateTime: readAt,
      });
    });

    it("is rejected when the one it makes now stands already", async () => {
      filed({});
      filed({}, older);

      const result = await propose();

      expect(result.outcome).toBe("unchanged");
      expect(Object.keys(updated())).toEqual([older]);
    });

    it("is left where a reviewer has answered the one it makes now", async () => {
      // Nothing is filed, so nothing takes its place.
      filed({ status: "rejected", review_user: "reviewer" });
      filed({}, older);

      expect((await propose()).outcome).toBe("decided");
      expect(writes()).toEqual([]);
    });

    it.each([
      ["one a reviewer has answered", { status: "approved" }, older],
      [
        "one a person filed",
        { update_user: "anna", update_automatic: false },
        proposalId("edge-1_anna", data),
      ],
      ["one on another document", { node_id: "edge-2" }, older],
      ["the revision a draft was created with", {}, "8rFq0uXyZ1aBcD2eFgH3"],
    ])("is not %s", async (_which, fields, id) => {
      filed(fields, id);

      await propose();

      expect(batch.update).not.toHaveBeenCalled();
    });

    it("stays where a person proposes something", async () => {
      filed({}, older);

      await propose({}, { uid: "anna" });

      expect(batch.update).not.toHaveBeenCalled();
    });
  });

  describe("a person's proposal", () => {
    const anna = { uid: "anna" };
    const piotr = { uid: "piotr" };

    it("is filed under their uid, so two people proposing one fix are two proposals", async () => {
      // One shared document handed the first contributor's proposal to
      // whoever made it second.
      const first = await propose({}, anna);
      const second = await propose({}, piotr);

      expect(first.revisionRef.id).toBe(proposalId("edge-1_anna", data));
      expect(second.revisionRef.id).toBe(proposalId("edge-1_piotr", data));
      expect(batch.create.mock.calls[0]![1]).toMatchObject({
        update_user: "anna",
        update_automatic: false,
      });
    });

    it("comes back to them unwritten while it is still waiting", async () => {
      standing[proposalId("edge-1_anna", data)] = {
        node_id: "edge-1",
        data,
        status: "pending",
        update_user: "anna",
      };

      const result = await propose({}, anna);

      expect(result).toMatchObject({ outcome: "unchanged" });
      expect(result.revisionRef.id).toBe(proposalId("edge-1_anna", data));
      expect(writes()).toEqual([]);
    });

    it("asked again after a verdict is a second ask, filed beside the first", async () => {
      // The way /api/revisions/create treats a node proposal made again: the
      // verdict stays on the record it was given to.
      standing[proposalId("edge-1_anna", data)] = {
        node_id: "edge-1",
        data,
        status: "rejected",
        reject_reason: "brak źródła",
        update_user: "anna",
      };

      const result = await propose({}, anna);

      expect(result).toMatchObject({ outcome: "created" });
      expect(result.revisionRef.id).toBe("generated-1");
      expect(batch.create).toHaveBeenCalledTimes(1);
      expect(batch.create.mock.calls[0]![0].id).toBe("generated-1");
      expect(batch.update).not.toHaveBeenCalled();
      expect(batch.set).not.toHaveBeenCalled();
    });
  });
});

describe("holdsRevision", () => {
  const candidacy = {
    source: "p",
    target: "r",
    type: "election",
    start_date: "2024-01-01",
  };

  it("holds the revision it was written from, whatever it owns besides", () => {
    expect(
      holdsRevision(
        {
          ...candidacy,
          published: true,
          revision_id: { path: "revisions/r1" },
          stats: { votes: 2 },
        },
        candidacy,
      ),
    ).toBe(true);
  });

  it("does not hold a proposal that adds a field", () => {
    // The committee proposals publishing used to mark approved.
    expect(
      holdsRevision(candidacy, { ...candidacy, committee: "KWW Nasza Gmina" }),
    ).toBe(false);
  });

  it("does not hold a proposal that changes a field", () => {
    expect(
      holdsRevision(candidacy, { ...candidacy, start_date: "2014-01-01" }),
    ).toBe(false);
  });

  it("does not hold a proposal that takes a field away", () => {
    // A contributor unticking a win: the null is dropped on the way to
    // Firestore, so the proposal is the candidacy without `elected`, and every
    // field it does state is still on the edge.
    expect(holdsRevision({ ...candidacy, elected: true }, candidacy)).toBe(
      false,
    );
  });

  it("does not hold a revision stating null for a field the document lacks", () => {
    expect(holdsRevision(candidacy, { ...candidacy, committee: null })).toBe(
      false,
    );
  });

  it("ignores the fields a revision should never have carried", () => {
    expect(
      holdsRevision(candidacy, {
        ...candidacy,
        revision_id: "revisions/elsewhere",
        published: false,
      }),
    ).toBe(true);
  });

  it("compares by value, whatever order the fields were assembled in", () => {
    expect(
      holdsRevision(
        { ...candidacy, references: [{ url: "a", title: "b" }] },
        { references: [{ title: "b", url: "a" }], ...candidacy },
      ),
    ).toBe(true);
  });
});

describe("proposalId", () => {
  it("does not depend on the order the content was assembled in", () => {
    // The proposal is built by spreading the stored edge and the payload
    // together, and property order there follows insertion.
    expect(proposalId("edge-1", { a: 1, b: 2 })).toBe(
      proposalId("edge-1", { b: 2, a: 1 }),
    );
  });

  it("keeps two different proposals about one edge apart", () => {
    expect(proposalId("edge-1", { committee: "KW PiS" })).not.toBe(
      proposalId("edge-1", { committee: "KW Nowa Lewica" }),
    );
  });

  it("keeps the same proposal about two edges apart", () => {
    expect(proposalId("edge-1", { committee: "KW PiS" })).not.toBe(
      proposalId("edge-2", { committee: "KW PiS" }),
    );
  });

  it("produces an id Firestore will accept", () => {
    const id = proposalId("edge_p_teryt1465_election_aBcDeFgHiJ", {
      committee: "KW PiS",
    });
    expect(id).not.toContain("/");
    expect(id.length).toBeLessThan(1500);
  });

  it("files one offer once, however the caller says it is worded", () => {
    // The ingest passes `edgeIdentity`, which folds the case and spacing PKW
    // varies. Without that, a re-scrape in a different case would file a second
    // proposal saying the same thing.
    expect(proposalId("edge-1", { committee: "KW PIS" }, "same-fact")).toBe(
      proposalId("edge-1", { committee: "Kw Pis" }, "same-fact"),
    );
  });
});

describe("the update_automatic invariant", () => {
  /** `createRevisionTransaction` used to write the field only when it was true,
   * which left a human proposal carrying nothing at all - and Firestore matches
   * no equality against an absent field, so every relation a reader added was
   * invisible to the review queue that exists to find it. */
  it("records that a human made the change, not only that a pipeline did", () => {
    const batch = { set: vi.fn() } as unknown as WriteBatch;
    const targetRef = {
      id: "node-1",
      parent: { id: "nodes" },
    } as unknown as DocumentReference;

    createRevisionTransaction(
      mockDb as unknown as Firestore,
      batch,
      { uid: "human" },
      targetRef,
      { name: "Jan Kowalski", type: "person" },
    );

    const [, revision] = vi.mocked(batch.set).mock.calls[0]!;
    expect(revision).toMatchObject({ update_automatic: false });
  });

  it("still marks a pipeline write as automatic", () => {
    const batch = { set: vi.fn() } as unknown as WriteBatch;
    const targetRef = {
      id: "node-2",
      parent: { id: "nodes" },
    } as unknown as DocumentReference;

    createRevisionTransaction(
      mockDb as unknown as Firestore,
      batch,
      { uid: "pipeline" },
      targetRef,
      { name: "Jan Kowalski", type: "person" },
      { automatic: true },
    );

    const [, revision] = vi.mocked(batch.set).mock.calls[0]!;
    expect(revision).toMatchObject({ update_automatic: true });
  });
  it("partitions a document the same way the diff does", () => {
    // `revisionChanges` skips the fields a document owns rather than states,
    // because a revision written before the ingest stripped them still carries
    // them inside its own `data` - `revision_id` among them, which decodes to a
    // DocumentReference with no readable rendering at all. The two lists have
    // to agree or those fields come back as changes on one side only.
    for (const field of INTERNAL_FIELDS) {
      expect(skippedChangeFields.has(field), `${field} is diffed`).toBe(true);
    }
  });
});

describe("sameStoredValue", () => {
  it("does not mind what order the keys are in", () => {
    // The one thing a stringify comparison gets wrong. A revision is built by
    // spreading a payload over the stored document, which moves every field the
    // payload restates to the end of the object.
    expect(sameStoredValue({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
  });

  it("does mind what order an array is in", () => {
    // `activity` is a list of PKD codes and `parties` a list of parties, and
    // the order they are stored in is what the page shows.
    expect(sameStoredValue(["a", "b"], ["b", "a"])).toBe(false);
  });

  it("tells an absent field from one set to undefined", () => {
    expect(sameStoredValue({ a: 1 }, { a: 1, b: undefined })).toBe(false);
  });

  it("compares nested maps and arrays by value", () => {
    expect(
      sameStoredValue(
        { stats: { nodeGroupSize: 2 }, categories: ["koleje"] },
        { stats: { nodeGroupSize: 2 }, categories: ["koleje"] },
      ),
    ).toBe(true);
    expect(
      sameStoredValue(
        { stats: { nodeGroupSize: 2 } },
        { stats: { nodeGroupSize: 3 } },
      ),
    ).toBe(false);
  });

  it("asks a Firestore value how it compares", () => {
    // A Timestamp or a DocumentReference is a class instance, so identity would
    // say two readings of the same document differ. Both carry `isEqual`.
    const stamp = (millis: number) => ({
      millis,
      isEqual(other: { millis: number }) {
        return other.millis === millis;
      },
    });
    expect(sameStoredValue(stamp(1), stamp(1))).toBe(true);
    expect(sameStoredValue(stamp(1), stamp(2))).toBe(false);
    // And a plain map is not one of them, whichever side it is on.
    expect(sameStoredValue(stamp(1), { millis: 1 })).toBe(false);
    class Stamp {
      millis = 1;
      isEqual(other: { millis: number }) {
        return other.millis === this.millis;
      }
    }
    expect(sameStoredValue({ millis: 1 }, new Stamp())).toBe(false);
  });
});

describe("revisionChangesNothing", () => {
  /** A company as the ingest finds it: live, approved, counted. */
  const storedCompany = () => ({
    name: "PKP Szybka Kolej Miejska w Trójmieście",
    type: "place",
    krsNumber: "0000076705",
    activity: ["49.12.Z", "49.31.Z"],
    categories: ["koleje"],
    isPublic: true,
    published: true,
    revision_id: { id: "rev-1" },
    stats: { nodeGroupSize: 4, isApproved: true },
  });

  const approvedOptions = (stored: Record<string, unknown>) => ({
    automatic: true,
    approve: true,
    stored,
    published: true,
  });

  it("recognises a payload that restates what the node already says", () => {
    const stored = storedCompany();
    expect(
      revisionChangesNothing(
        nodeRef("node-1"),
        withoutInternalFields(stored),
        approvedOptions(stored),
      ),
    ).toBe(true);
  });

  it("agrees with the write it is standing in for", () => {
    // The point of the two sharing `revisionTargetData`: where this says
    // nothing would change, the write it skipped really would have set the
    // document back to exactly what it holds - bar the pointer to the new
    // revision, which is the one field a skip leaves as it was.
    vi.clearAllMocks();
    vi.mocked(mockCollection().doc).mockReturnValue({
      id: "new-rev-id",
    } as unknown as DocumentReference);
    const stored = storedCompany();
    const data = withoutInternalFields(stored);
    const targetRef = nodeRef("node-1");

    expect(
      revisionChangesNothing(targetRef, data, approvedOptions(stored)),
    ).toBe(true);

    createRevisionTransaction(
      mockDb,
      mockBatch,
      { uid: "pipeline" },
      targetRef,
      data,
      approvedOptions(stored),
    );
    const written = {
      ...(vi.mocked(mockBatch.set).mock.calls[1]![1] as object),
    };
    delete (written as { revision_id?: unknown }).revision_id;
    expect(written).toEqual({ ...stored, revision_id: undefined });
  });

  it("does not mind the payload putting the fields in another order", () => {
    const stored = storedCompany();
    const reordered = {
      krsNumber: stored.krsNumber,
      categories: stored.categories,
      isPublic: stored.isPublic,
      activity: stored.activity,
      type: stored.type,
      name: stored.name,
    };
    expect(
      revisionChangesNothing(
        nodeRef("node-1"),
        reordered,
        approvedOptions(stored),
      ),
    ).toBe(true);
  });

  it("sees a field the payload has learned", () => {
    const stored = storedCompany();
    expect(
      revisionChangesNothing(
        nodeRef("node-1"),
        {
          ...withoutInternalFields(stored),
          categories: ["koleje", "szpitale"],
        },
        approvedOptions(stored),
      ),
    ).toBe(false);
  });

  it("sees a field the write would delete", () => {
    // The write is a `set`, so a revision that says less than the document does
    // is not a no-op: it drops the difference.
    const stored = storedCompany();
    const { isPublic: _dropped, ...without } = withoutInternalFields(stored);
    expect(
      revisionChangesNothing(
        nodeRef("node-1"),
        without,
        approvedOptions(stored),
      ),
    ).toBe(false);
  });

  it("never skips creating a document", () => {
    expect(
      revisionChangesNothing(
        nodeRef("node-1"),
        { name: "Nowa", type: "place" },
        {
          automatic: true,
          approve: true,
          published: true,
        },
      ),
    ).toBe(false);
  });

  it("writes a company that has no approved revision to point at", () => {
    // Approving is what gives the node its `revision_id`, so a node without one
    // needs the write even where it already says the right thing.
    const { revision_id: _none, ...stored } = storedCompany();
    expect(
      revisionChangesNothing(
        nodeRef("node-1"),
        withoutInternalFields(stored),
        approvedOptions(stored),
      ),
    ).toBe(false);
  });

  it("writes a company whose counters nothing has filled in", () => {
    // `withSeededNodeStats` would add them, and `/api/nodes` filters every
    // listing on `stats.isApproved` - a node missing it is on the site and in
    // no list that leads there, so the write is a repair.
    const { stats: _none, ...stored } = storedCompany();
    expect(
      revisionChangesNothing(
        nodeRef("node-1"),
        withoutInternalFields(stored),
        approvedOptions(stored),
      ),
    ).toBe(false);
  });

  it("writes when the caller is changing what the public can see", () => {
    const stored = storedCompany();
    expect(
      revisionChangesNothing(nodeRef("node-1"), withoutInternalFields(stored), {
        ...approvedOptions(stored),
        published: false,
      }),
    ).toBe(false);
  });

  it("does not ask an edge for the counters only a node carries", () => {
    const stored = {
      source: "node-1",
      target: "node-2",
      type: "employed",
      name: "Prezes",
      published: true,
      revision_id: { id: "rev-1" },
    };
    expect(
      revisionChangesNothing(
        targetRefIn("edges", "edge-1"),
        withoutInternalFields(stored),
        approvedOptions(stored),
      ),
    ).toBe(true);
  });
});
