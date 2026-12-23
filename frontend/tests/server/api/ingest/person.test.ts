import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createRevisionTransaction,
  proposalId,
  proposeRevisionTransaction,
} from "../../../../server/utils/revisions";
import {
  edgeDocumentId,
  edgeIdentity,
  type EdgeLike,
} from "../../../../server/utils/edges";
import { logger } from "firebase-functions/logger";
import handler from "../../../../server/api/ingest/person.post";
import { UNKNOWN_END_REASON } from "../../../../shared/electionDays";
import { generateChunksLower } from "../../../../shared/search";

// Mock dependencies
const mockGet = vi.fn();
const mockLimit = vi.fn().mockReturnThis();
const mockWhere = vi.fn().mockReturnThis();
const mockDoc = vi.fn();
const mockCollection = vi.fn();
const mockBatch = vi.fn();
const mockCommit = vi.fn();
// A real DocumentReference knows which collection it is in, and the ingest
// asks: `revisionChangesNothing` compares a node against counters an edge
// does not carry. The mock collection is one object whatever it is asked
// for, so every ref out of it says "nodes" - the only ones that are read are
// the person's.
const nodesParent = { id: "nodes" };
const mockRef = { id: "doc-ref-id", parent: nodesParent };
// What reading an id the database does not hold answers. A new edge reads the
// id it is about to be written under, which an edge a split or a merge moved
// off the page can still hold.
const absent = { get: async () => ({ exists: false, data: () => undefined }) };

const mockDb = {
  collection: mockCollection,
  batch: mockBatch,
};

mockCollection.mockReturnValue({
  where: mockWhere,
  doc: mockDoc,
});
// Need to handle chaining: .where().where().limit().get()
const queryMock = {
  where: vi.fn().mockReturnThis(),
  limit: vi.fn().mockReturnThis(),
  get: mockGet,
};
mockWhere.mockImplementation(() => queryMock);
mockLimit.mockImplementation(() => queryMock);

mockDoc.mockReturnValue({
  id: "new-doc-id",
  parent: nodesParent,
  ref: mockRef,
});
mockBatch.mockReturnValue({
  commit: mockCommit,
  set: vi.fn(),
});

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(() => mockDb),
  // Approving a stored edge stamps its revision, and reading an edge's
  // revisions sorts them by their stamps. What the stamp says is not what any
  // test here is about.
  Timestamp: class {
    static now() {
      return new this();
    }
    toMillis() {
      return 0;
    }
  },
  FieldValue: { delete: () => "<deleted>" },
}));

vi.mock("firebase-functions/logger", () => ({
  logger: { error: vi.fn(), warn: vi.fn(), info: vi.fn() },
}));

vi.mock("firebase-admin/app", () => ({
  getApp: vi.fn(),
}));

// Only `getUser` is faked. `requireDatascience` is a pure check on the decoded
// token, so the endpoint's real gate runs against whatever `getUser` hands back.
const mockGetUser = vi.fn();
vi.mock("../../../../server/utils/auth", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../../../server/utils/auth")>()),
  getUser: (...args: unknown[]) => mockGetUser(...args),
}));

vi.mock("../../../../server/utils/revisions", async (importOriginal) => {
  // `withoutInternalFields` is pure and is what decides which of the stored
  // edge's fields a proposal carries, so the tests below want the real one.
  const actual =
    await importOriginal<typeof import("../../../../server/utils/revisions")>();
  return {
    ...actual,
    createRevisionTransaction: vi.fn(() => ({
      revisionRef: { id: "mock-revision-id", path: "mock/path" },
      targetRef: { id: "mock-target-id", path: "mock/target/path" },
    })),
    // Async, because the real one reads the proposal's address before it
    // writes anything there.
    proposeRevisionTransaction: vi.fn(async () => ({
      revisionRef: { id: "mock-revision-id", path: "mock/path" },
      targetRef: { id: "mock-target-id", path: "mock/target/path" },
      outcome: "created",
    })),
  };
});

const { mockReadBody } = vi.hoisted(() => {
  const mockReadBody = vi.fn();
  globalThis.readBody = mockReadBody;
  globalThis.createError = (err: any) => err;
  globalThis.defineEventHandler = (fn: any) => fn;
  globalThis.useStorage = vi.fn(() => ({ clear: vi.fn() }));
  globalThis.readValidatedBody = async (event: any, parse: any) => {
    const body = await mockReadBody();
    try {
      return parse(body);
    } catch {
      throw { statusCode: 400, message: "Missing required fields" };
    }
  };
  return { mockReadBody };
});

