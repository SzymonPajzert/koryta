import { describe, it, expect, vi, beforeEach } from "vitest";
import { updated } from "../../updated";
import handler from "../../../../server/api/edges/update.post";
import {
  proposalId,
  sanitizeFirestoreData,
  withoutInternalFields,
} from "../../../../server/utils/revisions";
import { revisionChanges } from "../../../../shared/revisionChanges";

/** Every document the batch leaves behind, by `set`, `create` or `update` - a
 * proposal is filed with `create`, so it cannot overwrite one already
 * standing. */
const mockBatchSet = vi.fn();
const mockCommit = vi.fn();
const mockCacheClear = vi.fn();

let stored: Record<string, Record<string, unknown> | undefined> = {};
let currentUser: { uid: string; admin?: boolean } = { uid: "reader-uid" };

/** Sequential ids, so a test can name the revision the handler wrote. */
let generated = 0;

function docRef(collection: string, id: string) {
  return {
    id,
    path: `${collection}/${id}`,
    parent: { id: collection },
    get: vi.fn(async () => ({
      id,
      exists: stored[`${collection}/${id}`] !== undefined,
      data: () => stored[`${collection}/${id}`],
    })),
  };
}

const mockDb = {
  collection: vi.fn((collection: string) => ({
    doc: vi.fn((id?: string) =>
      docRef(collection, id ?? `generated-${++generated}`),
    ),
  })),
  batch: vi.fn(() => ({
    set: (ref: { path: string }, data: unknown) => mockBatchSet(ref.path, data),
    create: (ref: { path: string }, data: unknown) =>
      mockBatchSet(ref.path, data),
    update: (ref: { path: string }, fields: Record<string, unknown>) =>
      mockBatchSet(ref.path, updated(stored[ref.path]!, fields, "deleted")),
    commit: mockCommit,
  })),
};

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn(() => mockDb),
  Timestamp: { now: () => ({}) },
  FieldValue: { delete: () => "deleted" },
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
  getUser: vi.fn(async () => currentUser),
}));

const { mockReadValidatedBody } = vi.hoisted(() => {
  const mockReadValidatedBody = vi.fn();
  globalThis.readValidatedBody = mockReadValidatedBody;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) => err;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
  return { mockReadValidatedBody };
});

function request(body: Record<string, unknown>) {
  mockReadValidatedBody.mockImplementation(
    async (_event: unknown, parse: (b: unknown) => unknown) => {
      try {
        return parse(body);
      } catch (issue) {
        throw {
          statusCode: 400,
          statusMessage: "Bad Request",
          cause: issue,
        };
      }
    },
  );
}

/** What the batch wrote to the edge document, if anything. */
function edgeWrite(id = "e1") {
  return mockBatchSet.mock.calls.find((call) => call[0] === `edges/${id}`)?.[1];
}

/** The revision the batch wrote, whatever id it was given. */
function revisionWrite() {
  return mockBatchSet.mock.calls.find((call) =>
    String(call[0]).startsWith("revisions/"),
  )?.[1] as Record<string, unknown> | undefined;
}

