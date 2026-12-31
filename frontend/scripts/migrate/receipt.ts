import {
  FieldValue,
  Timestamp,
  type DocumentReference,
  type Firestore,
  type WriteBatch,
} from "firebase-admin/firestore";
import { z } from "zod";
import { edgesTouching } from "../../server/utils/merge";
import { sameStoredValue } from "../../server/utils/revisions";
import {
  asArray,
  pageIsPublic,
  revisionCollection,
  type Note,
  type Revision,
} from "../../shared/model";
import { sameParties } from "../../shared/pageParties";

/**
 * What a migration keeps of its commits, so that each can be put back
 * (`recording`, `undoing`), and the database it makes them in on a dry run
 * (`rehearsal`), which none of them leaves.
 */

type Fields = Record<string, unknown>;

/** Only the fields a commit changes, by name, a counter in `stats` by its own;
 * null where there is no document. A field one side lacks was not there. */
const fieldsSchema = z.record(z.string(), z.unknown()).nullable();

const documentSchema = z.object({
  path: z.string(),
  /** What goes back with it or not at all: the page or relation a revision is
   * about, or the author of a note that moves between two pages. */
  of: z.string().optional(),
  before: fieldsSchema,
  after: fieldsSchema,
});

export const commitSchema = z.object({
  page: z.string(),
  name: z.string(),
  documents: z.array(documentSchema),
});

type DocumentChange = z.infer<typeof documentSchema>;
export type CommitReceipt = z.infer<typeof commitSchema>;

/** How many party lists set by hand (`partiesSource`) a commit changes, and
 * how many putting it back would: a list the commit pins is one of those. */
export type PinnedLists = { changed: number; undoing: number };

/** Kept up by the site's own triggers and sweeps, which may have written them
 * since: put back only where nothing has. */
const KEPT_BY_THE_SITE = new Set([
  "stats",
  "votes",
  "revisions",
  "nameChunksLower",
  "content_changed_at",
]);

const keptByTheSite = (name: string) =>
  KEPT_BY_THE_SITE.has(name.split(".")[0]!);

/** A document's fields as `update` leaves them. */
function updated(stored: Fields, changes: Fields): Fields {
  const now = new Map(Object.entries(stored));
  for (const [path, value] of Object.entries(changes)) {
    const [field, ...inner] = path.split(".") as [string, ...string[]];
    const held = now.get(field);
    if (inner.length > 0) {
      const nested = { [inner.join(".")]: value };
      now.set(field, updated((held ?? {}) as Fields, nested));
    } else if (value === FieldValue.delete()) {
      now.delete(field);
    } else if (value instanceof FieldValue) {
      // `removeEdgeInBatch` takes one relation off a fact's list, and nothing
      // here writes another transform.
      const left = asArray(held as unknown[]).filter(
        (item) => !value.isEqual(FieldValue.arrayRemove(item)),
      );
      now.set(field, left);
    } else {
      now.set(field, value);
    }
  }
  return Object.fromEntries(now);
}

function byField(data: Fields): Fields {
  const { stats, ...fields } = data;
  const counters = Object.entries((stats ?? {}) as Fields);
  return {
    ...fields,
    ...Object.fromEntries(counters.map(([key, n]) => [`stats.${key}`, n])),
  };
}

function encoded(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(encoded);
  if (value instanceof Timestamp) {
    return { $time: [value.seconds, value.nanoseconds] };
  }
  const { path, get } = value as Partial<DocumentReference>;
  if (typeof path === "string" && typeof get === "function") {
    return { $ref: path };
  }
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error(`A receipt has no way to hold a ${value.constructor.name}`);
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, encoded(inner)]),
  );
}

function decoded(db: Firestore, value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((item) => decoded(db, item));
  const { $time, $ref } = value as { $time?: [number, number]; $ref?: string };
  if ($time) return new Timestamp(...$time);
  if ($ref) return documentAt(db, $ref);
  return Object.fromEntries(
    Object.entries(value).map(([key, inner]) => [key, decoded(db, inner)]),
  );
}

function documentAt(db: Firestore, path: string): DocumentReference {
  const [collection, id] = path.split("/") as [string, string];
  return db.collection(collection).doc(id);
}