describe("api/ingest/person", () => {
  beforeEach(async () => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ uid: "test-user-id", datascience: true });
    // Reset query chain mocks
    mockWhere.mockReturnValue(queryMock);
    queryMock.where.mockReturnValue(queryMock);
    queryMock.limit.mockReturnValue(queryMock);
  });

  it("refuses a caller who is not in the datascience group", async () => {
    // Being logged in is not enough: this endpoint takes the caller's word for
    // whether a change is approved, including changes to candidacies it did not
    // create.
    mockGetUser.mockResolvedValue({ uid: "test-user-id" });
    mockReadBody.mockResolvedValue({
      name: "Test Person",
      parties: [],
      companies: [],
    });

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it("should throw 400 if name is missing", async () => {
    mockReadBody.mockResolvedValue({});
    try {
      await handler({} as any);
      expect.fail("Should have thrown");
    } catch (e: any) {
      expect(e).toEqual({
        statusCode: 400,
        message: "Missing required fields",
      });
    }
  });

  it("should create edges to regions if elections are provided", async () => {
    mockReadBody.mockResolvedValue({
      name: "Test Person",
      parties: [],
      companies: [],
      elections: [
        {
          party: "Test Party",
          election_year: "2023",
          election_type: "Sejmik",
          teryt: "02",
        },
      ],
    });

    // Person query: Empty (creating new person)
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    mockDoc.mockReturnValueOnce({
      id: "person-id",
      parent: nodesParent,
      ref: mockRef,
    });

    // Region 1 (02) query: Found
    const regionRef1 = { id: "region-id-02" };
    mockGet.mockResolvedValueOnce({
      empty: false,
      docs: [{ ref: regionRef1, id: "region-id-02", data: () => ({}) }],
    });

    // Edge 1 creation
    const edgeRef1 = { id: "edge-id-1", ...absent };
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] }); // Edge doesn't exist yet
    mockDoc.mockReturnValueOnce(edgeRef1);

    // Region 2 (0201) query: Not found, mock create
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    const newRegionRef = { id: "region-id-0201" };
    mockDoc.mockReturnValueOnce(newRegionRef);

    // Edge 2 creation
    const edgeRef2 = { id: "edge-id-2" };
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] }); // Edge doesn't exist yet
    mockDoc.mockReturnValueOnce(edgeRef2);

    const result = await handler({} as any);

    expect(createRevisionTransaction).toHaveBeenCalled();

    expect(createRevisionTransaction).toHaveBeenNthCalledWith(
      2,
      mockDb,
      expect.anything(),
      expect.objectContaining({ uid: "test-user-id" }),
      edgeRef1,
      {
        source: "person-id",
        target: "region-id-02",
        type: "election",
        name: "kandydatura",
        position: "Sejmik",
        party: "Test Party",
        start_date: "2023-01-01",
      },
      { automatic: true, approve: false, published: false },
    );
    expect(result.elections).toHaveLength(1);
  });

  it("stores the electoral committee a candidacy was run under", async () => {
    // The pipeline has always sent `committee`; the schema used to strip it, so
    // no stored candidacy has one - which is most of why two candidacies in one
    // town in one year cannot be told apart.
    mockReadBody.mockResolvedValue({
      name: "Test Person",
      parties: [],
      companies: [],
      elections: [
        {
          committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
          election_year: "2024",
          election_type: "Samorząd",
          teryt: "1465",
        },
      ],
    });

    // The test above queues more `...Once` results than it consumes, and
    // clearAllMocks does not drain that queue.
    mockGet.mockReset();
    mockDoc.mockReset();
    mockDoc.mockReturnValue({
      id: "new-doc-id",
      parent: nodesParent,
      ref: mockRef,
    });

    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    mockDoc.mockReturnValueOnce({
      id: "person-id",
      parent: nodesParent,
      ref: mockRef,
    });
    mockGet.mockResolvedValueOnce({
      empty: false,
      docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
    });
    const edgeRef = { id: "edge-id", ...absent };
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    mockDoc.mockReturnValueOnce(edgeRef);

    await handler({} as any);

    expect(createRevisionTransaction).toHaveBeenNthCalledWith(
      2,
      mockDb,
      expect.anything(),
      expect.objectContaining({ uid: "test-user-id" }),
      edgeRef,
      expect.objectContaining({
        type: "election",
        committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
      }),
      { automatic: true, approve: false, published: false },
    );
  });

  it("records that a candidacy won", async () => {
    // `elected` is set on 2 of the 14,518 stored candidacies, so no page can
    // say anybody won anything. The pipeline has carried the result since
    // `people_pkw_merged` first selected `candidacy_success` into the
    // elections struct; the request schema is where it stopped.
    mockReadBody.mockResolvedValue({
      name: "Test Person",
      parties: [],
      companies: [],
      elections: [
        {
          elected: true,
          election_year: "2024",
          election_type: "Samorząd",
          teryt: "1465",
        },
      ],
    });

    mockGet.mockReset();
    mockDoc.mockReset();
    mockDoc.mockReturnValue({
      id: "new-doc-id",
      parent: nodesParent,
      ref: mockRef,
    });
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    mockDoc.mockReturnValueOnce({
      id: "person-id",
      parent: nodesParent,
      ref: mockRef,
    });
    mockGet.mockResolvedValueOnce({
      empty: false,
      docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
    });
    const edgeRef = { id: "edge-id", ...absent };
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    mockDoc.mockReturnValueOnce(edgeRef);

    await handler({} as any);

    expect(createRevisionTransaction).toHaveBeenNthCalledWith(
      2,
      mockDb,
      expect.anything(),
      expect.objectContaining({ uid: "test-user-id" }),
      edgeRef,
      expect.objectContaining({ type: "election", elected: true }),
      { automatic: true, approve: false, published: false },
    );
  });

  describe("a mandate that ended, and a seat taken over", () => {
    /** One candidacy, on a person and in a region the lookups find nothing
     * stored for. */
    async function newCandidacy(election: Record<string, unknown>) {
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: [],
        companies: [],
        elections: [
          {
            election_year: "2024",
            election_type: "Rada powiatu",
            teryt: "1465",
            ...election,
          },
        ],
      });
      mockGet.mockReset();
      mockDoc.mockReset();
      mockDoc.mockReturnValue({
        id: "new-doc-id",
        parent: nodesParent,
        ref: mockRef,
      });
      mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
      mockDoc.mockReturnValueOnce({
        id: "person-id",
        parent: nodesParent,
        ref: mockRef,
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
      });
      mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
      mockDoc.mockReturnValueOnce({ id: "edge-id", ...absent });
      await handler({} as any);
      return vi.mocked(createRevisionTransaction).mock.calls[1]![4];
    }

    it("stores them on a new candidacy", async () => {
      // A seat taken over from the list that its holder then gave up.
      const written = await newCandidacy({
        elected: true,
        seat_from: "2024-09-16",
        end_date: "2025-03-31",
        end_reason: "zrzeczenie się mandatu",
      });

      expect(written).toMatchObject({
        type: "election",
        elected: true,
        seat_from: "2024-09-16",
        end_date: "2025-03-31",
        end_reason: "zrzeczenie się mandatu",
      });
    });

    it("stores the reason alone where nobody gives the day", async () => {
      const written = await newCandidacy({
        elected: true,
        end_reason: UNKNOWN_END_REASON,
      });

      expect(written).toMatchObject({
        elected: true,
        end_reason: UNKNOWN_END_REASON,
      });
      expect(written).not.toHaveProperty("end_date");
    });

    it.each(["2024-0916", "2024-02-30", "2024"])(
      "refuses %s for a day",
      async (day) => {
        mockReadBody.mockResolvedValue({
          name: "Test Person",
          parties: [],
          companies: [],
          elections: [
            {
              election_year: "2024",
              election_type: "Rada powiatu",
              teryt: "1465",
              elected: true,
              end_date: day,
            },
          ],
        });

        await expect(handler({} as any)).rejects.toMatchObject({
          statusCode: 400,
        });
      },
    );
  });

  it("stores PKW's statements of membership and backing on a new candidacy", async () => {
    mockReadBody.mockResolvedValue({
      name: "Test Person",
      parties: [],
      companies: [],
      elections: [
        {
          election_year: "2024",
          election_type: "Wójt",
          teryt: "1465",
          party_member: "nie należy do partii politycznej",
          supported_by:
            "popierany przez partię polityczną: Prawo i Sprawiedliwość",
          backing_parties: ["PiS"],
        },
      ],
    });

    mockGet.mockReset();
    mockDoc.mockReset();
    mockDoc.mockReturnValue({
      id: "new-doc-id",
      parent: nodesParent,
      ref: mockRef,
    });
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    mockDoc.mockReturnValueOnce({
      id: "person-id",
      parent: nodesParent,
      ref: mockRef,
    });
    mockGet.mockResolvedValueOnce({
      empty: false,
      docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
    });
    const edgeRef = { id: "edge-id", ...absent };
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    mockDoc.mockReturnValueOnce(edgeRef);

    await handler({} as any);

    const written = vi.mocked(createRevisionTransaction).mock.calls[1]!;
    expect(written[3]).toBe(edgeRef);
    expect(written[4]).toMatchObject({
      type: "election",
      party_member: "nie należy do partii politycznej",
      supported_by: "popierany przez partię polityczną: Prawo i Sprawiedliwość",
      backing_parties: ["PiS"],
    });
    expect(written[4]).not.toHaveProperty("member_parties");
  });

  it("does not record a defeat, which it cannot tell from a blank form", async () => {
    // PKW published no result for 68,728 of its 97,748 candidacy rows, and
    // `useEdgeEdit` writes `elected: false` for every box a human left
    // unticked - so a stored `false` does not mean "this person lost", it
    // means "nobody said". Writing one would print a defeat on a named
    // person's page on the strength of a silent register.
    mockReadBody.mockResolvedValue({
      name: "Test Person",
      parties: [],
      companies: [],
      elections: [
        {
          elected: false,
          election_year: "2024",
          election_type: "Samorząd",
          teryt: "1465",
        },
      ],
    });

    mockGet.mockReset();
    mockDoc.mockReset();
    mockDoc.mockReturnValue({
      id: "new-doc-id",
      parent: nodesParent,
      ref: mockRef,
    });
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    mockDoc.mockReturnValueOnce({
      id: "person-id",
      parent: nodesParent,
      ref: mockRef,
    });
    mockGet.mockResolvedValueOnce({
      empty: false,
      docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
    });
    const edgeRef = { id: "edge-id", ...absent };
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    mockDoc.mockReturnValueOnce(edgeRef);

    await handler({} as any);

    const written = vi.mocked(createRevisionTransaction).mock.calls[1]![4];
    expect(written).not.toHaveProperty("elected");
  });

  describe("a candidacy the database already has", () => {
    /** The shape every one of the 10476 stored candidacies has today: written
     * before the ingest accepted a committee, so carrying none. */
    const storedCandidacy = {
      source: "person-id",
      target: "teryt1465",
      type: "election",
      name: "kandydatura",
      position: "Samorząd",
      start_date: "2024-01-01",
    };

    /** Queue the three lookups one election payload makes: the person, the
     * region, and the edges already between them. */
    function personWithStoredEdges(
      stored: Record<string, unknown>[],
      ids: string[] = stored.map((_, i) => `stored-${i}`),
    ) {
      mockGet.mockReset();
      mockDoc.mockReset();
      mockDoc.mockImplementation((id?: string) => ({
        id: id ?? "new-doc-id",
        parent: nodesParent,
        ref: mockRef,
        ...absent,
      }));
      mockGet.mockResolvedValueOnce({
        empty: false,
        // These tests are about the candidacy rather than the person, so the
        // node carries nothing - `data()` still has to be there, because the
        // person branch reads the visibility off the document it looked up.
        docs: [{ id: "person-id", ref: mockRef, data: () => ({}) }],
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
      });
      mockGet.mockResolvedValueOnce({
        empty: stored.length === 0,
        docs: stored.map((edge, index) => ({
          id: ids[index],
          data: () => edge,
        })),
      });
    }

    function payload(election: Record<string, unknown>) {
      return {
        name: "Test Person",
        parties: [],
        companies: [],
        elections: [{ election_type: "Samorząd", teryt: "1465", ...election }],
      };
    }

    describe("in a place the page had a run taken off as somebody else's", () => {
      const NAMESAKE =
        "Imiennik. Oświadczenie majątkowe tej osoby jest z innego miejsca: Strzelin.";
      const removedRun = {
        ...storedCandidacy,
        position: "Rada gminy",
        deleted: true,
        delete_reason: NAMESAKE,
      };

      it("is neither written nor proposed, whatever office it names", async () => {
        // The namesake's mayoral run in the gmina whose council run the
        // declarations automation took off the page.
        personWithStoredEdges([removedRun]);
        mockReadBody.mockResolvedValue(
          payload({
            election_type: "Wójt",
            election_year: "2024",
            committee: "KWW Nasza Gmina",
          }),
        );

        const result = await handler({} as any);

        expect(result.unplacedElections).toEqual([
          {
            election_type: "Wójt",
            election_year: "2024",
            teryt: "1465",
            reason: "removed",
            expected: false,
          },
        ]);
        expect(createRevisionTransaction).not.toHaveBeenCalled();
        expect(proposeRevisionTransaction).not.toHaveBeenCalled();
      });

      it("goes in as before in another year", async () => {
        personWithStoredEdges([removedRun]);
        mockReadBody.mockResolvedValue(
          payload({ election_type: "Rada gminy", election_year: "2018" }),
        );

        const result = await handler({} as any);

        expect(result).not.toHaveProperty("unplacedElections");
        expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
      });

      it("goes in as before beside a live run there", async () => {
        personWithStoredEdges([
          removedRun,
          { ...storedCandidacy, position: "Wójt" },
        ]);
        mockReadBody.mockResolvedValue(
          payload({ election_type: "Wójt", election_year: "2024" }),
        );

        const result = await handler({} as any);

        expect(result).not.toHaveProperty("unplacedElections");
      });

      it("goes in as before where the removal was a duplicate's", async () => {
        personWithStoredEdges([
          { ...removedRun, delete_reason: "Duplikat: ta sama kandydatura" },
        ]);
        mockReadBody.mockResolvedValue(
          payload({
            election_type: "Rada gminy",
            election_year: "2024",
            committee: "KWW Nasza Gmina",
          }),
        );

        const result = await handler({} as any);

        expect(result).not.toHaveProperty("unplacedElections");
        // The removed copy takes the restatement, and nothing is offered
        // against it.
        expect(createRevisionTransaction).not.toHaveBeenCalled();
        expect(proposeRevisionTransaction).not.toHaveBeenCalled();
      });
    });

    it("writes the result onto a candidacy already stored without one", async () => {
      // What the backfill turns on: `elected` is set on 15 of the 15,696
      // stored candidacies, and every one of the rest was written before the
      // ingest accepted the field. They are reached by restating them, so the
      // result has to land on the stored edge rather than beside it.
      personWithStoredEdges([storedCandidacy]);
      mockReadBody.mockResolvedValue(
        payload({ election_year: "2024", elected: true }),
      );

      await handler({} as any);

      const call = vi.mocked(createRevisionTransaction).mock.calls[0]!;
      expect(call[3]).toMatchObject({ id: "stored-0" });
      expect(call[4]).toEqual({ ...storedCandidacy, elected: true });
    });

    it("writes the result out and leaves an unrecognised committee for a reviewer", async () => {
      // The guard on the rule above: `enrichedEdge` fills every blank it can,
      // so a revision vouched for because it carries a result would write a
      // one-gmina KWW out with it - which is the review the committee rule
      // exists for. So the result goes out on its own, and the committee is
      // proposed on top of it.
      personWithStoredEdges([storedCandidacy]);
      mockReadBody.mockResolvedValue(
        payload({
          election_year: "2024",
          elected: true,
          committee: "KWW Nasza Gmina",
        }),
      );

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
      const [written] = vi.mocked(createRevisionTransaction).mock.calls;
      expect(written![3]).toMatchObject({ id: "stored-0" });
      expect(written![4]).toEqual({ ...storedCandidacy, elected: true });
      expect(written![5]).toEqual({
        automatic: true,
        approve: true,
        stored: storedCandidacy,
      });
      const call = vi.mocked(proposeRevisionTransaction).mock.calls[0]!;
      expect(call[3]).toMatchObject({ id: "stored-0" });
      expect(call[4]).toMatchObject({
        elected: true,
        committee: "KWW Nasza Gmina",
      });
    });

    describe("PKW's statements of membership and backing", () => {
      const backing = {
        supported_by:
          "popierana przez partię polityczną: Prawo i Sprawiedliwość",
        backing_parties: ["PiS"],
      };

      it("writes them out and leaves an unrecognised committee for a reviewer", async () => {
        personWithStoredEdges([storedCandidacy]);
        mockReadBody.mockResolvedValue(
          payload({
            election_year: "2024",
            committee: "KWW Tomasza Hapunowicza",
            ...backing,
          }),
        );

        await handler({} as any);

        expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
        const [written] = vi.mocked(createRevisionTransaction).mock.calls;
        expect(written![3]).toMatchObject({ id: "stored-0" });
        expect(written![4]).toEqual({ ...storedCandidacy, ...backing });
        expect(written![5]).toEqual({
          automatic: true,
          approve: true,
          stored: storedCandidacy,
        });
        const call = vi.mocked(proposeRevisionTransaction).mock.calls[0]!;
        expect(call[3]).toMatchObject({ id: "stored-0" });
        expect(call[4]).toMatchObject({
          committee: "KWW Tomasza Hapunowicza",
          ...backing,
        });
      });

      it("replaces a statement read differently, on the same candidacy", async () => {
        // The parties are read off the statement through a table that grows:
        // one the site did not name went to „Inne” until it did.
        const stored = {
          ...storedCandidacy,
          supported_by: "popierana przez partię polityczną: Polska 2050",
          backing_parties: ["Inne"],
        };
        personWithStoredEdges([stored]);
        mockReadBody.mockResolvedValue(
          payload({
            election_year: "2024",
            supported_by: "popierana przez partię polityczną: Polska 2050",
            backing_parties: ["Polska 2050"],
          }),
        );

        await handler({} as any);

        expect(proposeRevisionTransaction).not.toHaveBeenCalled();
        expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
        const [written] = vi.mocked(createRevisionTransaction).mock.calls;
        expect(written![3]).toMatchObject({ id: "stored-0" });
        expect(written![4]).toEqual({
          ...stored,
          backing_parties: ["Polska 2050"],
        });
      });

      it("matches a copy still waiting for its committee whatever its statements say", async () => {
        // The copy holds the statements written out without a reviewer and
        // no committee, which a reviewer has not approved yet. A different
        // reading of them is no conflict: were it one, the row would no
        // longer match the copy, and would be stored beside it.
        const stored = {
          ...storedCandidacy,
          supported_by: "popierana przez partię polityczną: Polska 2050",
          backing_parties: ["Inne"],
        };
        personWithStoredEdges([stored]);
        mockReadBody.mockResolvedValue(
          payload({
            election_year: "2024",
            committee: "KWW Nasza Gmina",
            supported_by: "popierana przez partię polityczną: Polska 2050",
            backing_parties: ["Polska 2050"],
          }),
        );

        await handler({} as any);

        const [written] = vi.mocked(createRevisionTransaction).mock.calls;
        expect(written![3]).toMatchObject({ id: "stored-0" });
        expect(written![4]).toEqual({
          ...stored,
          backing_parties: ["Polska 2050"],
        });
        const call = vi.mocked(proposeRevisionTransaction).mock.calls[0]!;
        expect(call[3]).toMatchObject({ id: "stored-0" });
        expect(call[4]).toMatchObject({ committee: "KWW Nasza Gmina" });
      });

      it("writes nothing when the stored statements say the same", async () => {
        const stored = { ...storedCandidacy, ...backing };
        personWithStoredEdges([stored]);
        mockReadBody.mockResolvedValue(
          payload({ election_year: "2024", ...backing }),
        );

        await handler({} as any);

        expect(createRevisionTransaction).not.toHaveBeenCalled();
        expect(proposeRevisionTransaction).not.toHaveBeenCalled();
      });
    });

    it("writes onto the stored candidacy, not beside it", async () => {
      // The whole point: `committee` is part of edgeIdentity, so without this
      // the restated candidacy hashes to a new document id and 10476 edges
      // become 20952.
      personWithStoredEdges([storedCandidacy]);
      mockReadBody.mockResolvedValue(
        payload({
          election_year: "2024",
          committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
          party: "PiS",
          party_from_committee: true,
        }),
      );

      await handler({} as any);

      expect(proposeRevisionTransaction).not.toHaveBeenCalled();
      // The committee map vouched for this one, so it is written out rather
      // than proposed - through the same path any approved revision takes.
      expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
      const call = vi.mocked(createRevisionTransaction).mock.calls[0]!;
      expect(call[3]).toMatchObject({ id: "stored-0" });
      expect(call[4]).toEqual({
        ...storedCandidacy,
        committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
        party: "PiS",
      });
      expect(call[5]).toMatchObject({ approve: true });
    });

    it("leaves an unrecognised committee for a reviewer", async () => {
      // A one-gmina KWW is usually harmless, but it is also where a misspelt
      // national committee hides, and nothing has vouched for this one.
      personWithStoredEdges([storedCandidacy]);
      mockReadBody.mockResolvedValue(
        payload({
          election_year: "2024",
          committee: "Komitet Wyborczy Wyborców Wspólny Kalisz",
        }),
      );

      await handler({} as any);

      expect(createRevisionTransaction).not.toHaveBeenCalled();
      expect(proposeRevisionTransaction).toHaveBeenCalledTimes(1);
      expect(
        vi.mocked(proposeRevisionTransaction).mock.calls[0]![5],
      ).toMatchObject({ automatic: true });
    });

    it("says what became of the proposals it made", async () => {
      // A reviewer's answer stands, so restating an answered candidacy writes
      // nothing - and the response is the only place a run can count that.
      personWithStoredEdges([storedCandidacy]);
      mockReadBody.mockResolvedValue(
        payload({
          election_year: "2024",
          committee: "Komitet Wyborczy Wyborców Wspólny Kalisz",
        }),
      );
      vi.mocked(proposeRevisionTransaction).mockResolvedValueOnce({
        revisionRef: { id: "proposal_stored-0_x" },
        targetRef: { id: "stored-0" },
        outcome: "decided",
      } as never);

      const result = await handler({} as any);

      expect(result).toMatchObject({ proposals: { decided: 1 } });
    });

    it("says nothing about proposals when it made none", async () => {
      personWithStoredEdges([storedCandidacy]);
      mockReadBody.mockResolvedValue(payload({ election_year: "2024" }));

      const result = await handler({} as any);

      expect(result).not.toHaveProperty("proposals");
    });

    it("keeps a candidacy off the public site if that is where it was", async () => {
      // 9123 of the 10476 have no revision_id. Learning their committee is not
      // a decision to publish them.
      personWithStoredEdges([storedCandidacy]);
      mockReadBody.mockResolvedValue(
        payload({
          election_year: "2024",
          committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
          party_from_committee: true,
        }),
      );

      await handler({} as any);

      // The stored edge is handed over whole, which is what carries its
      // visibility - and its votes, and anything else it owns - through the
      // `set` that writes the revision.
      expect(vi.mocked(createRevisionTransaction).mock.calls[0]![5]).toEqual({
        automatic: true,
        approve: true,
        stored: expect.objectContaining({ type: "election" }),
      });
    });

    it("keeps a published candidacy published", async () => {
      personWithStoredEdges([{ ...storedCandidacy, published: true }]);
      mockReadBody.mockResolvedValue(
        payload({
          election_year: "2024",
          committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
          party_from_committee: true,
        }),
      );

      await handler({} as any);

      const call = vi.mocked(createRevisionTransaction).mock.calls[0]!;
      expect(call[5]).toMatchObject({
        stored: expect.objectContaining({ published: true }),
      });
      // No visibility of its own: deciding it here rather than carrying the
      // stored document's is what published/unpublished a candidacy by
      // accident.
      expect(call[5]).not.toHaveProperty("published");
      // The pointer to the old revision is not copied into the new one.
      expect(call[4]).not.toHaveProperty("revision_id");
    });

    it("says nothing when it has nothing to add", async () => {
      // Re-running the pipeline must not leave a revision per candidacy per
      // night.
      personWithStoredEdges([
        {
          ...storedCandidacy,
          committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
          party: "PiS",
        },
      ]);
      mockReadBody.mockResolvedValue(
        payload({
          election_year: "2024",
          committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
          party: "PiS",
          party_from_committee: true,
        }),
      );

      await handler({} as any);

      expect(proposeRevisionTransaction).not.toHaveBeenCalled();
      expect(createRevisionTransaction).not.toHaveBeenCalled();
    });

    it("gives two committees two candidacies, not one twice", async () => {
      // Three indistinguishable 2024 bids in one powiat are candidates for
      // every row. Without a claim per row the second would be written over
      // the document the first just took.
      personWithStoredEdges([storedCandidacy, storedCandidacy]);
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: [],
        companies: [],
        elections: [
          {
            election_type: "Samorząd",
            teryt: "1465",
            election_year: "2024",
            committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
            party_from_committee: true,
          },
          {
            election_type: "Samorząd",
            teryt: "1465",
            election_year: "2024",
            committee: "Komitet Wyborczy Nowa Lewica",
            party_from_committee: true,
          },
        ],
      });
      // The second election repeats the region lookup and the edge query.
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [storedCandidacy, storedCandidacy].map((edge, index) => ({
          id: `stored-${index}`,
          data: () => edge,
        })),
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledTimes(2);
      const targets = vi
        .mocked(createRevisionTransaction)
        .mock.calls.map((call) => (call[3] as { id: string }).id);
      expect(targets).toEqual(["stored-0", "stored-1"]);
    });

    it("matches two repeated rows onto the two edges already stored", async () => {
      // Two indistinguishable bids and two stored candidacies saying the same:
      // both rows have a document to land on and nothing should be written.
      //
      // The claim used to be counted twice - once by `occurrence`, once by
      // filtering out what this request had taken - so the second row found
      // nothing and wrote a third candidacy. Round-tripping the 31 August
      // export found 826 such groups across 605 people, each of which a
      // re-upload would have grown.
      personWithStoredEdges([storedCandidacy, storedCandidacy]);
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: [],
        companies: [],
        elections: [
          { election_type: "Samorząd", teryt: "1465", election_year: "2024" },
          { election_type: "Samorząd", teryt: "1465", election_year: "2024" },
        ],
      });
      // Both rows read the region and the siblings for themselves.
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [storedCandidacy, storedCandidacy].map((edge, index) => ({
          id: `stored-${index}`,
          data: () => edge,
        })),
      });

      const result = await handler({} as any);

      expect(createRevisionTransaction).not.toHaveBeenCalled();
      expect(proposeRevisionTransaction).not.toHaveBeenCalled();
      expect(result.elections!.map((e) => e.edgeId)).toEqual([
        "stored-0",
        "stored-1",
      ]);
    });

    it("still writes the row the site has no edge for", async () => {
      // The other half of the same rule: the collection settles at
      // max(rows, stored), so a third row against two stored edges is a third
      // candidacy rather than a silent drop.
      personWithStoredEdges([storedCandidacy, storedCandidacy]);
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: [],
        companies: [],
        elections: [
          { election_type: "Samorząd", teryt: "1465", election_year: "2024" },
          { election_type: "Samorząd", teryt: "1465", election_year: "2024" },
          { election_type: "Samorząd", teryt: "1465", election_year: "2024" },
        ],
      });
      for (let row = 1; row < 3; row++) {
        mockGet.mockResolvedValueOnce({
          empty: false,
          docs: [
            { ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) },
          ],
        });
        mockGet.mockResolvedValueOnce({
          empty: false,
          docs: [storedCandidacy, storedCandidacy].map((edge, index) => ({
            id: `stored-${index}`,
            data: () => edge,
          })),
        });
      }

      const result = await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
      const edgeIds = result.elections!.map((e) => e.edgeId);
      expect(edgeIds.slice(0, 2)).toEqual(["stored-0", "stored-1"]);
      expect(edgeIds[2]).not.toBe("stored-0");
      expect(edgeIds[2]).not.toBe("stored-1");
    });

    it("does not let a bare row re-take the candidacy it just enriched", async () => {
      // The query cannot see the uncommitted batch, so the enriched edge still
      // reads back bare - and a row carrying no committee matches it exactly.
      // Taking it again would silently drop a second, real candidacy.
      personWithStoredEdges([storedCandidacy]);
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: [],
        companies: [],
        elections: [
          {
            election_type: "Samorząd",
            teryt: "1465",
            election_year: "2024",
            committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
            party_from_committee: true,
          },
          { election_type: "Samorząd", teryt: "1465", election_year: "2024" },
        ],
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [{ id: "stored-0", data: () => storedCandidacy }],
      });

      const result = await handler({} as any);

      // One enriched in place, one created as a second candidacy.
      expect(createRevisionTransaction).toHaveBeenCalledTimes(2);
      expect(result.elections).toHaveLength(2);
      const [enriched, created] = result.elections!;
      expect(enriched!.edgeId).toBe("stored-0");
      expect(created!.edgeId).not.toBe("stored-0");
    });

    it("does not create a new candidacy on top of an enriched one", async () => {
      // An enriched edge keeps the id it was created under while its fields
      // have moved on, so a later bare row hashes straight back onto it - and
      // the create path ends in a `set`, which would erase the committee.
      // The id has to be the one the bare row really computes, or this passes
      // whatever the code does.
      const enrichedId = edgeDocumentId(storedCandidacy as EdgeLike, 0);
      personWithStoredEdges([storedCandidacy], [enrichedId]);
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: [],
        companies: [],
        elections: [
          {
            election_type: "Samorząd",
            teryt: "1465",
            election_year: "2024",
            committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
            party_from_committee: true,
          },
          { election_type: "Samorząd", teryt: "1465", election_year: "2024" },
        ],
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [{ id: enrichedId, data: () => storedCandidacy }],
      });

      const result = await handler({} as any);

      // Call 0 is the enrichment of the stored edge; call 1 is the second
      // candidacy, which must not land on the document call 0 just rewrote.
      const created = vi.mocked(createRevisionTransaction).mock.calls[1]!;
      expect((created[3] as { id: string }).id).not.toBe(enrichedId);
      expect(result.elections![1]!.edgeId).not.toBe(enrichedId);
    });

    it("maps the pipeline's row onto a candidacy a reviewer narrowed down", async () => {
      // A reader said which council the „Samorząd" candidacy was for, through
      // the relation dialogs; the pipeline goes on sending „Samorząd". Read as
      // a disagreement, the row would be written beside the corrected one - at
      // the next id along, because the corrected one still holds the id the
      // row hashes to - and the vague candidacy would be back as a duplicate.
      const narrowedId = edgeDocumentId(storedCandidacy as EdgeLike, 0);
      personWithStoredEdges(
        [{ ...storedCandidacy, position: "Rada gminy" }],
        [narrowedId],
      );
      mockReadBody.mockResolvedValue(payload({ election_year: "2024" }));

      const result = await handler({} as any);

      expect(createRevisionTransaction).not.toHaveBeenCalled();
      expect(proposeRevisionTransaction).not.toHaveBeenCalled();
      expect(result.elections![0]!.edgeId).toBe(narrowedId);
    });

    describe("a council seat won and a mayoral race lost in one town", () => {
      // Marcin Witko's 2010 in Tomaszów Mazowiecki, as the 10-12 night stored
      // it. The pipeline sends both as „Samorząd” in his powiat under one
      // committee, so the result is the only thing that tells the two rows,
      // and the two copies they were stored as, apart. The night sent the lost
      // one first.
      const committee = "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ";
      const copy = {
        ...storedCandidacy,
        start_date: "2010-01-01",
        party: "PiS",
        committee,
      };
      const row = {
        election_type: "Samorząd",
        teryt: "1465",
        election_year: "2010",
        party: "PiS",
        committee,
        party_from_committee: true,
      };
      const lostThenWon = {
        name: "Test Person",
        parties: [],
        companies: [],
        elections: [
          { ...row, elected: false },
          { ...row, elected: true },
        ],
      };

      /** The person, then the region and the stored copies once per row. */
      function storedCopies(stored: Record<string, unknown>[], ids: string[]) {
        personWithStoredEdges(stored, ids);
        mockGet.mockResolvedValueOnce({
          empty: false,
          docs: [
            { ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) },
          ],
        });
        mockGet.mockResolvedValueOnce({
          empty: false,
          docs: stored.map((edge, index) => ({
            id: ids[index],
            data: () => edge,
          })),
        });
      }

      it.each([
        ["the won copy sorts first", ["copy-a-won", "copy-b-lost"]],
        ["the lost copy sorts first", ["copy-b-won", "copy-a-lost"]],
      ])(
        "sends each run back to its own copy when %s",
        async (_, [wonId, lostId]) => {
          // Paired by position, the lost row took whichever copy sorted first.
          // With the won one first, the won row was left the lost copy and
          // wrote its win onto it, approved; with the lost one first, it found
          // nothing and stored the win a third time.
          storedCopies([{ ...copy, elected: true }, copy], [wonId!, lostId!]);
          mockReadBody.mockResolvedValue(lostThenWon);

          const result = await handler({} as any);

          expect(createRevisionTransaction).not.toHaveBeenCalled();
          expect(proposeRevisionTransaction).not.toHaveBeenCalled();
          expect(result.elections!.map((e) => e.edgeId)).toEqual([
            lostId,
            wonId,
          ]);
        },
      );

      it("stores the lost run as the new copy when only the won one is stored", async () => {
        // A blank row fits a won copy as well as a blank one, so placed in the
        // payload's order the lost run took the won copy, and the won run was
        // stored again beside it: two wins where PKW records one.
        storedCopies([{ ...copy, elected: true }], ["copy-won"]);
        mockReadBody.mockResolvedValue(lostThenWon);

        const result = await handler({} as any);

        expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
        const written = vi.mocked(createRevisionTransaction).mock.calls[0]!;
        expect(written[4]).not.toHaveProperty("elected");
        const [lost, won] = result.elections!;
        expect(won!.edgeId).toBe("copy-won");
        expect(lost!.edgeId).not.toBe("copy-won");
        expect(lost!.created).toBe(true);
      });

      it.each([
        ["the won copy sorts first", ["copy-a-won", "copy-b-lost"]],
        ["the lost copy sorts first", ["copy-b-won", "copy-a-lost"]],
      ])(
        "names each run's office on its own copy when %s",
        async (_, [wonId, lostId]) => {
          // What the pipeline sends once it carries the office: the two rows
          // are told apart at last, and each is written onto the „Samorząd”
          // copy that agrees with it about the result.
          storedCopies([{ ...copy, elected: true }, copy], [wonId!, lostId!]);
          mockReadBody.mockResolvedValue({
            ...lostThenWon,
            elections: [
              { ...row, election_type: "Prezydent", elected: false },
              { ...row, election_type: "Rada miasta", elected: true },
            ],
          });

          const result = await handler({} as any);

          const written = Object.fromEntries(
            vi
              .mocked(createRevisionTransaction)
              .mock.calls.map((call) => [
                (call[3] as { id: string }).id,
                call[4],
              ]),
          );
          expect(written).toEqual({
            [wonId!]: { ...copy, position: "Rada miasta", elected: true },
            [lostId!]: { ...copy, position: "Prezydent" },
          });
          expect(proposeRevisionTransaction).not.toHaveBeenCalled();
          expect(result.elections!.map((e) => e.edgeId)).toEqual([
            lostId,
            wonId,
          ]);
        },
      );
    });

    describe("the office of a stored „Samorząd” candidacy", () => {
      const kww = "KWW Nasza Gmina";

      it("is written out without a reviewer: PKW's files say it", async () => {
        personWithStoredEdges([{ ...storedCandidacy, committee: kww }]);
        mockReadBody.mockResolvedValue(
          payload({
            election_type: "Rada gminy",
            election_year: "2024",
            committee: kww,
          }),
        );

        await handler({} as any);

        expect(proposeRevisionTransaction).not.toHaveBeenCalled();
        const call = vi.mocked(createRevisionTransaction).mock.calls[0]!;
        expect(call[3]).toMatchObject({ id: "stored-0" });
        expect(call[4]).toEqual({
          ...storedCandidacy,
          committee: kww,
          position: "Rada gminy",
        });
        expect(call[5]).toMatchObject({ approve: true });
      });

      it("is written out beside a committee nobody recognised, which waits for a reviewer", async () => {
        // All eight of Robert Marek Starzyński's runs on 2026-10-24: each row
        // named its office and a one-gmina KWW, and the page said „Samorząd”
        // for as long as the committees waited.
        personWithStoredEdges([storedCandidacy]);
        mockReadBody.mockResolvedValue(
          payload({
            election_type: "Rada gminy",
            election_year: "2024",
            committee: kww,
          }),
        );

        await handler({} as any);

        expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
        const written = vi.mocked(createRevisionTransaction).mock.calls[0]!;
        expect(written[3]).toMatchObject({ id: "stored-0" });
        expect(written[4]).toEqual({
          ...storedCandidacy,
          position: "Rada gminy",
        });
        expect(written[5]).toMatchObject({ approve: true });
        // The offer is the whole of what the row says, so approving it writes
        // the committee onto the office already there.
        const call = vi.mocked(proposeRevisionTransaction).mock.calls[0]!;
        expect(call[4]).toEqual({
          ...storedCandidacy,
          position: "Rada gminy",
          committee: kww,
        });
      });

      it("goes out with the result, in one revision", async () => {
        // Starzyński's 2010 wójt race, won, under a KWW.
        personWithStoredEdges([
          { ...storedCandidacy, start_date: "2010-01-01" },
        ]);
        mockReadBody.mockResolvedValue(
          payload({
            election_type: "Wójt",
            election_year: "2010",
            elected: true,
            committee: kww,
          }),
        );

        await handler({} as any);

        expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
        expect(vi.mocked(createRevisionTransaction).mock.calls[0]![4]).toEqual({
          ...storedCandidacy,
          start_date: "2010-01-01",
          position: "Wójt",
          elected: true,
        });
        expect(proposeRevisionTransaction).toHaveBeenCalledTimes(1);
      });

      it("is left in an offer a reviewer has answered", async () => {
        // Their answer was about the whole of it, and it stands.
        personWithStoredEdges([storedCandidacy]);
        mockReadBody.mockResolvedValue(
          payload({
            election_type: "Rada gminy",
            election_year: "2024",
            committee: kww,
          }),
        );
        vi.mocked(proposeRevisionTransaction).mockResolvedValueOnce({
          revisionRef: { id: "proposal_stored-0_x" },
          targetRef: { id: "stored-0" },
          outcome: "decided",
        } as never);

        await handler({} as any);

        expect(createRevisionTransaction).not.toHaveBeenCalled();
      });

      it("is not written onto a removed candidacy", async () => {
        personWithStoredEdges([
          { ...storedCandidacy, deleted: true, delete_reason: "duplikat" },
        ]);
        mockReadBody.mockResolvedValue(
          payload({
            election_type: "Rada gminy",
            election_year: "2024",
            committee: kww,
          }),
        );

        await handler({} as any);

        expect(createRevisionTransaction).not.toHaveBeenCalled();
      });

      it("writes nothing more once it is stored, and offers the committee again", async () => {
        // The send after the first: the office is there, the committee still
        // waits, and restating the offer is `proposeRevisionTransaction`'s to
        // leave alone.
        personWithStoredEdges([{ ...storedCandidacy, position: "Rada gminy" }]);
        mockReadBody.mockResolvedValue(
          payload({
            election_type: "Rada gminy",
            election_year: "2024",
            committee: kww,
          }),
        );

        await handler({} as any);

        expect(createRevisionTransaction).not.toHaveBeenCalled();
        expect(proposeRevisionTransaction).toHaveBeenCalledTimes(1);
      });
    });

    describe("a candidacy stored with no office at all", () => {
      const kww = "KWW Nasza Gmina";
      const { position: _, ...bare } = storedCandidacy;

      it("is named in a year that held only local elections", async () => {
        // Hubert Papaj's 2018 mayoral race in Jelenia Góra, live with no office
        // since the March upload.
        personWithStoredEdges([{ ...bare, start_date: "2018-01-01" }]);
        mockReadBody.mockResolvedValue(
          payload({
            election_type: "Prezydent",
            election_year: "2018",
            committee: kww,
          }),
        );

        await handler({} as any);

        expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
        expect(vi.mocked(createRevisionTransaction).mock.calls[0]![4]).toEqual({
          ...bare,
          start_date: "2018-01-01",
          position: "Prezydent",
        });
        expect(
          vi.mocked(proposeRevisionTransaction).mock.calls[0]![4],
        ).toMatchObject({ position: "Prezydent", committee: kww });
      });

      it("is named without a reviewer when nothing else comes with it", async () => {
        personWithStoredEdges([{ ...bare, start_date: "2018-01-01" }]);
        mockReadBody.mockResolvedValue(
          payload({ election_type: "Prezydent", election_year: "2018" }),
        );

        await handler({} as any);

        expect(proposeRevisionTransaction).not.toHaveBeenCalled();
        expect(vi.mocked(createRevisionTransaction).mock.calls[0]![4]).toEqual({
          ...bare,
          start_date: "2018-01-01",
          position: "Prezydent",
        });
      });

      it("waits for a reviewer whole in a year that held the European election too", async () => {
        // A 2024 copy with no office could be the European run, so nothing of
        // the row is written - its result neither, which would leave a revision
        // that does not say which office it was for.
        personWithStoredEdges([bare]);
        mockReadBody.mockResolvedValue(
          payload({
            election_type: "Prezydent",
            election_year: "2024",
            elected: true,
            committee: kww,
          }),
        );

        await handler({} as any);

        expect(createRevisionTransaction).not.toHaveBeenCalled();
        expect(
          vi.mocked(proposeRevisionTransaction).mock.calls[0]![4],
        ).toMatchObject({ position: "Prezydent", elected: true });
      });
    });

    it("still creates a candidacy the database does not have", async () => {
      personWithStoredEdges([]);
      mockReadBody.mockResolvedValue(
        payload({
          election_year: "2024",
          committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
          party_from_committee: true,
        }),
      );

      const result = await handler({} as any);

      expect(proposeRevisionTransaction).not.toHaveBeenCalled();
      expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
      // New, and left for a reviewer: a candidacy is never verified.
      expect(result.elections).toEqual([
        expect.objectContaining({ created: true, published: false }),
      ]);
    });

    it("says it created only the candidacy it wrote beside the stored one", async () => {
      // The rows of "does not let a bare row re-take the candidacy it just
      // enriched": the first fills in the stored candidacy, the second is a
      // second bid. A night counts the second alone as new.
      personWithStoredEdges([storedCandidacy]);
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: [],
        companies: [],
        elections: [
          {
            election_type: "Samorząd",
            teryt: "1465",
            election_year: "2024",
            committee: "Komitet Wyborczy Prawo i Sprawiedliwość",
            party_from_committee: true,
          },
          { election_type: "Samorząd", teryt: "1465", election_year: "2024" },
        ],
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [{ ref: { id: "teryt1465" }, id: "teryt1465", data: () => ({}) }],
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [{ id: "stored-0", data: () => storedCandidacy }],
      });

      const result = await handler({} as any);

      expect(
        result.elections!.map(({ created, published }) => ({
          created,
          published,
        })),
      ).toEqual([
        { created: false, published: false },
        { created: true, published: false },
      ]);
    });

    it("says nothing was created for a candidacy restated as stored", async () => {
      personWithStoredEdges([storedCandidacy]);
      mockReadBody.mockResolvedValue(payload({ election_year: "2024" }));

      const result = await handler({} as any);

      expect(result.elections).toEqual([
        {
          nodeId: "teryt1465",
          edgeId: "stored-0",
          created: false,
          published: false,
        },
      ]);
    });

    describe("a mandate that ended, and a seat taken over", () => {
      // A 2024 seat its holder gave up, and the run of whoever took it over.
      const won = { ...storedCandidacy, elected: true };
      const ending = {
        election_year: "2024",
        elected: true,
        end_date: "2024-06-04",
        end_reason: "zrzeczenie się mandatu",
      };
      const ended = {
        ...won,
        end_date: "2024-06-04",
        end_reason: "zrzeczenie się mandatu",
      };
      const placedOnStored = [
        {
          nodeId: "teryt1465",
          edgeId: "stored-0",
          created: false,
          published: false,
        },
      ];

      it("writes when the mandate ended and why onto the won candidacy", async () => {
        personWithStoredEdges([won]);
        mockReadBody.mockResolvedValue(payload(ending));

        const result = await handler({} as any);

        expect(proposeRevisionTransaction).not.toHaveBeenCalled();
        expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
        const [written] = vi.mocked(createRevisionTransaction).mock.calls;
        expect(written![3]).toMatchObject({ id: "stored-0" });
        expect(written![4]).toEqual(ended);
        expect(written![5]).toEqual({
          automatic: true,
          approve: true,
          stored: won,
        });
        expect(result.elections).toEqual(placedOnStored);
      });

      it("writes a seat taken over onto the candidacy, as won", async () => {
        personWithStoredEdges([storedCandidacy]);
        mockReadBody.mockResolvedValue(
          payload({
            election_year: "2024",
            elected: true,
            seat_from: "2024-09-16",
          }),
        );

        await handler({} as any);

        expect(proposeRevisionTransaction).not.toHaveBeenCalled();
        const [written] = vi.mocked(createRevisionTransaction).mock.calls;
        expect(written![3]).toMatchObject({ id: "stored-0" });
        expect(written![4]).toEqual({
          ...storedCandidacy,
          elected: true,
          seat_from: "2024-09-16",
        });
        expect(written![5]).toMatchObject({ approve: true });
      });

      it("writes them out and leaves an unrecognised committee for a reviewer", async () => {
        personWithStoredEdges([won]);
        mockReadBody.mockResolvedValue(
          payload({ ...ending, committee: "KWW Nasza Gmina" }),
        );

        await handler({} as any);

        expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
        const [written] = vi.mocked(createRevisionTransaction).mock.calls;
        expect(written![4]).toEqual(ended);
        expect(written![5]).toMatchObject({ approve: true });
        const call = vi.mocked(proposeRevisionTransaction).mock.calls[0]!;
        expect(call[3]).toMatchObject({ id: "stored-0" });
        expect(call[4]).toEqual({ ...ended, committee: "KWW Nasza Gmina" });
      });

      it("leaves another stored day as it is", async () => {
        personWithStoredEdges([ended]);
        mockReadBody.mockResolvedValue(
          payload({ ...ending, end_date: "2024-06-05" }),
        );

        const result = await handler({} as any);

        expect(createRevisionTransaction).not.toHaveBeenCalled();
        expect(proposeRevisionTransaction).not.toHaveBeenCalled();
        expect(result.elections).toEqual(placedOnStored);
      });

      it("writes no end back that somebody cleared", async () => {
        personWithStoredEdges([{ ...won, end_date: "", end_reason: "" }]);
        mockReadBody.mockResolvedValue(payload(ending));

        const result = await handler({} as any);

        expect(createRevisionTransaction).not.toHaveBeenCalled();
        expect(proposeRevisionTransaction).not.toHaveBeenCalled();
        expect(result.elections).toEqual(placedOnStored);
      });

      it("keeps the row on the copy whose day it disagrees with", async () => {
        // The copy waits for its committee, so the row says more than it does:
        // read as a conflict, the row was a second candidacy beside it.
        personWithStoredEdges([ended]);
        mockReadBody.mockResolvedValue(
          payload({
            ...ending,
            end_date: "2024-06-05",
            committee: "KWW Nasza Gmina",
          }),
        );

        const result = await handler({} as any);

        expect(createRevisionTransaction).not.toHaveBeenCalled();
        const call = vi.mocked(proposeRevisionTransaction).mock.calls[0]!;
        expect(call[3]).toMatchObject({ id: "stored-0" });
        expect(call[4]).toEqual({ ...ended, committee: "KWW Nasza Gmina" });
        expect(result.elections).toEqual(placedOnStored);
      });

      it("dates and explains an end stored without a day or a reason", async () => {
        personWithStoredEdges([{ ...won, end_reason: UNKNOWN_END_REASON }]);
        mockReadBody.mockResolvedValue(
          payload({ ...ending, committee: "KWW Nasza Gmina" }),
        );

        await handler({} as any);

        // Both go out at once, whatever else the row leaves for a reviewer.
        const [written] = vi.mocked(createRevisionTransaction).mock.calls;
        expect(written![3]).toMatchObject({ id: "stored-0" });
        expect(written![4]).toEqual(ended);
        expect(written![5]).toMatchObject({ approve: true });
      });

      it("fills in an end the edit form saved on the vote day", async () => {
        personWithStoredEdges([{ ...won, end_date: "2024-04-07" }]);
        mockReadBody.mockResolvedValue(payload(ending));

        await handler({} as any);

        const [written] = vi.mocked(createRevisionTransaction).mock.calls;
        expect(written![3]).toMatchObject({ id: "stored-0" });
        expect(written![4]).toEqual(ended);
        expect(written![5]).toMatchObject({ approve: true });
      });
    });
  });

  describe("a person the database already has", () => {
    /** Queue a lookup that finds `nodes` already holding this person.
     *
     * The one document is the whole answer: what a revision would carry, and
     * the visibility and counters no revision carries. Both are read off it,
     * so the ingest never asks for the person a second time.
     */
    function personExists(stored: Record<string, unknown>, published = false) {
      mockGet.mockReset();
      mockDoc.mockReset();
      mockDoc.mockReturnValue({
        id: "person-id",
        parent: nodesParent,
        ref: mockRef,
      });
      mockGet.mockResolvedValueOnce({
        empty: false,
        docs: [
          {
            id: "person-id",
            ref: mockRef,
            data: () => ({ ...stored, published }),
          },
        ],
      });
    }

    it("writes the party the pipeline has learned since", async () => {
      // The whole point of mapping committees to parties: 6077 people are
      // already stored, and until now nothing the pipeline learned about one
      // of them was ever written back.
      personExists({ name: "Test Person", type: "person", parties: [] });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["PiS"],
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.objectContaining({ uid: "test-user-id" }),
        expect.anything(),
        expect.objectContaining({ parties: ["PiS"] }),
        expect.objectContaining({ automatic: true, approve: false }),
      );
    });

    it("leaves the person in the listings they were in", async () => {
      // `/api/nodes` filters on `stats.isApproved == true`, and a Firestore
      // equality filter does not match a document that lacks the field. Losing
      // `stats` to the overwrite left five measured people published and
      // unreachable - the page was up, nothing linked to it. The endpoint hands
      // the stored document over; `createRevisionTransaction` is what carries
      // the fields through, and is covered in its own test.
      const stats = { isApproved: true, notesCount: 2, nodeGroupSize: 4 };
      personExists(
        { name: "Test Person", type: "person", parties: [], stats },
        true,
      );
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["PiS"],
        companies: [],
        elections: [],
      });

      await handler({} as any);

      const call = vi.mocked(createRevisionTransaction).mock.calls[0]!;
      expect(call[5]).toMatchObject({
        stored: expect.objectContaining({ stats }),
      });
      // And not restated as data: a revision describes the person, not the
      // counters something else maintains about them.
      expect(call[4]).not.toHaveProperty("stats");
    });

    it("leaves a live page live", async () => {
      // A revision is written to its target with `set`, and `published` is not
      // part of any revision, so an update that does not carry it takes the
      // page off the site. Re-running the scrapers over the 889 published
      // people did exactly that.
      personExists({ name: "Test Person", type: "person", parties: [] }, true);
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["PiS"],
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.objectContaining({ uid: "test-user-id" }),
        expect.anything(),
        expect.anything(),
        {
          automatic: true,
          // A live page's node is a copy of an approved revision, so the update
          // has to be approved with it rather than left pending.
          approve: true,
          // Visibility rides along with the rest of what the node owns rather
          // than being decided here.
          stored: expect.objectContaining({ published: true }),
        },
      );
    });

    it("leaves a draft a draft", async () => {
      // The other half of the same rule: learning a party about somebody
      // nobody has published must not publish them.
      personExists({ name: "Test Person", type: "person", parties: [] }, false);
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["PiS"],
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.objectContaining({ uid: "test-user-id" }),
        expect.anything(),
        expect.anything(),
        {
          automatic: true,
          approve: false,
          stored: expect.objectContaining({ published: false }),
        },
      );
    });

    it("keeps what it already knew", async () => {
      // A revision is written to the node wholesale, so anything the payload
      // does not mention has to be carried over or it is deleted.
      personExists({
        name: "Test Person",
        type: "person",
        parties: ["PO"],
        wikipedia: "https://pl.wikipedia.org/wiki/Test",
      });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["PiS"],
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.objectContaining({ uid: "test-user-id" }),
        expect.anything(),
        expect.objectContaining({
          parties: ["PO", "PiS"],
          wikipedia: "https://pl.wikipedia.org/wiki/Test",
        }),
        expect.objectContaining({ automatic: true }),
      );
    });

    it("stores „Inne” after the named parties", async () => {
      // Chips are drawn in stored order, and by name alone „Inne” comes ahead
      // of PiS: the page would lead with the grey chip.
      personExists({ name: "Test Person", type: "person", parties: ["PiS"] });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["Inne"],
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ parties: ["PiS", "Inne"] }),
        expect.anything(),
      );
    });

    describe("a lone „Inne”", () => {
      // What a page that went up naming no party carries (`partyFloor`):
      // the least it names, until the pipeline finds a party.
      async function sends(stored: string[], sent: string[]) {
        personExists({ name: "Test Person", type: "person", parties: stored });
        mockReadBody.mockResolvedValue({
          name: "Test Person",
          parties: sent,
          companies: [],
          elections: [],
        });
        return handler({} as any);
      }
      const written = () =>
        (
          vi.mocked(createRevisionTransaction).mock.calls[0]![4] as {
            parties: string[];
          }
        ).parties;

      it("gives way to a party the payload names", async () => {
        await sends(["Inne"], ["PiS"]);
        expect(written()).toEqual(["PiS"]);
      });

      it("stays where the payload names it too", async () => {
        await sends(["Inne"], ["PiS", "Inne"]);
        expect(written()).toEqual(["PiS", "Inne"]);
      });

      it("stays where the payload names no party", async () => {
        const result = await sends(["Inne"], []);
        expect(createRevisionTransaction).not.toHaveBeenCalled();
        expect(result).toMatchObject({ person: "unchanged" });
      });

      it("is not one beside a named party, which keeps it", async () => {
        await sends(["PO", "Inne"], ["PiS"]);
        expect(written()).toEqual(["PO", "PiS", "Inne"]);
      });
    });

    it("writes nothing when it has nothing new to say", async () => {
      // Otherwise every nightly run leaves a revision on every person.
      personExists({ name: "Test Person", type: "person", parties: ["PiS"] });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["PiS"],
        companies: [],
        elections: [],
      });

      const result = await handler({} as any);

      expect(createRevisionTransaction).not.toHaveBeenCalled();
      // And says so, so a caller submitting a region can tell a run that
      // changed nothing from one that did.
      expect(result).toMatchObject({ person: "unchanged" });
    });

    it("reports the person as updated when it did write one", async () => {
      personExists({ name: "Test Person", type: "person", parties: [] });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["PiS"],
        companies: [],
        elections: [],
      });

      const result = await handler({} as any);

      expect(result).toMatchObject({ person: "updated" });
    });

    it("leaves a hand-curated list of parties alone", async () => {
      // The union can only widen, so before `partiesSource` a reviewer who
      // removed a party got it back on the next run - there was no way to say
      // "not this one". The marker is what /api/revisions/create stamps when a
      // person proposal states `parties` at all.
      personExists({
        name: "Test Person",
        type: "person",
        parties: ["PO"],
        partiesSource: "manual",
      });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["SLD"],
        companies: [],
        elections: [],
      });

      const result = await handler({} as any);

      expect(createRevisionTransaction).not.toHaveBeenCalled();
      expect(result).toMatchObject({ person: "unchanged" });
    });

    it("still learns the other fields on a person whose parties are pinned", async () => {
      // The marker pins one field, not the whole node.
      personExists({
        name: "Test Person",
        type: "person",
        parties: ["PO"],
        partiesSource: "manual",
      });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["SLD"],
        wikipedia: "https://pl.wikipedia.org/wiki/Test",
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.objectContaining({ uid: "test-user-id" }),
        expect.anything(),
        expect.objectContaining({
          parties: ["PO"],
          wikipedia: "https://pl.wikipedia.org/wiki/Test",
        }),
        expect.objectContaining({ automatic: true }),
      );
    });

    describe("the main party", () => {
      const written = () =>
        vi.mocked(createRevisionTransaction).mock.calls.at(-1)?.[4] as
          Record<string, unknown> | undefined;

      it("stores the pipeline's where the lists leave a choice", async () => {
        personExists({
          name: "Test Person",
          type: "person",
          parties: ["PSL", "PiS"],
        });
        mockReadBody.mockResolvedValue({
          name: "Test Person",
          parties: ["PSL"],
          mainParty: "PSL",
          companies: [],
          elections: [],
        });

        await handler({} as any);

        expect(written()).toMatchObject({ mainParty: "PSL" });
      });

      it("stores nothing the lists already say", async () => {
        personExists({ name: "Test Person", type: "person", parties: ["PiS"] });
        mockReadBody.mockResolvedValue({
          name: "Test Person",
          parties: ["PiS"],
          mainParty: "PiS",
          companies: [],
          elections: [],
        });

        const result = await handler({} as any);

        expect(createRevisionTransaction).not.toHaveBeenCalled();
        expect(result).toMatchObject({ person: "unchanged" });
      });

      it("leaves one a person chose", async () => {
        personExists({
          name: "Test Person",
          type: "person",
          parties: ["PSL", "PiS"],
          mainParty: "PiS",
          partiesSource: "manual",
        });
        mockReadBody.mockResolvedValue({
          name: "Test Person",
          parties: ["PSL"],
          mainParty: "PSL",
          companies: [],
          elections: [],
        });

        const result = await handler({} as any);

        expect(result).toMatchObject({ person: "unchanged" });
      });

      it("fills one in on a page a person set the parties of without one", async () => {
        personExists({
          name: "Test Person",
          type: "person",
          parties: ["PSL", "PiS"],
          partiesSource: "manual",
        });
        mockReadBody.mockResolvedValue({
          name: "Test Person",
          parties: ["PSL", "Polska 2050"],
          mainParty: "PSL",
          companies: [],
          elections: [],
        });

        await handler({} as any);

        // The pinned list stays as the person left it.
        expect(written()).toMatchObject({
          parties: ["PSL", "PiS"],
          mainParty: "PSL",
        });
      });

      it("never stores one the page does not hold", async () => {
        personExists({
          name: "Test Person",
          type: "person",
          parties: ["PO", "PiS"],
          partiesSource: "manual",
        });
        mockReadBody.mockResolvedValue({
          name: "Test Person",
          parties: ["PSL"],
          mainParty: "PSL",
          companies: [],
          elections: [],
        });

        const result = await handler({} as any);

        expect(result).toMatchObject({ person: "unchanged" });
      });
    });

    it("stores a birth date it has learned, once", async () => {
      // The field identity matching turns on. rejestr.io has carried one for
      // every person it names all along - 106,020 of them, 100% coverage - and
      // exactly 1 of the 6,115 stored people had one, because the payload
      // dataclass had nowhere to put it and this schema stripped it.
      // Found by its register entry: by the name alone, a page with no date
      // could be anybody of that name, and the ingest holds the person back.
      personExists({
        name: "Test Person",
        type: "person",
        parties: [],
        rejestrIo: "https://rejestr.io/osoby/1",
      });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        rejestrIo: "https://rejestr.io/osoby/1",
        birthDate: "1967-09-20",
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.objectContaining({ uid: "test-user-id" }),
        expect.anything(),
        expect.objectContaining({ birthDate: "1967-09-20" }),
        expect.objectContaining({ automatic: true }),
      );
    });

    it.each([
      ["a person set", "https://pl.wikipedia.org/wiki/Test_(polityk)"],
      ["a person took off", ""],
    ])("leaves a Wikipedia link %s alone", async (_, stored) => {
      personExists({
        name: "Test Person",
        type: "person",
        parties: ["PO"],
        wikipedia: stored,
        wikipediaSource: "manual",
      });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["PO"],
        wikipedia: "https://pl.wikipedia.org/wiki/Test",
        companies: [],
        elections: [],
      });

      const result = await handler({} as any);

      expect(createRevisionTransaction).not.toHaveBeenCalled();
      expect(result).toMatchObject({ person: "unchanged" });
    });

    it("keeps the mark and the link when it writes another field", async () => {
      personExists({
        name: "Test Person",
        type: "person",
        parties: ["PO"],
        wikipedia: "https://pl.wikipedia.org/wiki/Test_(polityk)",
        wikipediaSource: "manual",
      });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        parties: ["SLD"],
        wikipedia: "https://pl.wikipedia.org/wiki/Test",
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.objectContaining({ uid: "test-user-id" }),
        expect.anything(),
        expect.objectContaining({
          parties: ["PO", "SLD"],
          wikipedia: "https://pl.wikipedia.org/wiki/Test_(polityk)",
          wikipediaSource: "manual",
        }),
        expect.objectContaining({ automatic: true }),
      );
    });

    it("writes in the middle name the register knows and the page left out", async () => {
      // The pipeline used to name a page with the shortest spelling the
      // register had, and nothing wrote the rest in afterwards: 492 pages were
      // "Antoni Atrapoń" for Antoni Ignacy Atrapoń on 2026-10-09.
      personExists({ name: "Antoni Atrapoń", type: "person", parties: [] });
      mockReadBody.mockResolvedValue({
        name: "Antoni Ignacy Atrapoń",
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.objectContaining({ uid: "test-user-id" }),
        expect.anything(),
        expect.objectContaining({ name: "Antoni Ignacy Atrapoń" }),
        expect.objectContaining({ automatic: true }),
      );
    });

    it.each([
      // The register writes a double surname with a space and PKW and
      // Wikipedia with the hyphen, which the pipeline takes from them.
      ["Władysław Kosiniak Kamysz", "Władysław Kosiniak-Kamysz"],
      // And a middle name with it, which the page would have taken alone.
      ["Anna Nowak Rudnik", "Anna Maria Nowak-Rudnik"],
    ])("writes the hyphen into %s: %s", async (stored, sent) => {
      personExists({ name: stored, type: "person", parties: [] }, true);
      mockReadBody.mockResolvedValue({
        name: sent,
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.objectContaining({ uid: "test-user-id" }),
        expect.anything(),
        expect.objectContaining({ name: sent }),
        // Approved with the page, as any update to a live one is.
        expect.objectContaining({ automatic: true, approve: true }),
      );
    });

    it.each([
      // An upload before 2026-09-12 titled pages as the register shouts, and
      // a reader may type a name flat.
      ["ANNA NOWAK", "Anna Nowak"],
      ["anna nowak-rudnik", "Anna Maria Nowak-Rudnik"],
    ])("puts %s into the case of %s", async (stored, sent) => {
      personExists({ name: stored, type: "person", parties: [] }, true);
      mockReadBody.mockResolvedValue({
        name: sent,
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.objectContaining({ uid: "test-user-id" }),
        expect.anything(),
        expect.objectContaining({ name: sent }),
        expect.objectContaining({ automatic: true, approve: true }),
      );
    });

    it.each([
      // The page has more than the payload: a name is never shortened.
      ["Antoni Ignacy Atrapoń", "Antoni Atrapoń"],
      // Another spelling, which may be a reviewer's.
      ["Anna Kowalska", "Anna Maria Nowak"],
      ["Kamil Barczyk", "KAMIL SEBASTIAN BARCZYK"],
      // A hyphen the page has is never spaced again, and a hyphen is not
      // cover for another word.
      ["Anna Nowak-Rudnik", "Anna Nowak Rudnik"],
      ["Anna Nowak Rudnik", "Anna Nowak-Rudnicka"],
    ])("leaves %s alone when the payload says %s", async (stored, sent) => {
      personExists({ name: stored, type: "person", parties: [] });
      mockReadBody.mockResolvedValue({
        name: sent,
        companies: [],
        elections: [],
      });

      await handler({} as any);

      expect(createRevisionTransaction).not.toHaveBeenCalled();
    });

    it("does not rewrite a birth date the node already carries", async () => {
      // A date of birth does not change, so a stored one is either right or is
      // somebody's correction of the register - and unlike `wikipedia` there is
      // no version of it that gets better on the next run.
      // Found by its register entry. By the name, another birth date is
      // another person.
      personExists({
        name: "Test Person",
        type: "person",
        parties: [],
        birthDate: "1967-09-21",
        rejestrIo: "https://rejestr.io/osoby/1",
      });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        rejestrIo: "https://rejestr.io/osoby/1",
        birthDate: "1967-09-20",
        companies: [],
        elections: [],
      });

      await handler({} as any);

      // Nothing else to say either, so the run leaves no revision at all.
      expect(createRevisionTransaction).not.toHaveBeenCalled();
    });

    it("refuses a mangled birth date rather than storing it", async () => {
      // It would be written a few thousand times before anybody noticed, and
      // would match nothing.
      personExists({ name: "Test Person", type: "person", parties: [] });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        birthDate: "1967",
        companies: [],
        elections: [],
      });

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 400,
      });
    });

    it("refuses a birth date a format check alone would let through", async () => {
      // "0202-05-27" is a well-formed ISO date and is a mangled 2002.
      personExists({ name: "Test Person", type: "person", parties: [] });
      mockReadBody.mockResolvedValue({
        name: "Test Person",
        birthDate: "0202-05-27",
        companies: [],
        elections: [],
      });

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 400,
      });
    });
  });
});

