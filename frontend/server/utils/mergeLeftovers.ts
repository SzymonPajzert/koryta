import type { Firestore, WriteBatch } from "firebase-admin/firestore";
import type { ExtractionFact, Note, NoteSource } from "../../shared/model";
import { asArray } from "../../shared/model";
import { normalizeUpdateTime } from "../../shared/revisions";

/**
 * What hangs on a page by its id and no relation carries: the notes people
 * wrote on it and the facts read about its person in articles. A merge moves
 * them onto the page that stays, which reads both by its own id, so left where
 * they were nobody would see them again.
 */

type Stored<T> = { id: string; data: T };

export type Leftovers = {
  notes: Stored<Note>[];
  facts: Stored<Pick<ExtractionFact, "personNodeId">>[];
};

export async function leftoversOn(
  db: Firestore,
  nodeId: string,
): Promise<Leftovers> {
  const [notes, facts] = await Promise.all([
    db.collection("notes").where("nodeId", "==", nodeId).get(),
    db.collection("extractions").where("personNodeId", "==", nodeId).get(),
  ]);
  return {
    notes: notes.docs.map((doc) => ({ id: doc.id, data: doc.data() as Note })),
    facts: facts.docs.map((doc) => ({
      id: doc.id,
      data: doc.data() as ExtractionFact,
    })),
  };
}

/** One entry of a note, by what its author wrote: a review leaves both. */
const entryKey = ({ url, note, kind }: NoteSource) =>
  JSON.stringify([url ?? "", note, kind ?? "source"]);

/** The author's note on the page that stays. There is one per author and page,
 * so where they wrote on both, the moved entries go after the ones there, and
 * the note is as old as the older of the two. An entry on both stays once, with
 * the review and the article page of either. */
export function joinedNote(
  moved: Note,
  there: Note | undefined,
  nodeId: string,
): Note {
  if (!there) return { ...moved, nodeId };
  const arriving = asArray(moved.sources);
  const twins = new Map(arriving.map((entry) => [entryKey(entry), entry]));
  const held = asArray(there.sources).map((entry) => ({
    ...twins.get(entryKey(entry)),
    ...entry,
  }));
  const known = new Set(held.map(entryKey));
  const added = arriving.filter((entry) => !known.has(entryKey(entry)));
  const [ours, theirs] = [moved, there].map(({ createdAt }) =>
    normalizeUpdateTime(createdAt),
  );
  const older = ours && (!theirs || ours < theirs);
  return {
    ...there,
    nodeId,
    ...(older ? { createdAt: moved.createdAt } : {}),
    sources: [...held, ...added],
  };
}

/** Moves them, in batches `newBatch` hands out and `commit` writes. The notes
 * first: they are the ones nothing can make again. */
export async function carryLeftovers(
  db: Firestore,
  { notes, facts }: Leftovers,
  survivor: { id: string; name: string },
  newBatch: () => {
    batch: Pick<WriteBatch, "set" | "update" | "delete">;
    commit: () => Promise<unknown>;
  },
): Promise<void> {
  /** Under the 500 writes a commit takes, two of them a note's. */
  const MOST = 200;
  const writes: ((
    batch: Pick<WriteBatch, "set" | "update" | "delete">,
  ) => void)[] = [];
  const joined = new Map<string, Note>();
  for (const { id, data } of notes) {
    const to = db.collection("notes").doc(`${survivor.id}_${data.userUid}`);
    const there =
      joined.get(to.id) ?? ((await to.get()).data() as Note | undefined);
    const note = joinedNote(data, there, survivor.id);
    joined.set(to.id, note);
    writes.push((batch) => {
      batch.set(to, note);
      // A note already at the id it moves to only changes its page.
      if (id !== to.id) batch.delete(db.collection("notes").doc(id));
    });
  }
  for (const { id } of facts) {
    writes.push((batch) =>
      batch.update(db.collection("extractions").doc(id), {
        personNodeId: survivor.id,
        personNodeName: survivor.name,
      }),
    );
  }
  for (let i = 0; i < writes.length; i += MOST) {
    const { batch, commit } = newBatch();
    for (const write of writes.slice(i, i + MOST)) write(batch);
    await commit();
  }
}