describe("api/edges/update", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    stored = {};
    generated = 0;
    currentUser = { uid: "reader-uid" };
    globalThis.useStorage = () => ({ clear: mockCacheClear }) as never;
    stored["edges/e1"] = {
      source: "jan",
      target: "orlen",
      type: "employed",
      name: "czlonek rady nadzorczej",
      start_date: "2019-01-01",
      published: true,
      revision_id: { path: "revisions/old" },
    };
    request({ edge_id: "e1", name: "prezes zarządu" });
  });

  describe("a contributor", () => {
    it("proposes the change and leaves the relation alone", async () => {
      const result = await handler({} as never);

      expect(result.applied).toBe(false);
      expect(edgeWrite()).toBeUndefined();
      expect(revisionWrite()).toMatchObject({
        collection: "edges",
        node_id: "e1",
        status: "pending",
        update_user: "reader-uid",
        data: expect.objectContaining({ name: "prezes zarządu" }),
      });
      expect(mockCommit).toHaveBeenCalled();
    });

    it("keeps the fields it was not asked about", async () => {
      await handler({} as never);

      // A revision is a complete snapshot written to the target with `set`, so
      // a field missing from it is a field deleted from the relation.
      expect(revisionWrite()?.data).toMatchObject({
        source: "jan",
        target: "orlen",
        type: "employed",
        start_date: "2019-01-01",
      });
    });

    it("does not clear a date the form did not send", async () => {
      request({ edge_id: "e1", name: "prezes zarządu", end_date: "" });
      await handler({} as never);

      const data = revisionWrite()?.data as Record<string, unknown>;
      // An empty string *is* a clear, and an absent key is not - the two have
      // to stay distinguishable or every save would blank the fields the dialog
      // does not draw for that edge type.
      expect(data.start_date).toBe("2019-01-01");
      expect(data.end_date).toBe("");
    });

    /** The snapshot a contributor renaming the job to „prezes zarządu" files. */
    function renamed() {
      return sanitizeFirestoreData({
        ...withoutInternalFields(stored["edges/e1"]!),
        name: "prezes zarządu",
      }) as Record<string, unknown>;
    }

    it("files the same fix from two contributors as two proposals", async () => {
      // One shared document handed the first contributor's proposal to
      // whoever made it second.
      await handler({} as never);
      currentUser = { uid: "second-reader" };
      await handler({} as never);

      const paths = mockBatchSet.mock.calls.map((call) => call[0]);
      expect(paths).toEqual([
        `revisions/${proposalId("e1_reader-uid", renamed())}`,
        `revisions/${proposalId("e1_second-reader", renamed())}`,
      ]);
    });

    it("hands a contributor back their own proposal still waiting", async () => {
      const id = proposalId("e1_reader-uid", renamed());
      stored[`revisions/${id}`] = {
        node_id: "e1",
        collection: "edges",
        data: renamed(),
        status: "pending",
        update_user: "reader-uid",
      };

      const result = await handler({} as never);

      expect(result).toMatchObject({ revision_id: id, duplicate: true });
      expect(mockBatchSet).not.toHaveBeenCalled();
      expect(mockCommit).not.toHaveBeenCalled();
    });

    it("files a second ask beside one a reviewer has answered", async () => {
      // A rejection stays on the record it was given to; asking again is a
      // new proposal, not an edit of the old one.
      const id = proposalId("e1_reader-uid", renamed());
      stored[`revisions/${id}`] = {
        node_id: "e1",
        collection: "edges",
        data: renamed(),
        status: "rejected",
        reject_reason: "brak źródła",
        update_user: "reader-uid",
      };

      const result = await handler({} as never);

      expect(result).toMatchObject({
        revision_id: "generated-1",
        duplicate: false,
      });
      expect(mockBatchSet).toHaveBeenCalledTimes(1);
      expect(mockBatchSet.mock.calls[0]![0]).toBe("revisions/generated-1");
      expect(revisionWrite()).toMatchObject({ status: "pending" });
    });
  });

  describe("an admin", () => {
    beforeEach(() => {
      currentUser = { uid: "admin-uid", admin: true };
    });

    it("applies the change at once", async () => {
      const result = await handler({} as never);

      expect(result.applied).toBe(true);
      expect(edgeWrite()).toMatchObject({ name: "prezes zarządu" });
      expect(revisionWrite()).toMatchObject({ status: "approved" });
      expect(mockCacheClear).toHaveBeenCalledWith("nitro:handlers");
    });

    it("on trial files a proposal, as a contributor does", async () => {
      mockEstablished.mockResolvedValueOnce(false);

      const result = await handler({} as never);

      expect(result.applied).toBe(false);
      expect(edgeWrite()).toBeUndefined();
      expect(revisionWrite()).toMatchObject({ status: "pending" });
    });

    it("leaves the relation as visible as it found it", async () => {
      stored["edges/e1"] = { ...stored["edges/e1"], published: false };
      await handler({} as never);

      // Correcting a draft must not publish it, and correcting a live relation
      // must not take it off the site.
      expect(edgeWrite()).toMatchObject({ published: false });
    });
  });

  it("refuses to move either end of the relation", async () => {
    currentUser = { uid: "admin-uid", admin: true };
    request({
      edge_id: "e1",
      name: "prezes zarządu",
      source: "anna",
      target: "pkp",
      type: "election",
    });
    await handler({} as never);

    // Not an error - zod strips them - but the relation must still join the two
    // it always did. Moving an end turns a wrong claim into a different claim.
    expect(edgeWrite()).toMatchObject({
      source: "jan",
      target: "orlen",
      type: "employed",
    });
  });

  it("writes nothing when the relation already says this", async () => {
    currentUser = { uid: "admin-uid", admin: true };
    request({ edge_id: "e1", name: "czlonek rady nadzorczej" });

    const result = await handler({} as never);

    expect(result).toMatchObject({ unchanged: true, revision_id: null });
    expect(mockCommit).not.toHaveBeenCalled();
  });

  describe("the outcome of a candidacy", () => {
    beforeEach(() => {
      currentUser = { uid: "admin-uid", admin: true };
      stored["edges/e1"] = {
        source: "jan",
        target: "krakow",
        type: "election",
        name: "kandydatura",
        position: "Senat",
        start_date: "2023-01-01",
        published: true,
        revision_id: { path: "revisions/old" },
      };
    });

    it("records a win", async () => {
      request({ edge_id: "e1", elected: true });
      await handler({} as never);

      expect(edgeWrite()).toMatchObject({ elected: true });
    });

    it("records when and why the mandate ended", async () => {
      const ending = {
        end_date: "2025-05-11",
        end_reason: "odwołanie w referendum",
      };
      request({ edge_id: "e1", ...ending });
      await handler({} as never);

      expect(edgeWrite()).toMatchObject(ending);
    });

    it("stores what somebody cleared of a mandate as cleared", async () => {
      // "" is what keeps the ingest from writing it back (`cleared` in
      // server/utils/edges.ts); a dropped key would read as nobody's answer.
      stored["edges/e1"] = {
        ...stored["edges/e1"],
        end_date: "2025-05-11",
        end_reason: "śmierć",
        seat_from: "2024-09-16",
      };
      const none = { end_date: "", end_reason: "", seat_from: "" };
      request({ edge_id: "e1", ...none });
      await handler({} as never);

      expect(edgeWrite()).toMatchObject(none);
    });

    it("takes a win back without recording a defeat", async () => {
      // An unticked box is "nobody said", not "lost" - see `elected` in
      // shared/api.ts. Storing `false` would read as a claim about a named
      // person that nobody made.
      stored["edges/e1"] = { ...stored["edges/e1"], elected: true };
      request({ edge_id: "e1", elected: false });
      await handler({} as never);

      const written = edgeWrite() as Record<string, unknown>;
      expect(written).toBeDefined();
      expect(written).not.toHaveProperty("elected");
    });

    it("shows the reviewer a contributor taking a win back", async () => {
      // The proposal carries no `elected` at all - null is dropped on the way
      // to Firestore - yet approving it, a `set`, deletes the stored win. The
      // queue has to say so, or the reviewer approves an empty-looking diff.
      currentUser = { uid: "reader-uid" };
      stored["edges/e1"] = { ...stored["edges/e1"], elected: true };
      request({ edge_id: "e1", elected: false });
      await handler({} as never);

      const proposed = revisionWrite()?.data as Record<string, unknown>;
      expect(proposed).not.toHaveProperty("elected");
      expect(
        revisionChanges(proposed, withoutInternalFields(stored["edges/e1"]!)),
      ).toEqual([
        { field: "elected", label: "wybrany", from: "tak", to: null },
      ]);
    });

    it("writes nothing for a box left unticked on a candidacy nobody marked", async () => {
      request({ edge_id: "e1", elected: false });

      const result = await handler({} as never);

      expect(result).toMatchObject({ unchanged: true, revision_id: null });
      expect(mockCommit).not.toHaveBeenCalled();
    });
  });

  describe("which election a candidacy was for", () => {
    beforeEach(() => {
      stored["edges/e1"] = {
        source: "jan",
        target: "dolnoslaskie",
        type: "election",
        name: "kandydatura",
        position: "Samorząd",
        start_date: "2024-01-01",
        published: true,
        revision_id: { path: "revisions/old" },
      };
      request({ edge_id: "e1", position: "Sejmik" });
    });

    it("waits for a reviewer, who is shown it under its own name", async () => {
      // „Samorząd” is all the pipeline keeps of a local election, so narrowing
      // it down is the correction this field exists for.
      await handler({} as never);

      const proposed = revisionWrite()?.data as Record<string, unknown>;
      expect(edgeWrite()).toBeUndefined();
      expect(revisionWrite()).toMatchObject({ status: "pending" });
      expect(
        revisionChanges(proposed, withoutInternalFields(stored["edges/e1"]!)),
      ).toEqual([
        {
          field: "position",
          label: "typ wyborów",
          from: "Samorząd",
          to: "Sejmik",
        },
      ]);
    });

    it("is written at once when an admin says it", async () => {
      currentUser = { uid: "admin-uid", admin: true };
      await handler({} as never);

      expect(edgeWrite()).toMatchObject({
        position: "Sejmik",
        // The rest of the candidacy rides along unchanged.
        start_date: "2024-01-01",
        published: true,
      });
    });

    it("refuses a kind the site does not have", async () => {
      request({ edge_id: "e1", position: "Rada osiedla" });
      await expect(handler({} as never)).rejects.toMatchObject({
        statusCode: 400,
      });
    });
  });

  it("rejects a date that is not a date", async () => {
    request({ edge_id: "e1", start_date: "styczeń 2019" });
    await expect(handler({} as never)).rejects.toMatchObject({
      statusCode: 400,
    });
  });

  it("404s on a relation that is not there", async () => {
    request({ edge_id: "nope" });
    await expect(handler({} as never)).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("refuses a relation that has been removed", async () => {
    stored["edges/e1"] = { ...stored["edges/e1"], deleted: true };
    await expect(handler({} as never)).rejects.toMatchObject({
      statusCode: 409,
    });
  });
});