describe("api/ingest/person, a candidacy the site cannot place", () => {
  /** A new person with `elections` and nothing else. The person lookup misses,
   * so the node is created; every `mockGet` after the first belongs to the
   * candidacies. */
  function newPersonWith(elections: unknown[], ...regionLookups: unknown[]) {
    mockReadBody.mockResolvedValue({
      name: "Test Person",
      parties: [],
      companies: [],
      elections,
    });
    mockGet.mockReset();
    mockDoc.mockReset();
    mockDoc.mockReturnValue({
      id: "new-doc-id",
      parent: nodesParent,
      ref: mockRef,
      ...absent,
    });
    mockGet.mockResolvedValueOnce({ empty: true, docs: [] });
    mockDoc.mockReturnValueOnce({
      id: "person-id",
      parent: nodesParent,
      ref: mockRef,
    });
    for (const lookup of regionLookups) {
      mockGet.mockResolvedValueOnce(lookup);
    }
  }

  const found = (id: string) => ({
    empty: false,
    docs: [{ ref: { id }, id, data: () => ({}) }],
  });
  const missing = { empty: true, docs: [] };

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ uid: "test-user-id", datascience: true });
    mockWhere.mockReturnValue(queryMock);
    queryMock.where.mockReturnValue(queryMock);
    queryMock.limit.mockReturnValue(queryMock);
  });

  it("keeps the person when a candidacy names no region", async () => {
    // This used to throw out of the handler. A run gathering hospital board
    // members was losing whole people to candidacies it had not asked for.
    newPersonWith([{ election_type: "Samorząd", election_year: "2010" }]);

    const result = await handler({} as any);

    expect(result.status).toBe("ok");
    // The person node was still written.
    expect(createRevisionTransaction).toHaveBeenCalledTimes(1);
    expect(result.elections).toEqual([]);
    expect(result.unplacedElections).toEqual([
      {
        election_type: "Samorząd",
        election_year: "2010",
        reason: "no-teryt",
        expected: false,
      },
    ]);
  });

  it("marks the elections nobody published a constituency for as expected", async () => {
    // PKW published no mapping `candidacy_teryt` can resolve for these, so
    // they arrive without a code every time and are not worth looking into.
    newPersonWith([{ election_type: "Sejm", election_year: "1993" }]);

    const result = await handler({} as any);

    expect(result.unplacedElections).toEqual([
      {
        election_type: "Sejm",
        election_year: "1993",
        reason: "no-teryt",
        expected: true,
      },
    ]);
  });

  it("reports a European candidacy without a district as unexpected", async () => {
    // The scrapers name every European district since 2026-10. Before, the
    // 2009, 2014 and 2024 runs all arrived without one and were dropped as
    // expected, so nobody noticed none of them reached the site.
    newPersonWith([
      { election_type: "Parlament Europejski", election_year: "2014" },
    ]);

    const result = await handler({} as any);

    expect(result.unplacedElections).toEqual([
      {
        election_type: "Parlament Europejski",
        election_year: "2014",
        reason: "no-teryt",
        expected: false,
      },
    ]);
  });

  it("keeps the person, and logs an error, when no region node has the code", async () => {
    // Every region has a node since the region upload, so this is a fault to
    // look at in the logs, not a gap to wait out.
    newPersonWith(
      [{ election_type: "Samorząd", election_year: "2024", teryt: "9999" }],
      missing,
    );

    const result = await handler({} as any);
    expect(logger.error).toHaveBeenCalledWith(
      "No region node for TERYT 9999 (Samorząd 2024)",
      { teryt: "9999", election_type: "Samorząd", election_year: "2024" },
    );

    expect(result.status).toBe("ok");
    expect(result.unplacedElections).toEqual([
      {
        election_type: "Samorząd",
        election_year: "2024",
        teryt: "9999",
        reason: "no-region",
        expected: false,
      },
    ]);
  });

  it("writes the candidacies it can place beside the ones it cannot", async () => {
    // The old behaviour lost every candidacy after the failing one, whichever
    // order the payload happened to list them in.
    newPersonWith(
      [
        { election_type: "Samorząd", election_year: "2010" },
        { election_type: "Samorząd", election_year: "2024", teryt: "1465" },
      ],
      found("teryt1465"),
      missing, // the edge lookup: no such candidacy stored
    );

    const result = await handler({} as any);

    expect(result.elections).toHaveLength(1);
    expect(result.elections[0]).toMatchObject({ nodeId: "teryt1465" });
    expect(result.unplacedElections).toHaveLength(1);
  });

  it("says nothing about candidacies when every one was placed", async () => {
    // The field is omitted rather than empty, so the ordinary response - which
    // is most of them - is unchanged.
    newPersonWith(
      [{ election_type: "Samorząd", election_year: "2024", teryt: "1465" }],
      found("teryt1465"),
      missing,
    );

    const result = await handler({} as any);

    expect(result).not.toHaveProperty("unplacedElections");
  });
});

