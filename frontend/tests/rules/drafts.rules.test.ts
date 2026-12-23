import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  where,
  type Firestore,
} from "firebase/firestore";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  clearDatabase,
  closeApps,
  denied,
  firestoreAs,
  loadRules,
  seed,
} from "./helpers";

/** What firestore.rules lets a browser read of the drafts.
 *
 * The routes keep drafts to signed in readers (server/utils/handlers.ts), but
 * every route goes through the admin SDK and the rules are the other door: on
 * 2026-10-01 a REST call with no token read any person node, published or not,
 * and listed every revision with its parties. Rules deploy on their own, by a
 * separate `firebase deploy`, so nothing else would notice them being wrong.
 *
 *   devns npm run test:rules
 */
let anonymous: Firestore;
let reader: Firestore;

beforeAll(async () => {
  await loadRules();
  anonymous = firestoreAs("anonymous");
  reader = firestoreAs({ uid: "reader" });
});

afterAll(closeApps);

beforeEach(async () => {
  await clearDatabase();
  await seed("nodes/published", {
    type: "person",
    name: "Anna Nowak",
    published: true,
  });
  await seed("nodes/draft", {
    type: "person",
    name: "Jan Kowalski",
    published: false,
    parties: ["Partia"],
  });
  await seed("nodes/merged", {
    type: "person",
    name: "Anna Nowak",
    published: true,
    deleted: true,
    merged_into: "published",
  });
  await seed("nodes/company", {
    type: "place",
    name: "Spółka S.A.",
    published: true,
  });
});

describe("nodes", () => {
  it("lets anybody read a published page", async () => {
    await expect(
      getDoc(doc(anonymous, "nodes/published")),
    ).resolves.toBeDefined();
    await expect(
      getDoc(doc(anonymous, "nodes/company")),
    ).resolves.toBeDefined();
  });

  it("does not let anybody read a draft, signed in or not", async () => {
    // Nothing in the app reads a node through the client SDK; the drafts a
    // signed in reader sees come from /api.
    await expect(getDoc(doc(anonymous, "nodes/draft"))).rejects.toMatchObject(
      denied,
    );
    await expect(getDoc(doc(reader, "nodes/draft"))).rejects.toMatchObject(
      denied,
    );
  });

  it("does not let anybody read a page merged away", async () => {
    await expect(getDoc(doc(anonymous, "nodes/merged"))).rejects.toMatchObject(
      denied,
    );
  });

  it("does not let anybody list the people", async () => {
    // A list is allowed only if every document it could return is, and most
    // people are drafts.
    await expect(
      getDocs(
        query(collection(anonymous, "nodes"), where("type", "==", "person")),
      ),
    ).rejects.toMatchObject(denied);
  });
});

describe("revisions", () => {
  beforeEach(async () => {
    await seed("revisions/rev-1", {
      node_id: "draft",
      data: { name: "Jan Kowalski", parties: ["Partia"] },
    });
  });

  it("are read by nobody through the client", async () => {
    await expect(
      getDoc(doc(anonymous, "revisions/rev-1")),
    ).rejects.toMatchObject(denied);
    await expect(getDoc(doc(reader, "revisions/rev-1"))).rejects.toMatchObject(
      denied,
    );
    await expect(
      getDocs(collection(anonymous, "revisions")),
    ).rejects.toMatchObject(denied);
  });
});