type Write = (stored: Fields | undefined) => Fields | undefined;

/** A field a commit writes has been changed since its step read it. */
export class ChangedMeanwhile extends Error {}

/** A batch that knows what it holds. `batch` goes to the shared server code,
 * `after` is a document as the writes so far leave it, and `commit` hands its
 * receipt to `save` before anything is written. */
export type Recording = {
  batch: WriteBatch;
  size: () => number;
  after: <T extends object | undefined>(ref: DocumentReference, stored: T) => T;
  commit: (
    label: { page: string; name: string },
    save: (receipt: CommitReceipt) => void,
  ) => Promise<PinnedLists>;
};

export function recording(db: Firestore): Recording {
  const batch = db.batch();
  const touched = new Map<string, { ref: DocumentReference; all: Write[] }>();
  /** The documents as the step read them, by what it asked of `after`. */
  const read = new Map<string, Fields>();
  let size = 0;
  const note = (ref: DocumentReference, write: Write) => {
    size++;
    const { all } = touched.get(ref.path) ?? { all: [] };
    touched.set(ref.path, { ref, all: [...all, write] });
  };
  const written = (path: string, stored: Fields | undefined) =>
    (touched.get(path)?.all ?? []).reduce((now, write) => write(now), stored);

  const recorder = {
    set: (ref: DocumentReference, data: Fields) => {
      note(ref, () => data);
      batch.set(ref, data);
    },
    update: (ref: DocumentReference, data: Fields) => {
      note(ref, (stored) => updated(stored ?? {}, data));
      batch.update(ref, data);
    },
    delete: (ref: DocumentReference) => {
      note(ref, () => undefined);
      batch.delete(ref);
    },
  };

  return {
    batch: recorder as unknown as WriteBatch,
    size: () => size,
    after: <T extends object | undefined>(
      { path }: DocumentReference,
      stored: T,
    ) => {
      if (stored && !read.has(path)) read.set(path, stored as Fields);
      return written(path, stored as Fields | undefined) as T;
    },
    commit: async (label, save) => {
      const pinned: PinnedLists = { changed: 0, undoing: 0 };
      const documents = await Promise.all(
        [...touched].map(async ([path, { ref }]) => {
          const stored = (await ref.get()).data();
          const now = written(path, stored);
          if (stored && now && !sameParties(listOf(stored), listOf(now))) {
            if (stored.partiesSource === "manual") pinned.changed++;
            if (now.partiesSource === "manual") pinned.undoing++;
          }
          const change = changeOf(path, stored, now);
          const [was, is] = [read.get(path), stored].map((data) =>
            byField(data ?? {}),
          );
          const over = Object.keys({ ...change.before, ...change.after }).find(
            (name) =>
              !keptByTheSite(name) && !sameStoredValue(was![name], is![name]),
          );
          if (read.has(path) && over) {
            throw new ChangedMeanwhile(`${path}: ${over} changed just now`);
          }
          return change;
        }),
      );
      save({ ...label, documents });
      await batch.commit();
      return pinned;
    },
  };
}

const listOf = (data: Fields) => asArray(data.parties as string[] | undefined);

function changeOf(
  path: string,
  stored: Fields | undefined,
  now: Fields | undefined,
): DocumentChange {
  const [was, is] = [byField(stored ?? {}), byField(now ?? {})];
  const only = (side: Fields | undefined, own: Fields) =>
    side
      ? Object.fromEntries(
          Object.entries(own)
            .filter(([name]) => !sameStoredValue(was[name], is[name]))
            .map(([name, value]) => [name, encoded(value)]),
        )
      : null;
  const revised = (now ?? stored ?? {}) as Partial<Revision & Note>;
  const about = revised.node_id ?? revised.nodeId;
  return {
    path,
    ...(path.startsWith("revisions/") && about
      ? { of: `${revisionCollection(revised)}/${about}` }
      : {}),
    ...(path.startsWith("notes/") ? { of: `notes/${revised.userUid}` } : {}),
    before: only(stored, was),
    after: only(now, is),
  };
}