type Constraint = [field: string, op: string, value: unknown];

/** A query on a fake `nodes` collection, answered by filtering what is
 * stored rather than by returning whatever was queued next: equality, and
 * `array-contains-any` on the name index, computed on the spot as
 * `generateChunksLower` writes it. `limit` as Firestore applies it. */
function filteringQuery(
  nodes: () => Record<string, Record<string, unknown>>,
  constraints: Constraint[],
  limit?: number,
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
): any {
  const passes = (
    data: Record<string, unknown>,
    [field, op, value]: Constraint,
  ) => {
    if (op !== "array-contains-any") return data[field] === value;
    const chunks =
      field === "nameChunksLower" && typeof data.name === "string"
        ? generateChunksLower(data.name)
        : [];
    return (value as string[]).some((one) => chunks.includes(one));
  };
  return {
    where: (field: string, op: string, value: unknown) =>
      filteringQuery(nodes, [...constraints, [field, op, value]], limit),
    limit: (n: number) => filteringQuery(nodes, constraints, n),
    get: async () => {
      const docs = Object.entries(nodes())
        .filter(([, data]) => constraints.every((one) => passes(data, one)))
        .map(([id, data]) => ({
          id,
          ref: { id, parent: nodesParent },
          data: () => data,
        }));
      const kept = limit === undefined ? docs : docs.slice(0, limit);
      return { empty: kept.length === 0, docs: kept };
    },
  };
}

describe("api/ingest/person, one register entry is one human", () => {
  /** The `nodes` collection, keyed by id. The lookups this suite is about are
   * equality queries with a `type` filter, so the fake answers them by
   * filtering rather than by returning whatever was queued next - which is the
   * only way to tell a match on `rejestrIo` from a match on `name`. */
  let nodes: Record<string, Record<string, unknown>> = {};

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function fakeQuery(constraints: Constraint[]): any {
    return filteringQuery(() => nodes, constraints);
  }

  function payload(body: Record<string, unknown>) {
    mockReadBody.mockResolvedValue({
      parties: [],
      companies: [],
      elections: [],
      ...body,
    });
  }

  /** The node a revision was written to, by the id of the ref it was given. */
  function revisionTargetId() {
    const call = vi.mocked(createRevisionTransaction).mock.calls[0];
    return (call?.[3] as unknown as { id: string } | undefined)?.id;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ uid: "test-user-id", datascience: true });
    nodes = {};
    mockDoc.mockReset();
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "new-doc-id",
      parent: nodesParent,
      ref: mockRef,
      // `lookupPersonDoc` reads a `korytaId` straight off the document rather
      // than querying for it, and follows `merged_into` from there.
      get: async () => ({
        id: id ?? "new-doc-id",
        exists: id !== undefined && nodes[id] !== undefined,
        data: () => (id === undefined ? undefined : nodes[id]),
      }),
    }));
    mockWhere.mockImplementation((field: string, op: string, value: unknown) =>
      fakeQuery([[field, op, value]]),
    );
  });

  it("matches a stored person whose name the pipeline spelled differently this run", async () => {
    // The bug, in one payload. `list_distinct` orders by a hash, so the same
    // human is "Andrzej Golimont" one run and "Andrzej Marcin Golimont" the
    // next; matching on the name exactly filed 170 people under two pages
    // each. The register entry is the same both times.
    nodes.golimont = {
      type: "person",
      name: "Andrzej Marcin Golimont",
      rejestrIo: "383093",
      parties: [],
    };
    payload({ name: "Andrzej Golimont", rejestrIo: "383093" });

    const result = await handler({} as any);

    expect(result.personId).toBe("golimont");
    expect(result.person).toBe("unchanged");
    // No second page for the same human.
    expect(createRevisionTransaction).not.toHaveBeenCalled();
  });

  it("gives a second register entry its own page instead of overwriting the first", async () => {
    // The collapse, the other way round: two strangers who share a name are
    // two people, and the old lookup put them on one page and let the second
    // of them overwrite the first's `rejestrIo` on the way in. 36 nodes are
    // still in that state.
    nodes.nowak1961 = {
      type: "person",
      name: "Michał Nowak",
      rejestrIo: "111111",
      parties: [],
    };
    payload({ name: "Michał Nowak", rejestrIo: "222222" });

    const result = await handler({} as any);

    expect(result.person).toBe("created");
    expect(result.personId).toBe("new-doc-id");
    expect(revisionTargetId()).toBe("new-doc-id");
    expect(createRevisionTransaction).toHaveBeenCalledWith(
      mockDb,
      expect.anything(),
      expect.objectContaining({ uid: "test-user-id" }),
      expect.anything(),
      expect.objectContaining({
        name: "Michał Nowak",
        type: "person",
        rejestrIo: "222222",
      }),
      expect.anything(),
    );
    // And the stranger's page is left alone.
    expect(revisionTargetId()).not.toBe("nowak1961");
  });

  it("takes the page of its name that links its entry the way a browser writes it", async () => {
    // The register lookup asks for the bare link and misses a page storing the
    // number with the person's name after it, so the name finds the page. It
    // is the same entry: compared as written, it got a second page.
    nodes.stary = {
      type: "person",
      name: "Jan Kowalski",
      rejestrIo: "https://rejestr.io/osoby/999999/jan-kowalski",
      parties: [],
    };
    payload({
      name: "Jan Kowalski",
      rejestrIo: "https://rejestr.io/osoby/999999",
    });

    const result = await handler({} as any);

    expect(result.personId).toBe("stary");
    // The page learns the bare link, which the register lookup finds next time.
    expect(revisionTargetId()).toBe("stary");
    expect(createRevisionTransaction).toHaveBeenCalledWith(
      mockDb,
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ rejestrIo: "https://rejestr.io/osoby/999999" }),
      expect.anything(),
    );
  });

  it("gives another entry its own page however the stored link is written", async () => {
    nodes.nowak1961 = {
      type: "person",
      name: "Michał Nowak",
      rejestrIo: "https://rejestr.io/osoby/111111/michal-nowak",
      parties: [],
    };
    payload({
      name: "Michał Nowak",
      rejestrIo: "https://rejestr.io/osoby/222222",
    });

    const result = await handler({} as any);

    expect(result.person).toBe("created");
    expect(result.personId).toBe("new-doc-id");
    expect(revisionTargetId()).toBe("new-doc-id");
  });

  it("adopts the register entry onto a person stored without one", async () => {
    // 880 people predate the pipeline sending a `rejestrIo`. Refusing to match
    // them on the name would give every one of them a second page on the next
    // run; the match writes the entry, so it happens once per person.
    nodes.stary = { type: "person", name: "Jan Kowalski", parties: [] };
    payload({ name: "Jan Kowalski", rejestrIo: "999999" });

    const result = await handler({} as any);

    expect(result.personId).toBe("stary");
    expect(result.person).toBe("updated");
    expect(createRevisionTransaction).toHaveBeenCalledWith(
      mockDb,
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ rejestrIo: "999999" }),
      expect.anything(),
    );
  });

  it("adopts the entry onto a page writing its double surname with a space", async () => {
    // The pipeline hyphenates a double surname where PKW or Wikipedia does,
    // and the page an earlier night made has the register's space. By the
    // exact name alone it would get a second page.
    nodes.stary = { type: "person", name: "Anna Nowak Rudnik", parties: [] };
    payload({ name: "Anna Nowak-Rudnik", rejestrIo: "999999" });

    const result = await handler({} as any);

    expect(result.personId).toBe("stary");
    expect(revisionTargetId()).toBe("stary");
  });

  it("takes the page of the exact hyphenated name first", async () => {
    nodes.spaced = { type: "person", name: "Anna Nowak Rudnik", parties: [] };
    nodes.hyphenated = {
      type: "person",
      name: "Anna Nowak-Rudnik",
      parties: [],
    };
    payload({ name: "Anna Nowak-Rudnik" });

    const result = await handler({} as any);

    expect(result.personId).toBe("hyphenated");
  });

  it("still matches by name when the payload names no register entry", async () => {
    // Nothing else identifies such a payload, and the pipelines that send a
    // `rejestrIo` are not the only callers.
    nodes.stary = {
      type: "person",
      name: "Jan Kowalski",
      rejestrIo: "999999",
      parties: [],
    };
    payload({ name: "Jan Kowalski" });

    const result = await handler({} as any);

    expect(result.personId).toBe("stary");
    expect(createRevisionTransaction).not.toHaveBeenCalled();
  });

  it("never matches an article that happens to carry the person's name", async () => {
    // An article titled "Paweł Obermeyer" - his facebook page - is stored
    // beside the person of that name, and four such pairs were live when the
    // `type` filter was added. Matching one of them would write a person's
    // parties onto an article.
    nodes.artykul = { type: "article", name: "Paweł Obermeyer" };
    payload({ name: "Paweł Obermeyer", parties: ["PiS"] });

    const result = await handler({} as any);

    expect(result.person).toBe("created");
    expect(revisionTargetId()).toBe("new-doc-id");
    expect(revisionTargetId()).not.toBe("artykul");
  });

  it("matches the page the pipeline named, whatever it is called there", async () => {
    // 868 people have no register entry, so the node id is the only identifier
    // that reaches all of them. The pipeline sends it only where it matched a
    // page without having to choose between two.
    nodes.halina = {
      type: "person",
      name: "HALINA CZAPLA",
      parties: [],
    };
    payload({ name: "Halina Nowak", korytaId: "halina" });

    const result = await handler({} as any);

    expect(result.personId).toBe("halina");
    expect(createRevisionTransaction).not.toHaveBeenCalled();
  });

  it("follows a page merged away since the export the pipeline read", async () => {
    // The pipeline reads a nightly dump, so it can name a page an admin merged
    // this morning. Writing to the tombstone would put the payload somewhere
    // nobody can reach.
    nodes.duplicate = {
      type: "person",
      name: "Andrzej Marcin Golimont",
      deleted: true,
      merged_into: "survivor",
    };
    nodes.survivor = {
      type: "person",
      name: "Andrzej Golimont",
      rejestrIo: "383093",
      parties: [],
    };
    payload({ name: "Andrzej Golimont", korytaId: "duplicate" });

    const result = await handler({} as any);

    expect(result.personId).toBe("survivor");
  });

  it("follows a merge reached through the register entry", async () => {
    // The tombstone keeps the register entry it was matched on, and the
    // equality query does not choose between the two pages that carry it. The
    // survivor is the one to write to whichever comes back first.
    nodes.duplicate = {
      type: "person",
      name: "TAMARA NIBYLA PRZYKŁADECKA",
      rejestrIo: "9000601",
      deleted: true,
      merged_into: "survivor",
    };
    nodes.survivor = {
      type: "person",
      name: "Tamara Nibyla Przykładecka",
      rejestrIo: "9000601",
      parties: [],
    };
    payload({ name: "Tamara Nibyla Przykładecka", rejestrIo: "9000601" });

    const result = await handler({} as any);

    expect(result.personId).toBe("survivor");
  });

  it("follows a merge reached through the name", async () => {
    // The name the merge left on the tombstone is a spelling the pipeline still
    // emits - `carriedFields` deliberately does not move it onto the survivor.
    nodes.duplicate = {
      type: "person",
      name: "Andrzej Marcin Golimont",
      deleted: true,
      merged_into: "survivor",
    };
    nodes.survivor = {
      type: "person",
      name: "Andrzej Golimont",
      parties: [],
    };
    payload({ name: "Andrzej Marcin Golimont" });

    const result = await handler({} as any);

    expect(result.personId).toBe("survivor");
  });

  it("ignores a korytaId that has come to name something other than a person", async () => {
    nodes.article = { type: "article", name: "Paweł Obermeyer" };
    nodes.pawel = {
      type: "person",
      name: "Paweł Obermeyer",
      rejestrIo: "1956879",
      parties: [],
    };
    payload({
      name: "Paweł Obermeyer",
      korytaId: "article",
      rejestrIo: "1956879",
    });

    const result = await handler({} as any);

    expect(result.personId).toBe("pawel");
  });

  describe("a page the korytaId names that stores another birth date", () => {
    // Krzysztof Latawiecki's page, as the 2026-10-10 export has it: an MEP, live,
    // no register link. The night's payload tied it by name to a namesake.
    beforeEach(() => {
      nodes.latawiecki = {
        type: "person",
        name: "Krzysztof Latawiecki",
        birthDate: "1974-09-05",
        rejestrIo: "",
        wikipedia: "https://pl.wikipedia.org/wiki/Krzysztof_Latawiecki",
        parties: ["PSL"],
        published: true,
      };
      nodes.company = {
        type: "place",
        name: "Spółka",
        krsNumber: "0000012346",
        published: true,
      };
    });

    function namesake(body: Record<string, unknown> = {}) {
      payload({
        name: "Krzysztof Latawiecki",
        korytaId: "latawiecki",
        rejestrIo: "https://rejestr.io/osoby/9000501",
        birthDate: "1963-04-22",
        companies: [
          {
            krs: "0000012346",
            role: "Zarząd",
            start: "2007-02-01",
            end: "2020-09-30",
          },
        ],
        ...body,
      });
    }

    it("holds the payload back, nothing written", async () => {
      namesake();

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 409,
        message: expect.stringContaining("(latawiecki) stores 1974-09-05"),
      });
      // Neither the link nor the date nor the namesake's board seat.
      expect(createRevisionTransaction).not.toHaveBeenCalled();
      expect(proposeRevisionTransaction).not.toHaveBeenCalled();
    });

    it("does not look for another page instead", async () => {
      // The payload was planned onto this page, so which other one it belongs
      // on is a reviewer's question - and a page made for it would stop the
      // night.
      nodes.other = {
        type: "person",
        name: "Krzysztof Latawiecki",
        birthDate: "1963-04-22",
        parties: [],
      };
      namesake();

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(createRevisionTransaction).not.toHaveBeenCalled();
    });

    it("holds it back where the page stores only a year, and another", async () => {
      nodes.latawiecki = { ...nodes.latawiecki, birthDate: "1974" };
      namesake();

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 409,
      });
    });

    it("takes a payload born in the year the page stores alone", async () => {
      nodes.latawiecki = { ...nodes.latawiecki, birthDate: "1963" };
      namesake();

      const result = await handler({} as any);

      expect(result.personId).toBe("latawiecki");
    });

    it("takes the payload where the page stores no birth date", async () => {
      // 106 pages of the 10-10 export store "" - no date is no contradiction.
      nodes.latawiecki = { ...nodes.latawiecki, birthDate: "" };
      namesake();

      const result = await handler({} as any);

      expect(result.personId).toBe("latawiecki");
    });

    it("takes the payload born on the day the page stores", async () => {
      namesake({ birthDate: "1974-09-05" });

      const result = await handler({} as any);

      expect(result.personId).toBe("latawiecki");
    });

    it("takes a payload with no birth date, as before", async () => {
      namesake({ birthDate: undefined });

      const result = await handler({} as any);

      expect(result.personId).toBe("latawiecki");
    });

    it("takes the payload of the register entry the page links, keeping its date", async () => {
      // One entry is one human: one page links its entry and stores
      // 1967-11-21, the register 1967-01-21. The date stays the page's, as a
      // stored one always does.
      nodes.latawiecki = {
        ...nodes.latawiecki,
        rejestrIo: "https://rejestr.io/osoby/9000501/krzysztof-latawiecki",
      };
      namesake();

      const result = await handler({} as any);

      expect(result.personId).toBe("latawiecki");
      expect(createRevisionTransaction).not.toHaveBeenCalledWith(
        mockDb,
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.objectContaining({ birthDate: "1963-04-22" }),
        expect.anything(),
      );
    });
  });

  it("falls back to the register entry when the korytaId names nothing", async () => {
    // A page deleted since the export, or an id from a stale run.
    nodes.pawel = {
      type: "person",
      name: "Paweł Obermeyer",
      rejestrIo: "1956879",
      parties: [],
    };
    payload({
      name: "Paweł Obermeyer",
      korytaId: "gone",
      rejestrIo: "1956879",
    });

    const result = await handler({} as any);

    expect(result.personId).toBe("pawel");
  });

  describe("a page reached by its id under another entry's link", () => {
    // Tadeusz Bajkora's, as the 10-06 plan had it: `people_merged` grouped him
    // with a namesake born a year earlier, and the payload for his page went
    // out under the namesake's entry.
    const OWN = "https://rejestr.io/osoby/9000511";
    const NAMESAKE = "https://rejestr.io/osoby/9000512";

    beforeEach(() => {
      nodes.bajkora = {
        type: "person",
        name: "Tadeusz Bajkora",
        rejestrIo: OWN,
        parties: ["SLD"],
        published: true,
      };
      nodes.company = {
        type: "place",
        name: "Spółka",
        krsNumber: "0000012345",
        published: true,
      };
    });

    /** The data of the revision written to the person, if one was. */
    function writtenPerson() {
      const call = vi.mocked(createRevisionTransaction).mock.calls[0];
      return call?.[4] as Record<string, unknown> | undefined;
    }

    function namesake(body: Record<string, unknown> = {}) {
      payload({
        name: "Tadeusz Bajkora",
        korytaId: "bajkora",
        rejestrIo: NAMESAKE,
        birthDate: "1953-06-14",
        companies: [{ krs: "0000012345", role: "Zarząd", start: "2010-01-01" }],
        ...body,
      });
    }

    it("holds the payload back, nothing written", async () => {
      namesake();

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 409,
        message:
          "Tadeusz Bajkora, rejestr.io entry 9000512: the page the payload " +
          "names (bajkora) links entry 9000511; held",
      });
      // Neither the link nor the birth date nor the namesake's seat.
      expect(createRevisionTransaction).not.toHaveBeenCalled();
      expect(proposeRevisionTransaction).not.toHaveBeenCalled();
    });

    it("holds a draft's payload back as well", async () => {
      // The revision would wait for a reviewer, but the node is rewritten with
      // it, and the link is what the page's own entry finds it by next run.
      nodes.bajkora!.published = false;
      namesake();

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(createRevisionTransaction).not.toHaveBeenCalled();
    });

    it("does not look for another page instead", async () => {
      // The namesake's own page, which the register lookup would find: the
      // payload was planned onto Bajkora's, so where it belongs is a
      // reviewer's question.
      nodes.namesake = {
        type: "person",
        name: "Tadeusz Bajkora",
        rejestrIo: NAMESAKE,
        parties: [],
      };
      namesake();

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 409,
      });
      expect(createRevisionTransaction).not.toHaveBeenCalled();
    });

    it("says the page stores another birth date first, where it does", async () => {
      // The two guards together: the date is asked about first.
      nodes.bajkora!.birthDate = "1953-06-14";
      namesake({ birthDate: "1952-09-07" });

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 409,
        message: expect.stringContaining("(bajkora) stores 1953-06-14; held"),
      });
    });

    it("holds back a payload whose entry was merged into a page linking another", async () => {
      // The register lookup follows the merge, and the survivor is somebody
      // else's page; none of the 173 merged people of the 10-10 export is.
      nodes.tombstone = {
        type: "person",
        name: "Tadeusz Bajkora",
        rejestrIo: NAMESAKE,
        deleted: true,
        merged_into: "bajkora",
      };
      namesake({ korytaId: undefined });

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 409,
        message: expect.stringContaining(
          "the page its entry was merged into (bajkora) links entry 9000511",
        ),
      });
      expect(createRevisionTransaction).not.toHaveBeenCalled();
    });

    it.each([
      ["the person's name after the number", `${OWN}/tadeusz-bajkora`],
      ["a trailing slash", `${OWN}/`],
    ])(
      "writes the bare link over the same entry spelled with %s",
      async (_, spelled) => {
        // Eight published pages in the 10-06 plan: the same entry, and the
        // write only normalises it.
        nodes.bajkora!.rejestrIo = spelled;
        payload({
          name: "Tadeusz Bajkora",
          korytaId: "bajkora",
          rejestrIo: OWN,
        });

        const result = await handler({} as any);

        expect(result.personId).toBe("bajkora");
        expect(writtenPerson()).toMatchObject({ rejestrIo: OWN });
      },
    );

    it("still adopts a link onto a page that has none", async () => {
      delete nodes.bajkora!.rejestrIo;
      payload({ name: "Tadeusz Bajkora", korytaId: "bajkora", rejestrIo: OWN });

      const result = await handler({} as any);

      expect(result.personId).toBe("bajkora");
      expect(writtenPerson()).toMatchObject({ rejestrIo: OWN });
    });
  });
});