describe("notes", () => {
  beforeEach(async () => {
    await seed("notes/company_alice", {
      nodeId: "company",
      userUid: "alice",
      sources: [{ url: "https://example.com", text: "Zarząd spółki" }],
    });
    await seed("notes/draft_alice", {
      nodeId: "draft",
      userUid: "alice",
      sources: [{ url: "https://example.com", text: "Członek partii" }],
    });
    await seed("notes/published_reader", {
      nodeId: "published",
      userUid: "reader",
      sources: [],
    });
  });

  /** The query `useNotes` makes for a page. */
  const notesOn = (db: Firestore, nodeId: string) =>
    getDocs(query(collection(db, "notes"), where("nodeId", "==", nodeId)));

  it("lets anybody read the notes on a company", async () => {
    const snapshot = await notesOn(anonymous, "company");
    expect(snapshot.docs.map((note) => note.id)).toEqual(["company_alice"]);
  });

  it("keeps the notes on a person to signed in readers", async () => {
    await expect(notesOn(anonymous, "draft")).rejects.toMatchObject(denied);
    await expect(notesOn(anonymous, "published")).rejects.toMatchObject(denied);
    await expect(
      getDoc(doc(anonymous, "notes/draft_alice")),
    ).rejects.toMatchObject(denied);

    const snapshot = await notesOn(reader, "draft");
    expect(snapshot.docs.map((note) => note.id)).toEqual(["draft_alice"]);
  });

  it("still lets a reader list their own notes, on any page", async () => {
    // The profile's contributions count, which asks by author, not by page.
    const snapshot = await getDocs(
      query(collection(reader, "notes"), where("userUid", "==", "reader")),
    );
    expect(snapshot.docs.map((note) => note.id)).toEqual(["published_reader"]);
  });

  it("keeps a note whose page is gone from a logged out reader", async () => {
    await seed("notes/ghost_alice", { nodeId: "ghost", userUid: "alice" });
    await expect(notesOn(anonymous, "ghost")).rejects.toMatchObject(denied);
  });
});

describe("votes", () => {
  beforeEach(async () => {
    const vote = (userUid: string, target: Record<string, string>) => ({
      ...target,
      userUid,
      categoryVotes: { interesting: 1 },
    });
    await seed("votes/draft_alice", vote("alice", { nodeId: "draft" }));
    await seed("votes/draft_pipeline", vote("pipeline", { nodeId: "draft" }));
    await seed(
      "votes/published_reader",
      vote("reader", { nodeId: "published" }),
    );
    await seed("votes/fact_reader", vote("reader", { extractionId: "fact" }));
  });

  const votesOf = (db: Firestore, uid: string) =>
    getDocs(query(collection(db, "votes"), where("userUid", "==", uid)));

  it("lets a reader read their own, one not cast yet included", async () => {
    // `useVotes` listens to the reader's vote on the page before there is one.
    const cast = await getDoc(doc(reader, "votes/published_reader"));
    expect(cast.data()).toMatchObject({ categoryVotes: { interesting: 1 } });
    const notYet = await getDoc(doc(reader, "votes/draft_reader"));
    expect(notYet.exists()).toBe(false);

    // „Twój wkład” above the queue, and /ekstrakcje/kategoryzacja.
    const all = await votesOf(reader, "reader");
    expect(all.docs.map((vote) => vote.id).sort()).toEqual([
      "fact_reader",
      "published_reader",
    ]);
  });

  it("hands nobody else's to a reader, nor says whether there is one", async () => {
    for (const id of ["draft_alice", "draft_pipeline", "published_alice"]) {
      await expect(getDoc(doc(reader, "votes", id)), id).rejects.toMatchObject(
        denied,
      );
    }
    await expect(votesOf(reader, "alice")).rejects.toMatchObject(denied);
    await expect(votesOf(reader, "pipeline")).rejects.toMatchObject(denied);
    await expect(getDocs(collection(reader, "votes"))).rejects.toMatchObject(
      denied,
    );
    await expect(
      getDocs(
        query(collection(reader, "votes"), where("nodeId", "==", "draft")),
      ),
    ).rejects.toMatchObject(denied);
  });

  it("hands none to anybody signed out", async () => {
    await expect(getDocs(collection(anonymous, "votes"))).rejects.toMatchObject(
      denied,
    );
    await expect(votesOf(anonymous, "pipeline")).rejects.toMatchObject(denied);
    await expect(
      getDoc(doc(anonymous, "votes/draft_pipeline")),
    ).rejects.toMatchObject(denied);
  });

  it("lets the datascience group list a model's, which its upload replaces", async () => {
    // `RestVotes.scores` in data/pipelines/src/util/firestore.py.
    const scientist = firestoreAs({
      uid: "scientist",
      claims: { datascience: true },
    });
    const scores = await votesOf(scientist, "pipeline");
    expect(scores.docs.map((vote) => vote.id)).toEqual(["draft_pipeline"]);
  });
});