/** The commit that puts one of a receipt back, and what is left out of it.
 *
 * A page or a relation goes back with its revisions, all of them or none, so
 * that it never points at one saying something else: a revision the commit
 * wrote is deleted, one it approved gets its earlier verdict. Left alone is
 * what says anything but what the commit wrote. An audit row goes with the
 * revision it names, and a take-down's with what it took down: the night's
 * checks (test_audit.py) allow no row that names a revision that is gone, and
 * nothing public whose last row is a take-down. The others stay.
 *
 * A merge goes back whole or not at all, and while it stands so does what was
 * done before to the page that went: its runs would come back on either page.
 */
export async function undoing(
  db: Firestore,
  { page, documents }: CommitReceipt,
): Promise<{
  work: Recording;
  back: number;
  already: number;
  kept: { path: string; why: string }[];
}> {
  const work = recording(db);
  const node = `nodes/${page}`;
  const leave = (why: string) => ({
    work: recording(db),
    back: 0,
    already: 0,
    kept: [{ path: node, why }],
  });
  const merge = documents.some(({ after }) => after?.merged_into);
  if (!merge && (await documentAt(db, node).get()).data()?.merged_into) {
    return leave("still merged into another page");
  }
  const groups = new Map<string, DocumentChange[]>();
  const made = new Set(
    documents
      .filter(({ path, before }) => !before && path.startsWith("revisions/"))
      .map(({ path }) => path.slice("revisions/".length)),
  );
  for (const change of documents) {
    const log = change.path.startsWith("audit/") ? change.after : null;
    const down = log?.action === "unpublish";
    if (log && !down && !made.has(String(log.revision_id))) continue;
    const path = log
      ? `${String(log.collection)}/${String(log.target_id)}`
      : (change.of ?? change.path);
    groups.set(path, [...(groups.get(path) ?? []), change]);
  }

  const back: string[] = [];
  let already = 0;
  const kept: { path: string; why: string }[] = [];
  for (const [path, changes] of groups) {
    const each = await Promise.all(
      changes.map(async ({ path: own, before, after }) => {
        const ref = documentAt(db, own);
        const stored = (await ref.get()).data();
        const fields = (side: Fields | null) =>
          side && (decoded(db, side) as Fields);
        return {
          ref,
          now: stored && byField(stored),
          before: fields(before),
          after: fields(after),
        };
      }),
    );
    if (!each.every((change) => says(change, change.after))) {
      if (each.every((change) => says(change, change.before))) already++;
      else kept.push({ path, why: "changed since" });
      continue;
    }
    const made = changes.some((own) => own.path === path && !own.before);
    if (made && (await hasOtherRelations(db, path, documents))) {
      kept.push({ path, why: "made by the run, and has relations since" });
      continue;
    }
    for (const change of each) putBack(work.batch, change);
    back.push(path);
  }
  if (merge && kept.length > 0) {
    const { path, why } = kept[0]!;
    return leave(`a merge goes back whole, and ${path} ${why}`);
  }
  await hideStranded(db, work, back);
  return { work, back: back.length, already, kept };
}

/** Leaves no relation live that goes back to a page nobody can open: one of
 * its two may have been hidden since, or stay hidden (/api/edges/publish
 * refuses such a relation). */
async function hideStranded(
  db: Firestore,
  work: Recording,
  paths: readonly string[],
): Promise<void> {
  const left = async (path: string) => {
    const ref = documentAt(db, path);
    return work.after(ref, (await ref.get()).data());
  };
  for (const path of paths) {
    if (!path.startsWith("edges/")) continue;
    const edge = await left(path);
    if (!edge || !pageIsPublic(edge)) continue;
    const ends = await Promise.all(
      [edge.source, edge.target].map((id) => left(`nodes/${id}`)),
    );
    if (ends.every((end) => !end || pageIsPublic(end))) continue;
    work.batch.update(documentAt(db, path), { published: false });
  }
}

type Standing = {
  ref: DocumentReference;
  now: Fields | undefined;
  before: Fields | null;
  after: Fields | null;
};

/** Whether the document is what `side` of its change says. */
function says({ now, before, after }: Standing, side: Fields | null): boolean {
  if (!now || !side) return !now && !side;
  return Object.keys({ ...before, ...after }).every(
    (name) => keptByTheSite(name) || sameStoredValue(now[name], side[name]),
  );
}