describe("api/ingest/person, somebody only an odpis names: the name and the birth date", () => {
  /** As in the suite above: a fake `nodes` collection answering by filter. */
  let nodes: Record<string, Record<string, unknown>> = {};

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function fakeQuery(constraints: Constraint[]): any {
    return filteringQuery(() => nodes, constraints);
  }

  /** A payload as the pipeline sends one for somebody with no rejestr.io
   * entry: a name and the birth date their PESEL gives, nothing else. */
  function payload(body: Record<string, unknown> = {}) {
    mockReadBody.mockResolvedValue({
      name: "Anna Maria Nowak",
      birthDate: "1971-03-14",
      parties: [],
      companies: [],
      elections: [],
      ...body,
    });
  }

  function person(fields: Record<string, unknown>) {
    return { type: "person", parties: [], ...fields };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({ uid: "test-user-id", datascience: true });
    nodes = {};
    mockDoc.mockReset();
    mockDoc.mockImplementation((id?: string) => ({
      id: id ?? "new-doc-id",
      parent: nodesParent,
      ref: mockRef,
      get: async () => ({
        id: id ?? "new-doc-id",
        exists: id !== undefined && nodes[id] !== undefined,
        data: () => (id === undefined ? undefined : nodes[id]),
      }),
    }));
    mockWhere.mockImplementation((field: string, op: string, value: unknown) =>
      fakeQuery([[field, op, value]]),
    );
  });

  it("lands on the page of that name and birth date", async () => {
    // The page an earlier night made for them, which has no link either.
    nodes.anna = person({ name: "Anna Maria Nowak", birthDate: "1971-03-14" });
    payload();

    const result = await handler({} as any);

    expect(result).toMatchObject({ personId: "anna", person: "unchanged" });
    expect(createRevisionTransaction).not.toHaveBeenCalled();
  });

  it("finds the page past its Polish letters and a middle name it lacks", async () => {
    nodes.anna = person({ name: "Anna Nowak", birthDate: "1971-03-14" });
    nodes.ania = person({ name: "Ánna Nówak", birthDate: "1971-03-15" });
    payload({ name: "Anna Maria Nowák" });

    const result = await handler({} as any);

    expect(result.personId).toBe("anna");
  });

  it("finds the page of a surname the index cuts at an apostrophe", async () => {
    // Indexed as „d” and „atraly”, so the surname as written is no chunk of it.
    nodes.kajetan = person({
      name: "Kajetan Ludwik D'atraly",
      birthDate: "1971-03-14",
    });
    payload({ name: "Kajetan Ludwik D'atraly" });

    const result = await handler({} as any);

    expect(result.personId).toBe("kajetan");
  });

  it("lands on a linked page of that name and birth date", async () => {
    // 12 people only an odpis named on 2026-10-09 shared name and date with a
    // linked page. The pipeline holds back the ones the page's entry has
    // another PESEL for, so what reaches here is that entry's person.
    nodes.linked = person({
      name: "Anna Maria Nowak",
      birthDate: "1971-03-14",
      rejestrIo: "https://rejestr.io/osoby/5",
    });
    payload();

    const result = await handler({} as any);

    expect(result.personId).toBe("linked");
  });

  it("opens a page of its own beside a namesake born on another day", async () => {
    // 147 people only an odpis named on 2026-10-09, sharing a name only with
    // pages born on another day.
    nodes.other = person({ name: "Anna Maria Nowak", birthDate: "1980-01-01" });
    payload();

    const result = await handler({} as any);

    expect(result).toMatchObject({ personId: "new-doc-id", person: "created" });
    expect(createRevisionTransaction).toHaveBeenCalledWith(
      mockDb,
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining({
        name: "Anna Maria Nowak",
        birthDate: "1971-03-14",
      }),
      expect.anything(),
    );
    expect(
      (createRevisionTransaction as any).mock.calls[0][4],
    ).not.toHaveProperty("rejestrIo");
  });

  it("does not take a namesake with another middle name for them", async () => {
    nodes.other = person({ name: "Anna Ewa Nowak", birthDate: "1971-03-14" });
    payload();

    const result = await handler({} as any);

    expect(result.person).toBe("created");
  });

  it("holds the person back where a page of the name stores no birth date", async () => {
    // It could be them or a namesake, and a wrong guess hangs a stranger's
    // posts on a real page. Nothing is written.
    nodes.undated = person({ name: "Anna Nowak" });
    payload();

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("no birth date"),
    });
    expect(createRevisionTransaction).not.toHaveBeenCalled();
  });

  it("holds them back for an undated page writing their hyphen with a space", async () => {
    // This page carries "rudnik" and not "nowak-rudnik", and by the
    // hyphenated word alone the payload would have opened a page beside it.
    nodes.undated = person({ name: "Anna Nowak Rudnik" });
    payload({ name: "Anna Nowak-Rudnik" });

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("no birth date"),
    });
    expect(createRevisionTransaction).not.toHaveBeenCalled();
  });

  it("holds them back for an undated page with the Polish letters their payload lacks", async () => {
    // The names agree (`namesAgree`), and the plain spelling the index holds
    // beside a name since 2026-11-28 is what the query reaches this page by:
    // before, the payload opened a page beside it.
    nodes.undated = person({ name: "Anna Żelazna" });
    payload({ name: "Anna Zelazna" });

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("no birth date"),
    });
    expect(createRevisionTransaction).not.toHaveBeenCalled();
  });

  it.each(["Anna Nowak Rudnik", "Anna Nowak-Rudnik"])(
    "holds back the single surname for an undated %s alike",
    async (name) => {
      // The names agree either way (`namesAgree`), and the page titled with
      // the space always held "Anna Rudnik" back. The one the ingest renames
      // to the hyphen did not: the index carried "nowak-rudnik" whole, so the
      // query by "rudnik" never reached it.
      nodes.undated = person({ name });
      payload({ name: "Anna Rudnik" });

      await expect(handler({} as any)).rejects.toMatchObject({
        statusCode: 409,
        message: expect.stringContaining("no birth date"),
      });
      expect(createRevisionTransaction).not.toHaveBeenCalled();
    },
  );

  it("holds the person back where two pages share the name and the date", async () => {
    nodes.one = person({ name: "Anna Maria Nowak", birthDate: "1971-03-14" });
    nodes.two = person({ name: "Anna Nowak", birthDate: "1971-03-14" });
    payload();

    await expect(handler({} as any)).rejects.toMatchObject({ statusCode: 409 });
    expect(createRevisionTransaction).not.toHaveBeenCalled();
  });

  it("counts a merged page and its survivor as one page", async () => {
    nodes.tombstone = person({
      name: "Anna Maria Nowak",
      birthDate: "1971-03-14",
      merged_into: "survivor",
    });
    nodes.survivor = person({ name: "Anna Nowak", birthDate: "1971-03-14" });
    payload();

    const result = await handler({} as any);

    expect(result.personId).toBe("survivor");
  });

  it("leaves a page linking another entry to that entry's person", async () => {
    // Two register entries are two people, name and date notwithstanding.
    nodes.linked = person({
      name: "Anna Maria Nowak",
      birthDate: "1971-03-14",
      rejestrIo: "https://rejestr.io/osoby/5",
    });
    nodes.undated = person({
      name: "Anna Nowak",
      rejestrIo: "https://rejestr.io/osoby/6",
    });
    payload({ rejestrIo: "https://rejestr.io/osoby/7" });

    const result = await handler({} as any);

    expect(result.person).toBe("created");
  });

  it("adopts the entry onto an unlinked page of that name and date", async () => {
    nodes.anna = person({ name: "Anna Maria Nowak", birthDate: "1971-03-14" });
    payload({ rejestrIo: "https://rejestr.io/osoby/7" });

    const result = await handler({} as any);

    expect(result).toMatchObject({ personId: "anna", person: "updated" });
    expect(createRevisionTransaction).toHaveBeenCalledWith(
      mockDb,
      expect.anything(),
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ rejestrIo: "https://rejestr.io/osoby/7" }),
      expect.anything(),
    );
  });

  it("holds the person back behind a linked page of the name with no birth date", async () => {
    // 177 of the 191 held on 2026-10-09: the page's entry is born on some day
    // the site does not store, so it could be them as much as a namesake.
    nodes.linked = person({
      name: "Anna Nowak",
      rejestrIo: "https://rejestr.io/osoby/5",
    });
    payload();

    await expect(handler({} as any)).rejects.toMatchObject({ statusCode: 409 });
  });

  it("still adopts an entry onto an unlinked page of its exact name with no date", async () => {
    // The name fallback, unchanged for a payload with a register entry: 447
    // entries reached such pages on 2026-10-09, 103 of them published.
    nodes.stary = person({ name: "Anna Maria Nowak" });
    payload({ rejestrIo: "https://rejestr.io/osoby/7" });

    const result = await handler({} as any);

    expect(result).toMatchObject({ personId: "stary", person: "updated" });
  });

  it("never puts an entry on a page of its name that stores another birth date", async () => {
    nodes.other = person({ name: "Anna Maria Nowak", birthDate: "1980-01-01" });
    payload({ rejestrIo: "https://rejestr.io/osoby/7" });

    const result = await handler({} as any);

    expect(result.person).toBe("created");
  });

  it("never matches a company carrying the name", async () => {
    nodes.place = { type: "place", name: "Anna Maria Nowak" };
    payload();

    const result = await handler({} as any);

    expect(result.person).toBe("created");
  });

  it("matches by the exact name alone with neither a date nor an entry, as before", async () => {
    // Today's rule for a caller that sends neither: the first page of that
    // exact name, whatever it links and whenever its person was born.
    nodes.linked = person({
      name: "Anna Maria Nowak",
      birthDate: "1980-01-01",
      rejestrIo: "https://rejestr.io/osoby/5",
    });
    payload({ birthDate: undefined });

    const result = await handler({} as any);

    expect(result.personId).toBe("linked");
  });
});

describe("api/ingest/person, a page with a middle name that holds one of the payload's jobs", () => {
  /** Every collection the request reads, by id, answered by filtering - the
   * name index too, as `generateChunksLower` writes it (`filteringQuery`). */
  let store: Record<string, Record<string, Record<string, unknown>>> = {};

  function fakeCollection(collection: string) {
    return {
      where: (field: string, op: string, value: unknown) =>
        filteringQuery(() => store[collection] ?? {}, [[field, op, value]]),
      doc: (id?: string) => ({
        id: id ?? `new-${collection}-id`,
        parent: { id: collection },
        get: async () => ({
          id: id ?? `new-${collection}-id`,
          exists: id !== undefined && store[collection]?.[id] !== undefined,
          data: () => (id === undefined ? undefined : store[collection]?.[id]),
        }),
      }),
    };
  }

  /** A register entry's payload with two jobs: the seat the page shows, and
   * one it does not have. */
  function payload(overrides: Record<string, unknown> = {}) {
    mockReadBody.mockResolvedValue({
      name: "Wit Żarkonicz",
      rejestrIo: "https://rejestr.io/osoby/123",
      birthDate: "1950-02-03",
      parties: ["PO"],
      elections: [],
      reportUnplacedEmployments: true,
      companies: [
        {
          krs: "0000011111",
          role: "Rada Nadzorcza",
          start: "2010-03-03",
          end: "2012-06-25",
        },
        {
          krs: "0000022222",
          role: "Rada Nadzorcza",
          start: "2001-03-26",
          end: "2002-06-14",
        },
      ],
      ...overrides,
    });
  }

  /** A page made before the register reached its person: published, with the
   * middle name, and no register link or birth date. */
  function page(fields: Record<string, unknown> = {}) {
    return {
      type: "person",
      name: "Wit Jan Żarkonicz",
      parties: ["PO"],
      published: true,
      ...fields,
    };
  }

  /** The seat as a page shows it. */
  function powerSeat(source: string, fields: Record<string, unknown> = {}) {
    return {
      type: "employed",
      name: "Rada Nadzorcza",
      source,
      target: "power",
      start_date: "2010-03-03",
      end_date: "2012-06-25",
      published: true,
      ...fields,
    };
  }

  /** The ids of the nodes a person revision was written to. */
  function personRevisionTargets() {
    return vi
      .mocked(createRevisionTransaction)
      .mock.calls.map(([, , , ref]) => (ref as unknown as { id: string }).id)
      .filter((id) => !id.startsWith("edge_"));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      uid: "pipeline-people-import",
      datascience: true,
    });
    store = {
      nodes: {
        wit: page(),
        power: {
          type: "place",
          name: "ENERGIA TESTOWA",
          krsNumber: "0000011111",
          published: true,
        },
        mine: {
          type: "place",
          name: "KOPALNIA TESTOWA",
          krsNumber: "0000022222",
          published: true,
        },
      },
      edges: { "wit-power": powerSeat("wit") },
      revisions: {},
    };
    mockCollection.mockImplementation((name: string) => fakeCollection(name));
    mockBatch.mockReturnValue({
      commit: mockCommit,
      set: vi.fn(),
      update: vi.fn(),
    });
  });

  afterEach(() => {
    mockCollection.mockReset();
    mockCollection.mockReturnValue({ where: mockWhere, doc: mockDoc });
    mockBatch.mockReturnValue({ commit: mockCommit, set: vi.fn() });
  });

  it("lands on the published page that already shows one of its jobs", async () => {
    // No page has the entry, the date or the exact name, so the night made a
    // draft beside this one.
    payload();

    const result = await handler({} as any);

    expect(result).toMatchObject({ personId: "wit", person: "updated" });
    expect(personRevisionTargets()).toEqual(["wit"]);
    // The page takes the entry and the date, and keeps its fuller name.
    expect(createRevisionTransaction).toHaveBeenCalledWith(
      mockDb,
      expect.anything(),
      expect.anything(),
      expect.objectContaining({ id: "wit" }),
      expect.objectContaining({
        name: "Wit Jan Żarkonicz",
        rejestrIo: "https://rejestr.io/osoby/123",
        birthDate: "1950-02-03",
      }),
      expect.anything(),
    );
  });

  it("lands there for a payload without a birth date too", async () => {
    payload({ birthDate: undefined });

    const result = await handler({} as any);

    expect(result.personId).toBe("wit");
  });

  it("puts the jobs it adds on the page live, as a shown job vouches for an adopted link", async () => {
    // `verifiedEmployments`, unchanged: the page is live, adopts the entry in
    // this request, and the payload restates the seat it shows.
    payload();

    await handler({} as any);

    const added = vi
      .mocked(createRevisionTransaction)
      .mock.calls.find(([, , , ref]) =>
        (ref as unknown as { id: string }).id.startsWith(
          "edge_wit_mine_employed",
        ),
      );
    expect(added?.[5]).toMatchObject({ approve: true, published: true });
  });

  describe("a party PKW has under the name", () => {
    /** SLD off a run that may be a namesake's, his newest. */
    const parties = { parties: ["PO", "SLD"], mainParty: "SLD" };

    /** What the request writes as the person's data. */
    function written() {
      return vi
        .mocked(createRevisionTransaction)
        .mock.calls.find(
          ([, , , ref]) => (ref as unknown as { id: string }).id === "wit",
        )?.[4];
    }

    it("stays off the page until a run naming it is approved", async () => {
      payload(parties);

      await handler({} as any);

      expect(written()).toMatchObject({
        rejestrIo: "https://rejestr.io/osoby/123",
        parties: ["PO"],
        partiesSource: "candidacies",
      });
      expect(written()).not.toHaveProperty("mainParty");
    });

    it("does not say which of the page's own two comes first", async () => {
      store.nodes!.wit = page({ parties: ["PO", "PSL"] });
      payload({ parties: ["PO", "PSL"], mainParty: "PSL" });

      await handler({} as any);

      expect(written()).toMatchObject({ parties: ["PO", "PSL"] });
      expect(written()).not.toHaveProperty("mainParty");
    });

    it("stays off it on the later nights, which find it by the entry", async () => {
      store.nodes!.wit = page({
        rejestrIo: "https://rejestr.io/osoby/123",
        birthDate: "1950-02-03",
        partiesSource: "candidacies",
      });
      payload(parties);

      const result = await handler({} as any);

      expect(result).toMatchObject({ personId: "wit", person: "unchanged" });
    });

    it("leaves a list a person set marked as theirs", async () => {
      store.nodes!.wit = page({ partiesSource: "manual" });
      payload(parties);

      await handler({} as any);

      expect(written()).toMatchObject({
        parties: ["PO"],
        partiesSource: "manual",
      });
    });
  });

  it("takes a page past a page of its exact name that links another entry", async () => {
    // A page of the exact name linking a namesake's entry is somebody else's,
    // and the payload goes on to the page that holds its job.
    store.nodes!.namesake = page({
      name: "Wit Żarkonicz",
      rejestrIo: "https://rejestr.io/osoby/777",
      published: false,
    });
    payload();

    const result = await handler({} as any);

    expect(result.personId).toBe("wit");
  });

  it.each([
    ["linking no entry", {}],
    ["linking another entry", { rejestrIo: "https://rejestr.io/osoby/777" }],
  ])(
    "takes a page past a page of its exact name that stores another birth date, %s",
    async (_, link) => {
      // The date is read before the link, and turns the payload away from the
      // namesake's page.
      store.nodes!.namesake = page({
        name: "Wit Żarkonicz",
        birthDate: "1965-01-01",
        published: false,
        ...link,
      });
      payload();

      const result = await handler({} as any);

      expect(result.personId).toBe("wit");
    },
  );

  it("takes the page of its exact name first, as before", async () => {
    store.nodes!.exact = page({ name: "Wit Żarkonicz", published: false });
    payload();

    const result = await handler({} as any);

    expect(result.personId).toBe("exact");
  });

  it("follows a merged page to the page it was merged into", async () => {
    // The page it was merged into goes by a name the payload's does not agree
    // with, so only the merge leads there.
    store.nodes!.wit = page({
      merged_into: "survivor",
      deleted: true,
      published: false,
    });
    store.nodes!.survivor = page({ name: "Wit Żarkonicz-Nowak" });
    store.edges = { "survivor-power": powerSeat("survivor") };
    payload();

    const result = await handler({} as any);

    expect(result.personId).toBe("survivor");
  });

  it("counts once a page reached by its own name and through a merged page", async () => {
    // Not two pages holding the job, which would be a 409.
    store.nodes!.wit = page({
      merged_into: "survivor",
      deleted: true,
      published: false,
    });
    store.nodes!.survivor = page();
    store.edges = { "survivor-power": powerSeat("survivor") };
    payload();

    const result = await handler({} as any);

    expect(result.personId).toBe("survivor");
  });

  it("finds a page written without Polish letters for a payload written with them", async () => {
    // `namesakes` asks for the surname written plain as well.
    store.nodes!.wit = page({ name: "Wit Jan Zarkonicz" });
    payload();

    const result = await handler({} as any);

    expect(result.personId).toBe("wit");
  });

  it("finds a page written with Polish letters for a payload written without them", async () => {
    // The index holds a name's plain spelling beside it, so
    // `SiteSnapshot._by_name_and_job` has to find the page too.
    payload({ name: "Wit Zarkonicz" });

    const result = await handler({} as any);

    expect(result.personId).toBe("wit");
  });

  it("holds the payload back where two such pages show its jobs", async () => {
    // Which of the two the entry is, is a reviewer's question.
    store.nodes!.other = page({ name: "Wit Józef Żarkonicz" });
    store.edges!["other-power"] = powerSeat("other");
    payload();

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 409,
      message: expect.stringContaining("wit, other"),
    });
    expect(createRevisionTransaction).not.toHaveBeenCalled();
  });

  describe("gives the payload a page of its own", () => {
    it.each([
      ["a job begun on another day", { start_date: "2010-03-04" }],
      ["another role at the company", { name: "Zarząd" }],
      ["a job a reviewer removed", { deleted: true }],
    ])("beside a page whose only match is %s", async (_, seat) => {
      store.edges = { "wit-power": powerSeat("wit", seat) };
      payload();

      const result = await handler({} as any);

      expect(result).toMatchObject({
        personId: "new-nodes-id",
        person: "created",
      });
      expect(personRevisionTargets()).toEqual(["new-nodes-id"]);
    });

    it.each([
      ["links a register entry", { rejestrIo: "https://rejestr.io/osoby/777" }],
      ["stores another birth date", { birthDate: "1960-01-01" }],
      ["stores a year of birth", { birthDate: "1950" }],
      ["was removed", { deleted: true }],
    ])("beside a page that %s", async (_, fields) => {
      store.nodes!.wit = page(fields);
      payload();

      const result = await handler({} as any);

      expect(result.person).toBe("created");
      expect(personRevisionTargets()).toEqual(["new-nodes-id"]);
    });

    it("beside a page with another middle name than the payload's", async () => {
      payload({ name: "Wit Adam Żarkonicz" });

      const result = await handler({} as any);

      expect(result.person).toBe("created");
    });

    it("for a job with no start, which names no day to share", async () => {
      store.edges = {
        "wit-power": powerSeat("wit", { start_date: undefined }),
      };
      payload({
        companies: [{ krs: "0000011111", role: "Rada Nadzorcza" }],
      });

      const result = await handler({} as any);

      expect(result.person).toBe("created");
    });
  });
});