function putBack(batch: WriteBatch, { ref, now, before, after }: Standing) {
  if (!before) {
    batch.delete(ref);
  } else if (!after || !now) {
    batch.set(ref, updated({}, before));
  } else {
    const names = Object.keys({ ...before, ...after }).filter(
      (name) => !keptByTheSite(name) || sameStoredValue(now[name], after[name]),
    );
    const fields = names.map((name) => [
      name,
      name in before ? before[name] : FieldValue.delete(),
    ]);
    if (fields.length > 0) batch.update(ref, Object.fromEntries(fields));
  }
}

/** Whether a page the commit made has a relation the commit did not make. */
async function hasOtherRelations(
  db: Firestore,
  path: string,
  documents: readonly DocumentChange[],
): Promise<boolean> {
  const [collection, id] = path.split("/") as [string, string];
  if (collection !== "nodes") return false;
  const own = new Set(documents.map((change) => change.path));
  const relations = await edgesTouching(db, id);
  return relations.some((edge) => !own.has(`edges/${edge.id}`));
}

const FILTERS: Record<string, (held: unknown, value: unknown) => boolean> = {
  "==": (held, value) => held === value,
  in: (held, value) => (value as unknown[]).includes(held),
  "array-contains": (held, value) =>
    Array.isArray(held) && held.includes(value),
};

type Query = Pick<FirebaseFirestore.Query, "where" | "get">;

/** The database as it would be after the commits made in it, none of which
 * reaches `db`, so that a dry run of steps that follow on from each other says
 * what the run will do. It answers the reads the migrations here make. */
export function rehearsal(db: Firestore): Firestore {
  const here = new Map<string, Fields | undefined>();

  const refTo = (collection: string, id?: string): DocumentReference => {
    const ref = id
      ? db.collection(collection).doc(id)
      : db.collection(collection).doc();
    const stored = () => db.collection(collection).doc(ref.id).get();
    return Object.assign(ref, {
      get: async () =>
        snapshot(
          ref,
          here.has(ref.path) ? here.get(ref.path) : (await stored()).data(),
        ),
    });
  };
  const snapshot = (ref: DocumentReference, data: Fields | undefined) => ({
    id: ref.id,
    ref,
    exists: data !== undefined,
    data: () => data && { ...data },
  });

  const query = (
    collection: string,
    base: Query,
    filters: readonly ((data: Fields) => boolean)[],
  ) => ({
    where: (field: string, op: string, value: unknown) =>
      query(
        collection,
        base.where(field, op as FirebaseFirestore.WhereFilterOp, value),
        [...filters, (data) => FILTERS[op]!(data[field], value)],
      ),
    get: async () => {
      const stored = await base.get();
      const found = new Map<string, Fields>(
        stored.docs.map((doc) => [`${collection}/${doc.id}`, doc.data()]),
      );
      for (const [path, data] of here) {
        if (!path.startsWith(`${collection}/`)) continue;
        if (data && filters.every((fits) => fits(data))) found.set(path, data);
        else found.delete(path);
      }
      const docs = [...found].map(([path, data]) =>
        snapshot(refTo(collection, path.split("/")[1]!), data),
      );
      return { docs };
    },
  });

  const batch = () => {
    const writes: (() => unknown)[] = [];
    return {
      set: (ref: DocumentReference, data: Fields) =>
        writes.push(() => here.set(ref.path, data)),
      update: (ref: DocumentReference, data: Fields) =>
        writes.push(async () => {
          const stored = (await ref.get()).data()!;
          here.set(ref.path, updated(stored, data));
        }),
      delete: (ref: DocumentReference) =>
        writes.push(() => here.set(ref.path, undefined)),
      commit: async () => {
        for (const write of writes) await write();
      },
    };
  };

  return {
    collection: (name: string) => ({
      ...query(name, db.collection(name), []),
      doc: (id?: string) => refTo(name, id),
    }),
    getAll: (...refs: DocumentReference[]) =>
      Promise.all(refs.map((ref) => ref.get())),
    batch,
  } as unknown as Firestore;
}