describe("api/ingest/person, jobs from the register entry a published page links", () => {
  /** Every collection the request reads, keyed by id. Answered by filtering,
   * like the suite above, because what matters here is which stored edges and
   * revisions a query finds. */
  let store: Record<string, Record<string, Record<string, unknown>>> = {};
  const batchSet = vi.fn();
  const batchUpdate = vi.fn();

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function fakeQuery(
    collection: string,
    constraints: [string, unknown][],
  ): any {
    return {
      where: (field: string, _op: string, value: unknown) =>
        fakeQuery(collection, [...constraints, [field, value]]),
      limit: () => fakeQuery(collection, constraints),
      get: async () => {
        const docs = Object.entries(store[collection] ?? {})
          .filter(([, data]) =>
            constraints.every(([field, value]) => data[field] === value),
          )
          .map(([id, data]) => ({
            id,
            ref: { id, parent: { id: collection } },
            data: () => data,
          }));
        return { empty: docs.length === 0, docs };
      },
    };
  }

  function fakeCollection(collection: string) {
    return {
      where: (field: string, _op: string, value: unknown) =>
        fakeQuery(collection, [[field, value]]),
      doc: (id?: string) => ({
        id: id ?? `new-${collection}-id`,
        parent: { id: collection },
        get: async () => ({
          id,
          exists: id !== undefined && store[collection]?.[id] !== undefined,
          data: () => (id === undefined ? undefined : store[collection]?.[id]),
        }),
      }),
    };
  }

  /** The 10-06 payload that added his KGHM seat, cut to two of its seven
   * jobs: one his page already showed, published by hand, and the new seat. */
  function payload(overrides: Record<string, unknown> = {}) {
    mockReadBody.mockResolvedValue({
      name: "Łukasz Żelewski",
      rejestrIo: "https://rejestr.io/osoby/1398014",
      birthDate: "1962-12-08",
      parties: [],
      elections: [],
      companies: [
        {
          krs: "0000004441",
          role: "Zarząd",
          start: "2007-05-10",
          end: "2024-10-04",
        },
        { krs: "0000023302", role: "Rada Nadzorcza", start: "2026-02-09" },
      ],
      ...overrides,
    });
  }

  /** The options the KGHM seat was written with, if it was written as new. */
  function newSeat() {
    const call = vi
      .mocked(createRevisionTransaction)
      .mock.calls.find(([, , , ref]) =>
        (ref as unknown as { id: string }).id.startsWith(
          "edge_zelewski_kghm_employed",
        ),
      );
    return call?.[5];
  }

  /** A KGHM seat already stored and waiting for review, as the 10-06 run left
   * it before this rule existed. */
  function waitingSeat(
    edge: Record<string, unknown> = {},
    revision: Record<string, unknown> = {},
  ) {
    const data = {
      type: "employed",
      name: "Rada Nadzorcza",
      source: "zelewski",
      target: "kghm",
      start_date: "2026-02-09",
    };
    store.edges!.seat = { ...data, published: false, ...edge };
    store.revisions!.proposal = {
      node_id: "seat",
      collection: "edges",
      data,
      status: "pending",
      update_user: "pipeline-people-import",
      update_automatic: true,
      update_time: "2026-10-06T06:22:31.053Z",
      ...revision,
    };
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      uid: "pipeline-people-import",
      datascience: true,
    });
    store = {
      nodes: {
        zelewski: {
          type: "person",
          name: "Łukasz Żelewski",
          parties: ["PO"],
          rejestrIo: "https://rejestr.io/osoby/1398014",
          // What a link-less page is found by: the name and this date.
          birthDate: "1962-12-08",
          published: true,
        },
        arp: {
          type: "place",
          name: "AGENCJA ROZWOJU POMORZA",
          krsNumber: "0000004441",
          published: true,
        },
        kghm: {
          type: "place",
          name: "KGHM POLSKA MIEDŹ",
          krsNumber: "0000023302",
          published: true,
        },
      },
      edges: {
        "arp-board": {
          type: "employed",
          name: "Zarząd",
          source: "zelewski",
          target: "arp",
          start_date: "2007-05-10",
          end_date: "2024-10-04",
          published: true,
          revision_id: "revisions/arp-board-approved",
        },
      },
      revisions: {},
    };
    mockCollection.mockImplementation((name: string) => fakeCollection(name));
    mockBatch.mockReturnValue({
      commit: mockCommit,
      set: batchSet,
      update: batchUpdate,
    });
  });

  afterEach(() => {
    mockCollection.mockReset();
    mockCollection.mockReturnValue({ where: mockWhere, doc: mockDoc });
    mockBatch.mockReturnValue({ commit: mockCommit, set: vi.fn() });
  });

  it("publishes a new job of a published person linked to the same entry", async () => {
    // The register is the source and the link says the entry is this person,
    // so there is nothing left for a reviewer to check.
    payload();

    await handler({} as any);

    expect(newSeat()).toEqual({
      automatic: true,
      approve: true,
      published: true,
    });
  });

  it("files a job under the live company page, not a removed one the query finds first", async () => {
    store.nodes = {
      "kghm-removed": {
        type: "place",
        name: "KGHM (duplikat)",
        krsNumber: "0000023302",
        deleted: true,
        delete_reason: "duplikat",
      },
      ...store.nodes,
    };
    payload();

    await handler({} as any);

    expect(newSeat()).toMatchObject({ approve: true, published: true });
    const targets = vi
      .mocked(createRevisionTransaction)
      .mock.calls.map(([, , , ref]) => (ref as unknown as { id: string }).id);
    expect(targets.some((id) => id.includes("kghm-removed"))).toBe(false);
  });

  it("trusts a link adopted in the same request when the page already shows one of the entry's jobs", async () => {
    // Żelewski's page had no register link before the 10-06 run adopted one by
    // name. The job his page already showed is what says it is him.
    delete store.nodes!.zelewski!.rejestrIo;
    payload();

    await handler({} as any);

    expect(newSeat()).toMatchObject({ approve: true, published: true });
  });

  it("leaves the job for a reviewer when the page shows none of the entry's jobs", async () => {
    // A link adopted on a name is all a namesake needs to pass the first two
    // checks. A namesake's entry restates nothing a reviewer published.
    delete store.nodes!.zelewski!.rejestrIo;
    delete store.edges!["arp-board"];
    payload();

    await handler({} as any);

    expect(newSeat()).toMatchObject({ approve: false, published: false });
  });

  it("does not count a job the page holds but does not show", async () => {
    // Approved and kept off the site is not a reviewer saying it is this
    // person's job.
    store.edges!["arp-board"]!.published = false;
    payload();

    await handler({} as any);

    expect(newSeat()).toMatchObject({ approve: false, published: false });
  });

  it("does not count a job at the same company that began on another day", async () => {
    // A different spell is a different fact, and agreeing on the company alone
    // is weaker evidence than the rule asks for.
    store.edges!["arp-board"]!.start_date = "2008-01-01";
    payload();

    await handler({} as any);

    expect(newSeat()).toMatchObject({ approve: false, published: false });
  });

  it("never takes a payload from a register entry the page does not link", async () => {
    // `korytaId` reaches the page whatever entry it links, and the payload's is
    // somebody else's: held back whole (`refuseAnotherEntry`), the seat with it.
    store.nodes!.zelewski!.rejestrIo = "https://rejestr.io/osoby/1";
    payload({ korytaId: "zelewski" });

    await expect(handler({} as any)).rejects.toMatchObject({
      statusCode: 409,
    });
    expect(newSeat()).toBeUndefined();
  });

  it("reads a link pasted from a browser as the entry it names", async () => {
    // Nine published pages store the link with the person's name after the
    // number, the way a browser shows it. It is the same entry the pipeline
    // sends bare.
    store.nodes!.zelewski!.rejestrIo =
      "https://rejestr.io/osoby/1398014/lukasz-zelewski";
    payload({ korytaId: "zelewski" });

    await handler({} as any);

    expect(newSeat()).toMatchObject({ approve: true, published: true });
  });

  it("leaves a draft's jobs for a reviewer", async () => {
    store.nodes!.zelewski!.published = false;
    payload();

    await handler({} as any);

    expect(newSeat()).toMatchObject({ approve: false, published: false });
  });

  it("needs the payload to name its register entry", async () => {
    payload({ rejestrIo: undefined });

    await handler({} as any);

    expect(newSeat()).toMatchObject({ approve: false, published: false });
  });

  it("leaves a job at a company in draft for whoever publishes the company", async () => {
    // A relation cannot be live while one of its ends is a draft.
    store.nodes!.kghm!.published = false;
    payload();

    await handler({} as any);

    expect(newSeat()).toMatchObject({ approve: false, published: false });
  });

  it("publishes a stored job still waiting for its first review", async () => {
    // How the seat the 10-06 run left waiting reaches the site: the next
    // payload restates it.
    waitingSeat();
    payload();

    await handler({} as any);

    expect(newSeat()).toBeUndefined();
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "proposal", parent: { id: "revisions" } }),
      expect.objectContaining({
        status: "approved",
        review_user: "pipeline-people-import",
      }),
    );
    expect(batchUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: "seat", parent: { id: "edges" } }),
      {
        published: true,
        revision_id: expect.objectContaining({ id: "proposal" }),
      },
    );
    // The revision records who approved it. The audit log is for
    // administrators' decisions.
    expect(batchSet).not.toHaveBeenCalledWith(
      expect.objectContaining({ parent: { id: "audit" } }),
      expect.anything(),
    );
  });

  it("leaves a stored job a reviewer rejected", async () => {
    waitingSeat({}, { status: "rejected", reject_reason: "inna osoba" });
    payload();

    await handler({} as any);

    expect(batchUpdate).not.toHaveBeenCalled();
  });

  it("leaves a stored job somebody approved and kept off the site", async () => {
    waitingSeat({ revision_id: "revisions/proposal" }, { status: "approved" });
    payload();

    await handler({} as any);

    expect(batchUpdate).not.toHaveBeenCalled();
  });

  it("leaves a stored job a person wrote", async () => {
    waitingSeat({}, { update_automatic: false, update_user: "editor" });
    payload();

    await handler({} as any);

    expect(batchUpdate).not.toHaveBeenCalled();
  });

  it("leaves the job when only an older revision says what it says", async () => {
    // The newest revision is what the pipeline last said about the job.
    // Putting the job up on an older one would publish it past a change
    // nobody has looked at.
    waitingSeat();
    store.revisions!.later = {
      ...store.revisions!.proposal,
      data: {
        type: "employed",
        name: "Rada Nadzorcza",
        source: "zelewski",
        target: "kghm",
        start_date: "2026-02-09",
        end_date: "2026-03-18",
      },
      update_time: "2026-10-07T06:22:31.053Z",
    };
    payload();

    await handler({} as any);

    expect(batchUpdate).not.toHaveBeenCalled();
  });

  it("publishes only a revision that says what the stored job says", async () => {
    // Approving the revision points the edge at it; one saying something else
    // would put up a version of the job nobody wrote to the page.
    waitingSeat(
      {},
      {
        data: {
          type: "employed",
          name: "Rada Nadzorcza",
          source: "zelewski",
          target: "kghm",
          start_date: "2026-02-09",
          end_date: "2026-03-18",
        },
      },
    );
    payload();

    await handler({} as any);

    expect(batchUpdate).not.toHaveBeenCalled();
  });

  describe("a stored job the register has closed since", () => {
    const seat = {
      type: "employed",
      name: "Rada Nadzorcza",
      source: "zelewski",
      target: "kghm",
      start_date: "2026-02-09",
    };

    /** The payload with both jobs, the KGHM seat ended on `end`, or open
     * for null. */
    function closedSeat(end: string | null = "2026-08-25") {
      payload({
        companies: [
          {
            krs: "0000004441",
            role: "Zarząd",
            start: "2007-05-10",
            end: "2024-10-04",
          },
          {
            krs: "0000023302",
            role: "Rada Nadzorcza",
            start: "2026-02-09",
            ...(end ? { end } : {}),
          },
        ],
      });
    }

    /** Every revision written onto a stored edge, by its id. */
    function writtenOnto(edgeId: string) {
      return vi
        .mocked(createRevisionTransaction)
        .mock.calls.filter(
          ([, , , ref]) => (ref as unknown as { id: string }).id === edgeId,
        );
    }

    it("writes the end onto a draft's job and leaves it waiting", async () => {
      // Anna Konieczyńska's KARR seat, 10-10: stored open on 05-28, closed in
      // the register on 08-25, and restated with the end by a request the
      // ingest answered without writing it. Her page is a draft.
      store.nodes!.zelewski!.published = false;
      waitingSeat();
      closedSeat();

      await handler({} as any);

      expect(writtenOnto("seat")).toEqual([
        [
          expect.anything(),
          expect.anything(),
          expect.anything(),
          expect.objectContaining({ id: "seat" }),
          { ...seat, end_date: "2026-08-25" },
          { automatic: true, approve: false, stored: store.edges!.seat },
        ],
      ]);
      // On the stored spell, not beside it.
      expect(newSeat()).toBeUndefined();
      expect(batchUpdate).not.toHaveBeenCalled();
    });

    it("approves the end of a live job with it", async () => {
      // The site shows a live job as stored, so what it shows has to be what
      // the approved revision says.
      store.edges!.seat = {
        ...seat,
        published: true,
        revision_id: "revisions/seat-approved",
      };
      closedSeat();

      await handler({} as any);

      const [call] = writtenOnto("seat");
      expect(call?.[4]).toEqual({ ...seat, end_date: "2026-08-25" });
      expect(call?.[5]).toMatchObject({ approve: true });
    });

    it("puts a verified person's waiting job live with its end", async () => {
      // `approveWaitingEdge` publishes the job as it stood, and the end goes
      // on top in the same batch - after it, so the end is what stays live.
      waitingSeat();
      closedSeat();

      await handler({} as any);

      expect(batchUpdate).toHaveBeenCalledWith(
        expect.objectContaining({ id: "seat", parent: { id: "edges" } }),
        expect.objectContaining({ published: true }),
      );
      const [call] = writtenOnto("seat");
      expect(call?.[4]).toEqual({ ...seat, end_date: "2026-08-25" });
      expect(call?.[5]).toMatchObject({
        approve: true,
        stored: expect.objectContaining({ published: true }),
      });
      expect(
        vi.mocked(createRevisionTransaction).mock.invocationCallOrder.at(-1),
      ).toBeGreaterThan(Math.max(...batchUpdate.mock.invocationCallOrder));
    });

    it("leaves an end already stored as it is, and says so", async () => {
      // No revision says who wrote it, so it may be somebody's correction.
      // Kept, and reported for the uploader to log.
      store.edges!.seat = { ...seat, end_date: "2026-07-01", published: true };
      closedSeat();

      const result = await handler({} as any);

      expect(writtenOnto("seat")).toEqual([]);
      expect(result.droppedChanges).toEqual([
        {
          edgeId: "seat",
          krs: "0000023302",
          field: "end_date",
          stored: "2026-07-01",
          sent: "2026-08-25",
          reason: "kept",
        },
      ]);
    });

    it("does not reopen a job the payload sends without an end, and says so", async () => {
      // A register row with no end lists the job as current: a disagreement
      // worth a line in the log - it is what a crawl's stamped end looks like.
      store.edges!.seat = { ...seat, end_date: "2026-07-01", published: true };
      closedSeat(null);

      const result = await handler({} as any);

      expect(writtenOnto("seat")).toEqual([]);
      expect(result.droppedChanges).toEqual([
        expect.objectContaining({
          edgeId: "seat",
          stored: "2026-07-01",
          sent: null,
          reason: "kept",
        }),
      ]);
    });

    it("leaves a removed job removed, and says so", async () => {
      store.edges!.seat = { ...seat, deleted: true };
      closedSeat();

      const result = await handler({} as any);

      expect(writtenOnto("seat")).toEqual([]);
      expect(result.droppedChanges).toEqual([
        expect.objectContaining({
          edgeId: "seat",
          krs: "0000023302",
          stored: null,
          sent: "2026-08-25",
          reason: "removed",
        }),
      ]);
    });

    it("reports nothing it wrote, nor a removed job restated as it is", async () => {
      // The end it fills in is not dropped, and a removed job the payload
      // says nothing new about has nothing to log.
      store.edges!.seat = { ...seat, published: true };
      store.edges!.board = {
        type: "employed",
        name: "Zarząd",
        source: "zelewski",
        target: "arp",
        start_date: "2001-01-01",
        deleted: true,
      };
      payload({
        companies: [
          {
            krs: "0000004441",
            role: "Zarząd",
            start: "2007-05-10",
            end: "2024-10-04",
          },
          { krs: "0000004441", role: "Zarząd", start: "2001-01-01" },
          {
            krs: "0000023302",
            role: "Rada Nadzorcza",
            start: "2026-02-09",
            end: "2026-08-25",
          },
        ],
      });

      const result = await handler({} as any);

      expect(writtenOnto("seat")).toHaveLength(1);
      expect(result).not.toHaveProperty("droppedChanges");
    });

    it("writes nothing onto a job whose end it already holds", async () => {
      // The ARP board seat in every payload above: stored with its end.
      closedSeat();

      const result = await handler({} as any);

      expect(writtenOnto("arp-board")).toEqual([]);
      expect(result).not.toHaveProperty("droppedChanges");
    });

    describe("an end only an import wrote", () => {
      /** The KGHM seat live with `end`, as an upload wrote it. */
      function importedSeat(
        end = "2026-07-01",
        revision: Record<string, unknown> = {},
      ) {
        store.edges!.seat = { ...seat, end_date: end, published: true };
        store.revisions!.upload = {
          node_id: "seat",
          data: { ...seat, end_date: end },
          update_user: "uploader",
          update_automatic: true,
          update_time: "2026-05-19T13:42:13.132Z",
          ...revision,
        };
      }

      /** What the answer says it did not write onto the seat. */
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      function keptEnd(result: any) {
        expect(writtenOnto("seat")).toEqual([]);
        expect(result.droppedChanges).toEqual([
          expect.objectContaining({ edgeId: "seat", reason: "kept" }),
        ]);
      }

      it("replaces it with the row's, and reports nothing", async () => {
        // A spring upload folded two spells into one, the first start to the
        // last end. The row is the first spell's.
        importedSeat();
        closedSeat();

        const result = await handler({} as any);

        expect(writtenOnto("seat")).toEqual([
          [
            expect.anything(),
            expect.anything(),
            expect.anything(),
            expect.objectContaining({ id: "seat" }),
            { ...seat, end_date: "2026-08-25" },
            { automatic: true, approve: true, stored: store.edges!.seat },
          ],
        ]);
        expect(result).not.toHaveProperty("droppedChanges");
      });

      it("leaves the new end waiting on a job waiting for review", async () => {
        store.nodes!.zelewski!.published = false;
        importedSeat("2026-07-01", { status: "pending" });
        store.edges!.seat!.published = false;
        closedSeat();

        await handler({} as any);

        const [call] = writtenOnto("seat");
        expect(call?.[4]).toEqual({ ...seat, end_date: "2026-08-25" });
        expect(call?.[5]).toMatchObject({ approve: false });
      });

      it("does not reopen a job the register lists as current", async () => {
        // A crawl's stamped end. The night's drop check would read the end
        // left out of a revision as an erased field.
        importedSeat("2026-04-06");
        closedSeat(null);

        keptEnd(await handler({} as any));
      });

      it("replaces an import's end written over a person's", async () => {
        importedSeat();
        store.revisions!.edit = {
          ...store.revisions!.upload,
          data: { ...seat, end_date: "2026-03-01" },
          update_user: "editor",
          update_automatic: false,
          update_time: "2026-04-01T10:00:00.000Z",
        };
        closedSeat();

        await handler({} as any);

        expect(writtenOnto("seat").map((call) => call[4])).toEqual([
          { ...seat, end_date: "2026-08-25" },
        ]);
      });

      it("keeps an end a person wrote", async () => {
        importedSeat("2026-07-01", {
          update_user: "editor",
          update_automatic: false,
        });
        closedSeat();

        keptEnd(await handler({} as any));
      });

      it("keeps an end a person restated", async () => {
        // Editing the job, they left its end as it was.
        importedSeat();
        store.revisions!.edit = {
          ...store.revisions!.upload,
          update_user: "editor",
          update_automatic: false,
          update_time: "2026-06-01T10:00:00.000Z",
        };
        closedSeat();

        keptEnd(await handler({} as any));
      });

      it("keeps the end of a job a reviewer rejected a revision of", async () => {
        importedSeat();
        store.revisions!.offer = {
          ...store.revisions!.upload,
          data: { ...seat, end_date: "2026-08-25" },
          status: "rejected",
          update_time: "2026-06-01T10:00:00.000Z",
        };
        closedSeat();

        keptEnd(await handler({} as any));
      });
    });

    describe("stored twice", () => {
      it("ends the copy still open beside one already ended", async () => {
        store.edges!.seat = {
          ...seat,
          end_date: "2026-08-25",
          published: true,
        };
        store.edges!["seat-twin"] = { ...seat, published: true };
        closedSeat();

        const result = await handler({} as any);

        expect(writtenOnto("seat")).toEqual([]);
        const [call, ...more] = writtenOnto("seat-twin");
        expect(more).toEqual([]);
        expect(call?.[4]).toEqual({ ...seat, end_date: "2026-08-25" });
        expect(call?.[5]).toMatchObject({ approve: true });
        expect(newSeat()).toBeUndefined();
        expect(result).not.toHaveProperty("droppedChanges");
      });

      it("ends both copies where both are open, and leaves a draft a draft", async () => {
        store.edges!.seat = { ...seat, published: true };
        store.edges!["seat-twin"] = { ...seat, published: false };
        closedSeat();

        await handler({} as any);

        expect(writtenOnto("seat")).toHaveLength(1);
        const [call] = writtenOnto("seat-twin");
        expect(call?.[4]).toEqual({ ...seat, end_date: "2026-08-25" });
        expect(call?.[5]).toMatchObject({ approve: false });
      });

      it("writes each copy once where the payload repeats the job", async () => {
        store.edges!.seat = { ...seat, published: true };
        store.edges!["seat-twin"] = { ...seat, published: true };
        const row = {
          krs: "0000023302",
          role: "Rada Nadzorcza",
          start: "2026-02-09",
          end: "2026-08-25",
        };
        payload({ companies: [row, row] });

        await handler({} as any);

        expect(writtenOnto("seat")).toHaveLength(1);
        expect(writtenOnto("seat-twin")).toHaveLength(1);
      });

      it("ends the live copy, not the removed one before it", async () => {
        store.edges!.seat = { ...seat, deleted: true };
        store.edges!["seat-twin"] = { ...seat, published: true };
        closedSeat();

        const result = await handler({} as any);

        expect(writtenOnto("seat")).toEqual([]);
        expect(writtenOnto("seat-twin")).toHaveLength(1);
        expect(result).not.toHaveProperty("droppedChanges");
      });

      it("leaves a removed copy open, and says nothing of it", async () => {
        store.edges!.seat = {
          ...seat,
          end_date: "2026-08-25",
          published: true,
        };
        store.edges!["seat-twin"] = { ...seat, deleted: true };
        closedSeat();

        const result = await handler({} as any);

        expect(writtenOnto("seat-twin")).toEqual([]);
        expect(result).not.toHaveProperty("droppedChanges");
      });
    });
  });

  describe("what the answer says it did with each row", () => {
    /** The answer's row for the company of that KRS number. */
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    function job(result: any, krs: string) {
      return result.companies.find((row: { krs?: string }) => row.krs === krs);
    }

    it("says it created the new seat and put it live, and neither of a job the page shows", async () => {
      // The 10-06 run gave Żelewski three new jobs and answered `created:
      // false` for every one, so the night counted no new job at all.
      payload();

      const result = await handler({} as any);

      expect(job(result, "0000023302")).toMatchObject({
        created: true,
        published: true,
      });
      expect(job(result, "0000004441")).toMatchObject({
        created: false,
        published: false,
      });
    });

    it("says a new job it left for a reviewer was created and not put live", async () => {
      store.nodes!.zelewski!.published = false;
      payload();

      const result = await handler({} as any);

      expect(job(result, "0000023302")).toMatchObject({
        created: true,
        published: false,
      });
    });

    it("says a waiting job it approved went live, though it was not new", async () => {
      waitingSeat();
      payload();

      const result = await handler({} as any);

      expect(job(result, "0000023302")).toEqual({
        nodeId: "kghm",
        krs: "0000023302",
        edgeId: "seat",
        created: false,
        published: true,
      });
    });

    it("says nothing went live for a waiting job it left waiting", async () => {
      waitingSeat({}, { status: "rejected", reject_reason: "inna osoba" });
      payload();

      const result = await handler({} as any);

      expect(job(result, "0000023302")).toMatchObject({
        edgeId: "seat",
        created: false,
        published: false,
      });
    });

    it("keeps an article's created about the article, not the mention", async () => {
      // Both mentions are new edges; only the second URL is a new node.
      store.nodes!.article = {
        type: "article",
        name: "",
        sourceURL: "https://example.pl/a",
      };
      payload({ sources: ["https://example.pl/a", "https://example.pl/b"] });

      const result = await handler({} as any);

      expect(result.articles).toEqual([
        expect.objectContaining({ nodeId: "article", created: false }),
        expect.objectContaining({ nodeId: "new-nodes-id", created: true }),
      ]);
      expect(result.articles[0]).not.toHaveProperty("published");
    });

    it("skips a post on our own blog among the sources, and writes the rest", async () => {
      // A mention pointing at the post would make it a hub joining its group.
      payload({
        sources: ["https://koryta.pl/blog/wzor-grupy", "https://example.pl/b"],
      });

      const result = await handler({} as never);

      expect(result.articles).toEqual([
        expect.objectContaining({ nodeId: "new-nodes-id", created: true }),
      ]);
      const written = vi
        .mocked(createRevisionTransaction)
        .mock.calls.map(([, , , , data]) => JSON.stringify(data));
      expect(written.join()).not.toContain("koryta.pl/blog");
      expect(job(result, "0000023302")).toMatchObject({ created: true });
    });
  });

  describe("a job at a company the site has no page for", () => {
    /** Every job the request wrote, as (company, role). */
    function jobsWritten() {
      return vi
        .mocked(createRevisionTransaction)
        .mock.calls.map(([, , , , data]) => data as Record<string, unknown>)
        .filter((data) => data.type === "employed")
        .map((data) => [data.target, data.name]);
    }

    /** The payload, from an uploader that reads `unplacedEmployments`. */
    function reported(overrides: Record<string, unknown> = {}) {
      payload({ reportUnplacedEmployments: true, ...overrides });
    }

    it("writes the rest of the person, and says which job it left out", async () => {
      // The whole payload used to come back a 404 naming the company, and
      // nothing was written until the uploader had created it.
      delete store.nodes!.kghm;
      reported({ parties: ["PSL"] });

      const result = await handler({} as any);

      expect(result).toMatchObject({ personId: "zelewski", status: "ok" });
      expect(result.person).toBe("updated");
      expect(result.companies).toEqual([
        expect.objectContaining({ nodeId: "arp", krs: "0000004441" }),
      ]);
      expect(result.unplacedEmployments).toEqual([
        {
          krs: "0000023302",
          role: "Rada Nadzorcza",
          start: "2026-02-09",
          reason: "no-company",
        },
      ]);
      expect(jobsWritten()).toEqual([]);
      expect(mockCommit).toHaveBeenCalled();
    });

    it("keeps every other job at its own company", async () => {
      // The lookup answers one company per row. Closed up over the gap a
      // missing first company leaves, the second row's company would be the
      // first row's, and the ARP board seat would be written at KGHM.
      delete store.nodes!.arp;
      reported();

      const result = await handler({} as any);

      expect(jobsWritten()).toEqual([["kghm", "Rada Nadzorcza"]]);
      expect(result.companies).toEqual([
        expect.objectContaining({ nodeId: "kghm", krs: "0000023302" }),
      ]);
      expect(result.unplacedEmployments).toEqual([
        {
          krs: "0000004441",
          role: "Zarząd",
          start: "2007-05-10",
          end: "2024-10-04",
          reason: "no-company",
        },
      ]);
    });

    it("creates a new person whose every company has no page", async () => {
      // The uploader creates the companies and sends the person again, and
      // the second request finds the page this one made.
      delete store.nodes!.arp;
      delete store.nodes!.kghm;
      reported({
        name: "Anna Nowak",
        rejestrIo: "https://rejestr.io/osoby/1",
        birthDate: "1970-01-01",
      });

      const result = await handler({} as any);

      expect(result.person).toBe("created");
      expect(result.companies).toEqual([]);
      expect(
        result.unplacedEmployments?.map((job: { krs: string }) => job.krs),
      ).toEqual(["0000004441", "0000023302"]);
    });

    it("says nothing about jobs when every company has a page", async () => {
      reported();

      const result = await handler({} as any);

      expect(result).not.toHaveProperty("unplacedEmployments");
    });

    it("refuses the whole person, as it did, an uploader that does not say it reads the report", async () => {
      // One from before 2026-10-14 reads only the 404. Taken without the
      // job, the person would count as sent and the company never be made.
      // The status is set through Nuxt's `setResponseStatus`, which does
      // nothing outside a server; the body is the one it always was.
      delete store.nodes!.kghm;
      payload();

      const result = await handler({} as any);

      expect(result).toEqual({
        message: "Missing companies: 0000023302",
        data: ["0000023302"],
      });
      expect(createRevisionTransaction).not.toHaveBeenCalled();
      expect(mockCommit).not.toHaveBeenCalled();
    });
  });
});

describe("api/ingest/person, a district's candidacy filed under the candidate's home", () => {
  /** Every collection the request reads, keyed by id. Answered by filtering,
   * like the suites above, because what matters here is which stored
   * candidacies a query finds. */
  let store: Record<string, Record<string, Record<string, unknown>>> = {};

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  function fakeQuery(
    collection: string,
    constraints: [string, unknown][],
  ): any {
    return {
      where: (field: string, _op: string, value: unknown) =>
        fakeQuery(collection, [...constraints, [field, value]]),
      limit: () => fakeQuery(collection, constraints),
      get: async () => {
        const docs = Object.entries(store[collection] ?? {})
          .filter(([, data]) =>
            constraints.every(([field, value]) => data[field] === value),
          )
          .map(([id, data]) => ({
            id,
            ref: { id, parent: { id: collection } },
            data: () => data,
          }));
        return { empty: docs.length === 0, docs };
      },
    };
  }

  function fakeCollection(collection: string) {
    return {
      where: (field: string, _op: string, value: unknown) =>
        fakeQuery(collection, [[field, value]]),
      doc: (id?: string) => ({
        id: id ?? `new-${collection}-id`,
        parent: { id: collection },
        get: async () => ({
          id,
          exists: id !== undefined && store[collection]?.[id] !== undefined,
          data: () => (id === undefined ? undefined : store[collection]?.[id]),
        }),
      }),
    };
  }

  /** A 2019 run in district 4, whose seat is Warszawa: mazowieckie. */
  function payload(election: Record<string, unknown> = {}) {
    mockReadBody.mockResolvedValue({
      name: "Jan Kowalski",
      rejestrIo: "https://rejestr.io/osoby/123",
      parties: [],
      companies: [],
      elections: [
        {
          election_type: "Parlament Europejski",
          election_year: "2019",
          teryt: "14",
          committee: "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ",
          party: "PiS",
          party_from_committee: true,
          ...election,
        },
      ],
    });
  }

  /** The same run as the 2019 list's residence column filed it: under the
   * city of Warszawa, where the candidate lives, live on the page. */
  function storedAtHome(fields: Record<string, unknown> = {}) {
    store.edges!["at-home"] = {
      type: "election",
      name: "kandydatura",
      source: "kowalski",
      target: "teryt1465",
      position: "Parlament Europejski",
      start_date: "2019-01-01",
      published: true,
      revision_id: "revisions/at-home-approved",
      ...fields,
    };
  }

  /** The revisions written onto one stored edge: what each said, and how. */
  function writtenOnto(edgeId: string) {
    return vi
      .mocked(createRevisionTransaction)
      .mock.calls.filter(
        ([, , , ref]) => (ref as unknown as { id: string }).id === edgeId,
      )
      .map(([, , , , data, options]) => ({ data, options }));
  }

  /** The candidacies written as new documents. */
  function created() {
    return vi
      .mocked(createRevisionTransaction)
      .mock.calls.map(([, , , ref]) => (ref as unknown as { id: string }).id)
      .filter((id) => id.startsWith("edge_kowalski_"));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      uid: "pipeline-people-import",
      datascience: true,
    });
    store = {
      nodes: {
        kowalski: {
          type: "person",
          name: "Jan Kowalski",
          parties: [],
          rejestrIo: "https://rejestr.io/osoby/123",
          published: true,
        },
        teryt14: { type: "region", name: "mazowieckie", teryt: "14" },
        teryt1465: { type: "region", name: "Warszawa", teryt: "1465" },
        teryt10: { type: "region", name: "łódzkie", teryt: "10" },
        teryt1061: { type: "region", name: "Łódź", teryt: "1061" },
      },
      edges: {},
      revisions: {},
    };
    mockCollection.mockImplementation((name: string) => fakeCollection(name));
    mockBatch.mockReturnValue({
      commit: mockCommit,
      set: vi.fn(),
      update: vi.fn(),
    });
  });

  afterEach(() => {
    mockCollection.mockReset();
    mockCollection.mockReturnValue({ where: mockWhere, doc: mockDoc });
    mockBatch.mockReturnValue({ commit: mockCommit, set: vi.fn() });
  });

  it("moves it to the district, live as it was", async () => {
    // Stored beside it instead, the page would show one run in two places.
    storedAtHome();
    payload();

    const result = await handler({} as any);

    const [move, ...more] = writtenOnto("at-home");
    expect(more).toEqual([]);
    expect(move!.data).toMatchObject({
      target: "teryt14",
      position: "Parlament Europejski",
      start_date: "2019-01-01",
      // A committee the curated table names goes in with the move.
      committee: "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ",
      party: "PiS",
    });
    // Approved as the correction it is; `stored` carries `published` across.
    expect(move!.options).toMatchObject({
      automatic: true,
      approve: true,
      stored: store.edges!["at-home"],
    });
    expect(created()).toEqual([]);
    // Neither new nor put live: it was stored, and as live as it was.
    expect(result.elections).toEqual([
      {
        nodeId: "teryt14",
        edgeId: "at-home",
        created: false,
        published: false,
      },
    ]);
  });

  it("leaves a committee nobody vouched for to the next send", async () => {
    storedAtHome();
    payload({
      committee: "KWW NOWA LISTA",
      party: undefined,
      party_from_committee: false,
    });

    await handler({} as any);

    const [move] = writtenOnto("at-home");
    expect(move!.data).toMatchObject({ target: "teryt14" });
    expect(move!.data).not.toHaveProperty("committee");
    expect(created()).toEqual([]);
  });

  it("leaves a run for another committee where it is", async () => {
    // Somebody else's run, not this one misfiled; the district gets this one.
    storedAtHome({ committee: "KOMITET WYBORCZY WIOSNA ROBERTA BIEDRONIA" });
    payload();

    await handler({} as any);

    expect(writtenOnto("at-home")).toEqual([]);
    expect(created()).toHaveLength(1);
  });

  it("leaves a removed run as its reviewer left it", async () => {
    // Two of these were removed as „duplikat" of another run filed under the
    // same year and powiat. The run itself was real, so the district gets it.
    storedAtHome({
      deleted: true,
      delete_reason: "duplikat",
      published: false,
    });
    payload();

    await handler({} as any);

    expect(writtenOnto("at-home")).toEqual([]);
    expect(created()).toHaveLength(1);
  });

  it("moves nothing once the year is filed in its district", async () => {
    // Paweł Tomasz Kurek's 2024 run was stored twice under his home powiat:
    // the first send moves one copy, and the second stays for a reviewer.
    storedAtHome();
    store.edges!["in-district"] = {
      ...store.edges!["at-home"],
      target: "teryt14",
      committee: "KOMITET WYBORCZY PRAWO I SPRAWIEDLIWOŚĆ",
      party: "PiS",
    };
    payload();

    await handler({} as any);

    expect(writtenOnto("at-home")).toEqual([]);
    expect(created()).toEqual([]);
  });

  it("never moves another office's run", async () => {
    // A 2019 Sejm run at home is no copy of the European run of that year.
    storedAtHome({ position: "Sejm" });
    payload();

    await handler({} as any);

    expect(writtenOnto("at-home")).toEqual([]);
    expect(created()).toHaveLength(1);
  });

  describe("a Sejm or Senate run", () => {
    /** Michał Jerzy Sobczak's 2023 run as the pipeline places it now: district
     * 9, filed under łódzkie. */
    function sejmPayload(election: Record<string, unknown> = {}) {
      payload({
        election_type: "Sejm",
        election_year: "2023",
        teryt: "10",
        committee:
          "KOALICYJNY KOMITET WYBORCZY TRZECIA DROGA POLSKA 2050 SZYMONA HOŁOWNI - POLSKIE STRONNICTWO LUDOWE",
        party: undefined,
        party_from_committee: true,
        ...election,
      });
    }

    /** The same run as his June upload filed it: under Łódź, where PKW's list
     * says he lives, and published with his page on 09-09. */
    function sejmAtHome(fields: Record<string, unknown> = {}) {
      storedAtHome({
        target: "teryt1061",
        position: "Sejm",
        start_date: "2023-01-01",
        ...fields,
      });
    }

    it("moves it to its district's województwo, live as it was", async () => {
      // Stored beside it instead, as the 09-12 upload did, his page showed the
      // run twice.
      sejmAtHome();
      sejmPayload();

      const result = await handler({} as any);

      const [move, ...more] = writtenOnto("at-home");
      expect(more).toEqual([]);
      expect(move!.data).toMatchObject({
        target: "teryt10",
        position: "Sejm",
        committee:
          "KOALICYJNY KOMITET WYBORCZY TRZECIA DROGA POLSKA 2050 SZYMONA HOŁOWNI - POLSKIE STRONNICTWO LUDOWE",
      });
      expect(move!.options).toMatchObject({
        approve: true,
        stored: store.edges!["at-home"],
      });
      expect(created()).toEqual([]);
      expect(result.elections).toEqual([
        {
          nodeId: "teryt10",
          edgeId: "at-home",
          created: false,
          published: false,
        },
      ]);
    });

    it("moves a Senate run the same way", async () => {
      sejmAtHome({ position: "Senat" });
      sejmPayload({ election_type: "Senat" });

      await handler({} as any);

      expect(writtenOnto("at-home")[0]!.data).toMatchObject({
        target: "teryt10",
        position: "Senat",
      });
      expect(created()).toEqual([]);
    });

    it("moves a 2023 copy stored without its office, the one election of that year", async () => {
      // Hubert Papaj's bare run under Jelenia Góra was stored like this.
      sejmAtHome({ position: undefined });
      sejmPayload();

      await handler({} as any);

      expect(writtenOnto("at-home")[0]!.data).toMatchObject({
        target: "teryt10",
        // Written in with the move, as the committee is: vouched for.
        position: "Sejm",
      });
      expect(created()).toEqual([]);
    });

    it("names a copy stored without its office as it moves it, whatever the committee", async () => {
      // A committee nobody vouched for waits for the next send to offer it, but
      // which election the run was is PKW's to say, and moved bare the copy
      // would be a revision that never says.
      sejmAtHome({ position: undefined });
      sejmPayload({
        committee: "KOMITET WYBORCZY WYBORCÓW NOWA LISTA",
        party_from_committee: false,
      });

      await handler({} as any);

      const [move, ...more] = writtenOnto("at-home");
      expect(more).toEqual([]);
      expect(move!.data).toMatchObject({ target: "teryt10", position: "Sejm" });
      expect(move!.data).not.toHaveProperty("committee");
      expect(created()).toEqual([]);
    });

    it("leaves a 2019 copy without its office, which could be the European run", async () => {
      sejmAtHome({ position: undefined, start_date: "2019-01-01" });
      sejmPayload({ election_year: "2019" });

      await handler({} as any);

      expect(writtenOnto("at-home")).toEqual([]);
      expect(created()).toHaveLength(1);
    });

    it("leaves a home outside the district's województwo for a reviewer", async () => {
      // Under Warszawa against a run in łódzkie: two places in one election,
      // which could as well be a namesake's.
      sejmAtHome({ target: "teryt1465" });
      sejmPayload();

      await handler({} as any);

      expect(writtenOnto("at-home")).toEqual([]);
      expect(created()).toHaveLength(1);
    });

    it("moves nothing once the run is stored in its district as well", async () => {
      // The 168 stored twice before this: folding them is
      // scripts/migrate/archive/merge-national-runs-stored-twice.ts's job.
      sejmAtHome();
      store.edges!["in-district"] = {
        ...store.edges!["at-home"],
        target: "teryt10",
        committee:
          "KOALICYJNY KOMITET WYBORCZY TRZECIA DROGA POLSKA 2050 SZYMONA HOŁOWNI - POLSKIE STRONNICTWO LUDOWE",
        published: false,
      };
      sejmPayload();

      await handler({} as any);

      expect(writtenOnto("at-home")).toEqual([]);
      expect(created()).toEqual([]);
    });
  });

  describe("a sejmik run stored at home as „Samorząd”", () => {
    const KKW = "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI";

    /** Michał Jerzy Sobczak's 2024 sejmik run as the payload places it. */
    const SEJMIK = {
      election_type: "Sejmik",
      election_year: "2024",
      teryt: "10",
      committee: KKW,
      party_from_committee: true,
    };

    function sejmikPayload(...more: Record<string, unknown>[]) {
      mockReadBody.mockResolvedValue({
        name: "Jan Kowalski",
        rejestrIo: "https://rejestr.io/osoby/123",
        parties: [],
        companies: [],
        elections: [SEJMIK, ...more],
      });
    }

    /** The same run as his June upload stored it: „Samorząd”, under Łódź. */
    function sejmikAtHome(fields: Record<string, unknown> = {}) {
      storedAtHome({
        target: "teryt1061",
        position: "Samorząd",
        start_date: "2024-01-01",
        ...fields,
      });
    }

    it("moves it to the województwo and names it, as the year's only local run", async () => {
      sejmikAtHome();
      sejmikPayload();

      await handler({} as any);

      const [move, ...more] = writtenOnto("at-home");
      expect(more).toEqual([]);
      expect(move!.data).toMatchObject({
        target: "teryt10",
        position: "Sejmik",
        committee: KKW,
      });
      expect(created()).toEqual([]);
    });

    it("names it as it moves it, beside a committee nobody vouched for", async () => {
      // Moved as it was, it would read „Samorząd” under its województwo: the
      // 43 sejmik runs the fold of the runs stored twice moved that way on
      // 2026-10-23 had to be named afterwards.
      sejmikAtHome();
      mockReadBody.mockResolvedValue({
        name: "Jan Kowalski",
        rejestrIo: "https://rejestr.io/osoby/123",
        parties: [],
        companies: [],
        elections: [
          { ...SEJMIK, committee: "KWW ŁÓDŹ", party_from_committee: false },
        ],
      });

      await handler({} as any);

      const [move, ...more] = writtenOnto("at-home");
      expect(more).toEqual([]);
      expect(move!.data).toMatchObject({
        target: "teryt10",
        position: "Sejmik",
      });
      expect(move!.data).not.toHaveProperty("committee");
      expect(created()).toEqual([]);
    });

    it("leaves it to the council run the payload also has that year", async () => {
      // Beside a council run in Łódź, the „Samorząd” copy there could be
      // either: the council row names it, the sejmik gets a copy of its own.
      sejmikAtHome();
      sejmikPayload({ ...SEJMIK, election_type: "Rada miasta", teryt: "1061" });

      await handler({} as any);

      const [rename, ...more] = writtenOnto("at-home");
      expect(more).toEqual([]);
      expect(rename!.data).toMatchObject({
        target: "teryt1061",
        position: "Rada miasta",
      });
      expect(created()).toHaveLength(1);
    });

    it("leaves a 2024 copy with no office, which could be the European run", async () => {
      sejmikAtHome({ position: undefined });
      sejmikPayload();

      await handler({} as any);

      expect(writtenOnto("at-home")).toEqual([]);
      expect(created()).toHaveLength(1);
    });
  });
});

describe("api/ingest/person, an edge a split moved to another page", () => {
  /** Every collection the request reads, keyed by id. Answered by filtering,
   * like the suites above, and by id: an edge moved to another page is found
   * only that way, since no query for this page's edges returns it. */
  let store: Record<string, Record<string, Record<string, unknown>>> = {};

  function fakeQuery(
    collection: string,
    constraints: [string, unknown][],
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): any {
    return {
      where: (field: string, _op: string, value: unknown) =>
        fakeQuery(collection, [...constraints, [field, value]]),
      limit: () => fakeQuery(collection, constraints),
      get: async () => {
        const docs = Object.entries(store[collection] ?? {})
          .filter(([, data]) =>
            constraints.every(([field, value]) => data[field] === value),
          )
          .map(([id, data]) => ({
            id,
            ref: { id, parent: { id: collection } },
            exists: true,
            data: () => data,
          }));
        return { empty: docs.length === 0, docs };
      },
    };
  }

  function fakeCollection(collection: string) {
    return {
      where: (field: string, _op: string, value: unknown) =>
        fakeQuery(collection, [[field, value]]),
      doc: (id?: string) => ({
        id: id ?? `new-${collection}-id`,
        parent: { id: collection },
        get: async () => ({
          id,
          exists: id !== undefined && store[collection]?.[id] !== undefined,
          data: () => (id === undefined ? undefined : store[collection]?.[id]),
        }),
      }),
    };
  }

  const ARTICLE = "https://example.com/artykul";

  /** Jan Przykładowy of Będzin as the night sends him: his register entry,
   * with a 2024 sejmik run and a job the pipeline pairs with it that are his
   * Kraków namesake's. The split gave both to the Kraków page. */
  function bedzinPayload(overrides: Record<string, unknown> = {}) {
    mockReadBody.mockResolvedValue({
      name: "Jan Przykładowy",
      rejestrIo: "https://rejestr.io/osoby/111111",
      birthDate: "1950-01-02",
      parties: [],
      companies: [],
      elections: [
        {
          election_type: "Sejmik",
          election_year: "2024",
          teryt: "12",
          committee: "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI",
        },
      ],
      ...overrides,
    });
  }

  const JOB = {
    krs: "0000035770",
    role: "Prokurent",
    start: "2006-10-18",
    end: "2016-01-11",
  };

  /** The run and the job as the 08-29 upload wrote them onto the Będzin page,
   * which is the id each still has. */
  const run: EdgeLike = {
    source: "bedzin",
    target: "teryt12",
    type: "election",
    name: "kandydatura",
    position: "Sejmik",
    committee: "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI",
    start_date: "2024-01-01",
  };
  const job: EdgeLike = {
    source: "bedzin",
    target: "chemobudowa",
    type: "employed",
    name: "Prokurent",
    start_date: "2006-10-18",
    end_date: "2016-01-11",
  };
  const mention: EdgeLike = {
    source: "bedzin",
    target: "article",
    type: "mentions",
  };

  /** `edge` as the split left it: on the Kraków page, under its Będzin id,
   * live there. */
  function movedToKrakow(edge: EdgeLike) {
    store.edges![edgeDocumentId(edge)] = {
      ...edge,
      source: "krakow",
      published: true,
      revision_id: "revisions/approved-on-krakow",
    };
  }

  /** What was written onto one edge id: the data and how. */
  function writtenOnto(edgeId: string) {
    return vi
      .mocked(createRevisionTransaction)
      .mock.calls.filter(
        ([, , , ref]) => (ref as unknown as { id: string }).id === edgeId,
      )
      .map(([, , , , data, options]) => ({ data, options }));
  }

  /** Every edge id written onto, in the order written. */
  function writtenEdges() {
    return vi
      .mocked(createRevisionTransaction)
      .mock.calls.map(([, , , ref]) => (ref as unknown as { id: string }).id)
      .filter((id) => id.startsWith("edge_"));
  }

  beforeEach(() => {
    vi.clearAllMocks();
    mockGetUser.mockResolvedValue({
      uid: "pipeline-people-import",
      datascience: true,
    });
    store = {
      nodes: {
        bedzin: {
          type: "person",
          name: "Jan Przykładowy",
          parties: [],
          rejestrIo: "https://rejestr.io/osoby/111111",
          birthDate: "1950-01-02",
          published: true,
        },
        krakow: {
          type: "person",
          name: "Jan Adam Przykładowy",
          parties: [],
          rejestrIo: "https://rejestr.io/osoby/222222",
          birthDate: "1950-03-04",
          published: true,
        },
        teryt12: { type: "region", name: "małopolskie", teryt: "12" },
        chemobudowa: {
          type: "place",
          name: "CHEMOBUDOWA-KRAKÓW",
          krsNumber: "0000035770",
          published: true,
        },
        article: { type: "article", name: "", sourceURL: ARTICLE },
      },
      edges: {},
      revisions: {},
    };
    mockCollection.mockImplementation((name: string) => fakeCollection(name));
    mockBatch.mockReturnValue({
      commit: mockCommit,
      set: vi.fn(),
      update: vi.fn(),
    });
  });

  afterEach(() => {
    mockCollection.mockReset();
    mockCollection.mockReturnValue({ where: mockWhere, doc: mockDoc });
    mockBatch.mockReturnValue({ commit: mockCommit, set: vi.fn() });
  });

  it("leaves a run the split moved on the page it moved it to", async () => {
    // Written over, it went back to the Będzin page: the 10-08 night did that
    // to a 2024 sejmik run, five weeks after its split.
    movedToKrakow(run);
    bedzinPayload();

    await handler({} as any);

    expect(writtenOnto(edgeDocumentId(run))).toEqual([]);
  });

  it("gives the page it left a run of its own, as any new one", async () => {
    // The payload still says it, so it is stored, where a reviewer can remove
    // it like any other candidacy the pipeline wrongly paired.
    movedToKrakow(run);
    bedzinPayload();

    const result = await handler({} as any);

    const own = edgeDocumentId(run, 1);
    expect(writtenEdges()).toEqual([own]);
    expect(writtenOnto(own)[0]!.data).toMatchObject({
      source: "bedzin",
      target: "teryt12",
      position: "Sejmik",
    });
    expect(writtenOnto(own)[0]!.options).toMatchObject({
      approve: false,
      published: false,
    });
    expect(result.elections).toEqual([
      { nodeId: "teryt12", edgeId: own, created: true, published: false },
    ]);
  });

  it("leaves a job the split moved where it is, and gives the page it left its own", async () => {
    // A board seat went back to a namesake this way on 09-10.
    movedToKrakow(job);
    bedzinPayload({ elections: [], companies: [JOB] });

    const result = await handler({} as any);

    const own = edgeDocumentId(job, 1);
    expect(writtenEdges()).toEqual([own]);
    expect(writtenOnto(own)[0]!.data).toMatchObject({ source: "bedzin" });
    expect(result.companies).toEqual([
      expect.objectContaining({ edgeId: own, created: true }),
    ]);
  });

  it("gives two rows of one job a copy each past the moved one", async () => {
    // The employments are placed side by side, so both look for a free id at
    // once, and the second has to see what the first took while it read.
    movedToKrakow(job);
    bedzinPayload({ elections: [], companies: [JOB, JOB] });

    await handler({} as any);

    expect(writtenEdges().sort()).toEqual(
      [edgeDocumentId(job, 1), edgeDocumentId(job, 2)].sort(),
    );
  });

  it("leaves a mention the split moved, and gives the page it left its own", async () => {
    // A state edge's first copy is the bare id, so it is the one moved.
    movedToKrakow(mention);
    bedzinPayload({ elections: [], sources: [ARTICLE] });

    const result = await handler({} as any);

    expect(writtenOnto("edge_bedzin_article_mentions")).toEqual([]);
    const own = edgeDocumentId(mention, 1);
    expect(writtenEdges()).toEqual([own]);
    expect(writtenOnto(own)[0]!.data).toEqual(mention);
    expect(result.articles).toEqual([
      { nodeId: "article", created: false, edgeId: own },
    ]);
  });

  it("writes onto the id it always did when nothing else holds it", async () => {
    bedzinPayload();

    await handler({} as any);

    expect(writtenEdges()).toEqual([edgeDocumentId(run)]);
  });

  describe("the proposals the pipeline has waiting on a run", () => {
    /** The moved run as its page shows it: its committee is what waits. */
    const { committee: _committee, ...shown } = run;

    /** Leaves a proposal saying `data` waiting on an edge, where the ingest
     * files one. The proposal's id. */
    function proposedOn(edgeId: string, data: EdgeLike) {
      const id = proposalId(edgeId, data, edgeIdentity(data));
      store.revisions![id] = {
        node_id: edgeId,
        collection: "edges",
        data,
        status: "pending",
        update_user: "pipeline-people-import",
        update_automatic: true,
      };
      return id;
    }

    function stillWaiting() {
      return Object.entries(store.revisions!)
        .filter(([, revision]) => revision.status === "pending")
        .map(([id]) => id);
    }

    beforeEach(async () => {
      const actual = await vi.importActual<
        typeof import("../../../../server/utils/revisions")
      >("../../../../server/utils/revisions");
      vi.mocked(proposeRevisionTransaction).mockImplementation(
        actual.proposeRevisionTransaction,
      );
      const write = (ref: { id: string }, data: Record<string, unknown>) => {
        store.revisions![ref.id] = { ...store.revisions![ref.id], ...data };
      };
      mockBatch.mockReturnValue({
        commit: mockCommit,
        set: vi.fn(),
        create: write,
        update: write,
      });
    });

    afterEach(() => {
      vi.mocked(proposeRevisionTransaction).mockReset();
    });

    it("are down to the newest on each run after a send", async () => {
      // Two mayoral races lost. The pipeline first proposed each as a won
      // „Samorząd” run and, once it read the offices, as what it was.
      const committee = "KWW Nasze Miasto";
      const newest = ["2018", "2024"].map((year) => {
        const bare: EdgeLike = {
          source: "bedzin",
          target: "teryt12",
          type: "election",
          start_date: `${year}-01-01`,
        };
        store.edges![`run-${year}`] = { ...bare, published: true };
        proposedOn(`run-${year}`, {
          ...bare,
          position: "Samorząd",
          committee,
          elected: true,
        });
        return proposedOn(`run-${year}`, {
          ...bare,
          position: "Prezydent",
          committee,
        });
      });
      bedzinPayload({
        elections: ["2018", "2024"].map((election_year) => ({
          election_type: "Prezydent",
          election_year,
          teryt: "12",
          committee,
        })),
      });

      await handler({} as any);

      expect(stillWaiting()).toEqual(newest);
    });

    it("go on a run a split moved, once the page it is on is sent", async () => {
      // Filed for the Będzin page, it is another proposal than the one the
      // Kraków page's own row makes, though both name the one committee.
      movedToKrakow(shown);
      const edgeId = edgeDocumentId(shown);
      proposedOn(edgeId, run);
      bedzinPayload({
        name: "Jan Adam Przykładowy",
        rejestrIo: "https://rejestr.io/osoby/222222",
        birthDate: "1950-03-04",
      });

      await handler({} as any);

      const own = { ...run, source: "krakow" };
      expect(stillWaiting()).toEqual([
        proposalId(edgeId, own, edgeIdentity(own)),
      ]);
    });

    it("stay on a run a split moved when the page it left is sent", async () => {
      movedToKrakow(shown);
      const filed = proposedOn(edgeDocumentId(shown), run);
      bedzinPayload();

      await handler({} as any);

      expect(stillWaiting()).toEqual([filed]);
    });
  });

  describe("an article cited twice", () => {
    it("is the one mention the page has", async () => {
      // A pair is one fact. Counted as two rows of a job are, the second row
      // found no copy left and looked for a free id it never found, since
      // every copy of a mention had the one id.
      store.edges![edgeDocumentId(mention)] = { ...mention, published: true };
      bedzinPayload({ elections: [], sources: [ARTICLE, ARTICLE] });

      const result = await handler({} as any);

      expect(writtenEdges()).toEqual([]);
      expect(result.articles).toEqual([
        { nodeId: "article", created: false, edgeId: edgeDocumentId(mention) },
        { nodeId: "article", created: false, edgeId: edgeDocumentId(mention) },
      ]);
    });

    it("is written once where the page has none", async () => {
      bedzinPayload({ elections: [], sources: [ARTICLE, ARTICLE] });

      const result = await handler({} as any);

      expect(writtenEdges()).toEqual([edgeDocumentId(mention)]);
      expect(result.articles!.map((article) => article.edgeId)).toEqual([
        edgeDocumentId(mention),
        edgeDocumentId(mention),
      ]);
    });
  });
});
