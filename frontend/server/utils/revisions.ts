import { createHash } from "node:crypto";
import type {
  Firestore,
  DocumentReference,
  WriteBatch,
} from "firebase-admin/firestore";
import type { Edge, Node, Revision } from "~~/shared/model";
import {
  pageIsPublic,
  revisionCollection,
  revisionIsPending,
} from "../../shared/model";
import { latestPublishableRevision } from "../../shared/revisions";
import {
  erasedFields,
  type RevisionChange,
} from "../../shared/revisionChanges";
import { recordAudit } from "./audit";
import { FieldValue, Timestamp } from "firebase-admin/firestore";

export interface BatchResult {
  revisionRef: DocumentReference;
  targetRef: DocumentReference;
}

/** Puts a value into the shape Firestore will accept.
 *
 * Two things are not storable: `undefined`, anywhere, and an array whose
 * element is itself an array — Firestore has no array-of-arrays. Null and
 * undefined are dropped; a directly nested array becomes a map keyed by index,
 * which is the only shape left that keeps the order.
 *
 * A *top-level* array field is left as an array, and that distinction matters:
 * `parties`, `activity` and `categories` are queried with `array-contains`,
 * which matches nothing against a map and does not raise, so rewriting them
 * makes the node vanish from the filter rather than fail loudly. Until
 * 2026-07-28 this function rewrote every array it saw, which is how 461 people
 * ended up unreachable by any party filter — see
 * `scripts/migrate/unwrap-array-fields.ts`, which repairs the ones already
 * written, and `data/pipelines/src/tests/pipelines/test_invariants.py`.
 */
export function sanitizeFirestoreData<T>(
  data: Record<string, unknown> | T,
): Record<string, unknown> | T;
export function sanitizeFirestoreData<T>(
  data: Record<string, unknown> | T | undefined | null,
): Record<string, unknown> | T | undefined {
  return sanitizeValue(data, false) as Record<string, unknown> | T | undefined;
}

/** @param insideArray whether `value` is an element of an array, in which case
 * an array of its own has nowhere to go and has to become a map. */
function sanitizeValue(value: unknown, insideArray: boolean): unknown {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "object") return value;

  // Firestore's own value types - Timestamp, DocumentReference, GeoPoint,
  // FieldValue, Buffer - are objects, but they are values rather than maps, and
  // the generic branch below would take one apart into its private fields: a
  // `Timestamp` became `{_seconds, _nanoseconds}`, which is a map as far as
  // Firestore is concerned. Maps sort *after* every timestamp, so an article
  // dated that way pinned itself above every properly dated one on /zrodla's
  // `orderBy("publishedDate", "desc")`, read back undated wherever `toDate` is
  // called, and looked "already dated" to backfill-article-dates.ts forever.
  // Every article node written through `ensureArticleNode` was one of these.
  //
  // Told apart by prototype rather than by `instanceof` against the imported
  // classes. Data destined for Firestore is plain objects all the way down - it
  // comes from `doc.data()`, from a zod parse, from ld+json - so a custom
  // prototype is the thing that marks a value type, and testing for it needs no
  // list to keep in step with the SDK. It also keeps this working under a test
  // that mocks the module, where `Timestamp` is not a constructor at all.
  // Arrays are checked first: one has a prototype of its own and would
  // otherwise be handed back whole, unsanitized.
  if (Array.isArray(value)) {
    // Elements that sanitize away leave no hole: Firestore rejects an
    // `undefined` element outright, and the previous implementation dropped
    // them too, by way of the map it built.
    const items = value
      .map((item) => sanitizeValue(item, true))
      .filter((item) => item !== undefined);
    if (!insideArray) return items;
    return Object.fromEntries(
      items.map((item, index) => [String(index), item]),
    );
  }

  if (!isPlainObject(value)) return value;

  // The fields of an object are not array elements, however deeply that object
  // is nested — only an array directly inside an array is a problem.
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, val]) => [key, sanitizeValue(val, false)])
      .filter(([, val]) => val !== undefined),
  );
}

/** Whether a value is a map to descend into, as opposed to a value to keep.
 *
 * `Object.create(null)` counts: `doc.data()` never returns one, but a caller
 * building a payload with it means a bag of fields, not a value type. */
function isPlainObject(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

/** Computed or bookkeeping fields that belong to the node, not to a revision.
 * They are regenerated (search chunks, stats) or managed elsewhere (revision
 * pointers, votes), so copying them into revision data would freeze a stale
 * snapshot. */
export const INTERNAL_FIELDS = new Set([
  "stats",
  "revision_id",
  "published",
  "revisions",
  "votes",
  "id",
  "deleted",
  "delete_reason",
  "visibility",
  "merged_into", // where a duplicate page's readers are sent, see utils/merge
  "needs_split", // an admin's note that the page is two people, see nodes/split
  "nameChunksLower", // used for search indexing
  // When the page last visibly changed, see shared/lastmod.ts. Stamped by the
  // write rather than stated by a revision, so leaving it out would carry it
  // into every revision's `data` through `withoutInternalFields` - and from
  // there back onto the node whenever an old revision was re-approved,
  // restoring a stale date over the live one.
  "content_changed_at",
]);

/** The existing node's fields, to layer a partial update on top of.
 *
 * A revision is a complete snapshot, so anything missing from it is dropped
 * from the node. Callers that only know some of the fields - the ingest
 * endpoints, which carry whatever the scrapers found - must start from what is
 * already stored, or an update of one field silently erases the rest.
 */
export async function baseNodeFields(
  nodeRef: DocumentReference,
): Promise<Record<string, unknown>> {
  const snapshot = await nodeRef.get();
  if (!snapshot.exists) return {};
  return withoutInternalFields(snapshot.data() ?? {});
}

/** The same layering base as `baseNodeFields`, for a document already read.
 *
 * Dropping `revision_id` in particular is what keeps a proposal honest: a
 * revision is a statement of what the document should say, and carrying the
 * pointer to the revision it currently says it by would freeze a stale answer
 * into it. Whether the change publishes is decided at write time, not copied
 * in from the past.
 */
export function withoutInternalFields(
  data: Record<string, unknown>,
): Record<string, unknown> {
  const base: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (!INTERNAL_FIELDS.has(key)) {
      base[key] = value;
    }
  }
  return base;
}

/** The half of a stored document that `withoutInternalFields` leaves behind.
 *
 * The two partition it: a revision describes the data, and this is everything
 * else the document owns - the counters the triggers maintain, the votes,
 * whether the page is live, whether it has been removed. None of it is in any
 * revision, and what a revision does not say is taken off its target, so a
 * write that does not put this back does not leave those fields alone: it
 * deletes them.
 *
 * `stats` is the one that hurts. `/api/nodes` filters every listing on
 * `stats.isApproved == true`, and a Firestore equality filter does not match a
 * document that lacks the field at all - so a re-ingested person kept their
 * page, kept their visibility, and disappeared from every list that led to it.
 * The trigger in `functions/src/nodes.ts` only rewrites `stats.isApproved` when
 * visibility *changes*, so once visibility is carried across correctly it stops
 * covering for this.
 */
export function nodeOwnedFields(
  data: Record<string, unknown>,
): Record<string, unknown> {
  const owned: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(data)) {
    if (INTERNAL_FIELDS.has(key)) {
      owned[key] = value;
    }
  }
  return owned;
}

/** The pages a relation joins once a revision saying `data` is approved over
 * it: the ones it joins now.
 *
 * A revision is about what a relation says. Which pages it joins can change
 * without one - a merge and a split re-point it in place - and the revisions
 * filed before that go on naming the page it left.
 */
export function relationEnds(
  stored: Record<string, unknown>,
  data: unknown,
): Partial<Pick<Edge, "source" | "target">> {
  const stated = (data ?? {}) as Record<string, unknown>;
  const ends: Partial<Pick<Edge, "source" | "target">> = {};
  for (const end of ["source", "target"] as const) {
    const node = stored[end] ?? stated[end];
    if (typeof node === "string") ends[end] = node;
  }
  return ends;
}

/** Refuses to take away a relation that joins other pages now than when its
 * removal was proposed: a split or a merge re-points one in place. */
function assertRemovalMeansThisRelation(
  stored: Record<string, unknown>,
  removal: Record<string, unknown>,
) {
  for (const end of ["source", "target"]) {
    if (!stored[end] || !removal[end] || stored[end] === removal[end]) continue;
    throw createError({
      statusCode: 409,
      message: "Powiązanie łączy dziś inne strony niż wtedy, gdy to zgłoszono.",
    });
  }
}

/** The sources `revision` takes off, of the ones its relation rests on now.
 * Undefined for a proposal that is not about taking sources off. */
export function sourcesTakenOff(
  revision: Partial<Revision>,
  stored: Record<string, unknown>,
): string[] | undefined {
  if (!revision.sources_off) return undefined;
  const now = Array.isArray(stored.references) ? stored.references : [];
  return revision.sources_off.filter((source) => now.includes(source));
}

/** What a relation says once those sources are off it. */
function withoutSources(stored: Record<string, unknown>, off: string[]) {
  const said = withoutInternalFields(stored);
  if (off.length === 0) return said;
  const now = said.references as string[];
  return { ...said, references: now.filter((ref) => !off.includes(ref)) };
}

/** The counters a node has to carry before anything can find it, for a node
 * whose counters nothing has computed yet.
 *
 * `/api/stats/computeNodes` is what really works these out, and it writes them
 * for every node - but it is an admin endpoint somebody runs by hand, so
 * between two runs every node created in between carries no `stats` at all.

 * Only fields that are missing are filled in. A real count computed by
 * `computeNodes`, or one carried across from the stored document, always wins:
 * zero here means "nobody has counted yet", never "counted, and it is none".
 */
export function withSeededNodeStats(
  targetData: Record<string, unknown>,
): Record<string, unknown> {
  const stats = {
    ...((targetData.stats as Record<string, unknown> | undefined) ?? {}),
  };
  if (stats.nodeGroupSize === undefined) stats.nodeGroupSize = 0;
  if (stats.isApproved === undefined)
    stats.isApproved = pageIsPublic(targetData);
  // People only, because an extracted fact is matched to a person node and to
  // nothing else. /eksploruj/tabela orders by this one, and an `orderBy` drops
  // a document that lacks the field instead of sorting it last - so a person
  // ingested between two `computeNodes` runs would not be low down that table,
  // they would be absent from it.
  if (targetData.type === "person" && stats.factsCount === undefined) {
    stats.factsCount = 0;
  }
  return { ...targetData, stats };
}

export interface RevisionWriteOptions {
  /** Written by a pipeline rather than by a person. */
  automatic?: boolean;
  /** Approve the revision as it is written, and point the target at it. */
  approve?: boolean;
  /** The document being overwritten, where the caller is updating one that
   * already exists rather than creating it. Everything the document owns rather
   * than states is taken from here - see `nodeOwnedFields`, and note that this
   * includes its current visibility, so an update that says nothing about
   * `published` leaves it alone rather than deleting it. */
  stored?: Record<string, unknown>;
  /** Visibility, where the caller decides it rather than carrying the stored
   * document's: a document being created has none to carry, and a caller
   * publishing or hiding one is making exactly this decision. */
  published?: boolean;
  /** Write only what this changes of `stored`, and leave the rest of the
   * document as it has become since it was read. A whole document read before
   * a page went up and written after it takes the page down again, or leaves it
   * out of the listings until the next recount: `onNodeWritten`
   * (functions/src/nodes.ts) sets `stats.isApproved` only when a page goes up
   * or down.
   *
   * `stored` is the whole document then. A field withheld from it, as a caller
   * does to take `deleted` off, would stay. */
  onlyChanges?: boolean;
}

/** Whether a value is one of Firestore's own, which says itself what it equals. */
function comparesItself(
  value: object,
): value is { isEqual: (other: unknown) => boolean } {
  return typeof (value as { isEqual?: unknown }).isEqual === "function";
}

/** Value equality for what a Firestore document holds.
 *
 * `JSON.stringify` will not do. Property order there follows insertion, and a
 * revision is assembled by spreading a payload over the stored document, so a
 * field the payload merely restates moves to the end and every comparison would
 * report a change. Firestore's own values - `Timestamp`, `DocumentReference`,
 * `GeoPoint` - are class instances that compare by identity and carry an
 * `isEqual` of their own, which is used where both sides have one: a
 * `Timestamp` stringifies to a shape that happens to work, and a
 * `DocumentReference` to one deep enough that stringifying it throws.
 */
export function sameStoredValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === null || b === null) return false;
  if (typeof a !== "object" || typeof b !== "object") return false;

  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b)) return false;
    return (
      a.length === b.length && a.every((item, i) => sameStoredValue(item, b[i]))
    );
  }

  // A map that holds a time's fields is not that time, whichever side it is on:
  // Firestore sorts the two apart.
  if (comparesItself(a) || comparesItself(b)) {
    return comparesItself(a) && comparesItself(b) && a.isEqual(b) === true;
  }

  const left = a as Record<string, unknown>;
  const right = b as Record<string, unknown>;
  const keys = Object.keys(left);
  if (keys.length !== Object.keys(right).length) return false;
  return keys.every(
    (key) =>
      Object.hasOwn(right, key) && sameStoredValue(left[key], right[key]),
  );
}

/** Whether a stored document says exactly what a revision says.
 *
 * The question to ask before calling a revision the one a document is shown
 * by - before its `revision_id` points there, or it is marked approved on the
 * strength of the document. A revision `createRevisionTransaction` wrote
 * passes: the document is its data plus the fields the document owns, which
 * `withoutInternalFields` takes off again. A proposal does not until somebody
 * applies it, because `proposeRevisionTransaction` leaves the document alone,
 * so the committee or the correction it carries is exactly what the document
 * lacks.
 *
 * Equal, rather than "every field the revision states is on the document",
 * because a proposal can take a field away: a contributor unticking a win
 * files a revision with no `elected` at all, which every field of a candidacy
 * still carrying `elected: true` would agree with. The price is 167 draft
 * edges on the 10-09 export whose `update_time` and `update_user` an old edit
 * path stamped straight onto the edge: none of their revisions states those,
 * so none is held, and publishing one leaves it pointing at no revision, which
 * is how an edge written before revisions has always been published.
 */
export function holdsRevision(
  stored: Record<string, unknown>,
  data: unknown,
): boolean {
  return sameStoredValue(
    withoutInternalFields((data ?? {}) as Record<string, unknown>),
    withoutInternalFields(stored),
  );
}

/** The document a revision write leaves behind, bar the pointer to the revision
 * itself.
 *
 * The target document is fully replaced, so everything it owns and no revision
 * carries has to be written back with it. Passing `stored` is what does that; a
 * caller creating a document has nothing to carry, and one updating an existing
 * document that leaves it out is asking for every counter, vote and flag on
 * that document to be deleted.
 *
 * The document's own state is layered *over* the revision, not under it: it
 * owns those fields, so a revision that happens to carry one - an old one
 * written before they were stripped out - does not get to restore a stale count
 * over the live one. A field absent from `stored` is not overridden, so a
 * revision that legitimately states one (a removal states `deleted`) still
 * applies to a document that has none.
 *
 * Shared with `revisionChangesNothing`, which decides whether the write is
 * worth making at all by comparing this against the document already there, so
 * the two cannot come to different conclusions about what the write would do.
 *
 * `data` is expected to be sanitised already - `createRevisionTransaction` has
 * to sanitise it for the revision anyway, and doing it twice is wasted work.
 */
function revisionTargetData(
  targetRef: DocumentReference,
  data: Record<string, unknown>,
  options: RevisionWriteOptions,
): Record<string, unknown> {
  const targetData: Record<string, unknown> = {
    ...data,
    ...nodeOwnedFields(options.stored ?? {}),
  };
  if (options.published !== undefined) {
    targetData.published = options.published;
  }
  return targetRef.parent.id === "edges"
    ? targetData
    : withSeededNodeStats(targetData);
}

/** Whether writing `data` to `targetRef` would leave it exactly as it is.
 *
 * A revision is a complete snapshot, and the ingest endpoints build one by
 * layering whatever the scrapers found over what is stored - so a payload that
 * has learned nothing since the last run yields a revision identical to the one
 * the document already carries. Written anyway it costs a revision document, a
 * rewrite of the node and every trigger that rewrite fires, on every run.
 * `CompaniesPayloads` re-submits every company already on the site, so that is
 * a few thousand revisions a run, and the history of an untouched company fills
 * up with restatements of itself.
 *
 * The comparison is against the *document*, not against the approved revision
 * it was made from: the document is that revision materialised, and it is what
 * the site actually shows. Where somebody has written a node's fields directly
 * - a migration script does - its `revision_id` points at a revision that no
 * longer matches it, and skipping here leaves that pointer stale rather than
 * refreshing it. The alternative is reading the approved revision of every
 * company in the payload to find the handful where the two differ.
 *
 * False whenever anything at all would change, bookkeeping included: a document
 * with no `revision_id` for an approval to leave in place, a visibility the
 * caller is deciding differently, or counters `withSeededNodeStats` would fill
 * in are each a reason to go ahead and write.
 */
export function revisionChangesNothing(
  targetRef: DocumentReference,
  data: Record<string, unknown> | Node | Edge,
  options: RevisionWriteOptions = {},
): boolean {
  const { approve = false, stored } = options;
  // Nothing is stored, so the write is what creates the document.
  if (!stored) return false;
  // Approving is also what gives a document an approved revision to point at,
  // and one that has none needs writing even where it already says the right
  // thing.
  if (approve && stored.revision_id === undefined) return false;

  const next = revisionTargetData(
    targetRef,
    sanitizeFirestoreData(data) as Record<string, unknown>,
    options,
  );
  return sameStoredValue(next, stored);
}

/** A document's fields as `update` names them. The counters come one by one,
 * since others set them one at a time. */
function fieldsByPath({ stats, ...fields }: Record<string, unknown>) {
  const byPath = new Map(Object.entries(fields));
  for (const [name, count] of Object.entries(stats ?? {})) {
    byPath.set(`stats.${name}`, count);
  }
  return byPath;
}

/** Writes what `next` changes of the document as it was read, and nothing
 * where that is nothing: Firestore refuses an update without a field. */
function updateChanged(
  batch: WriteBatch,
  ref: DocumentReference,
  stored: Record<string, unknown>,
  next: Record<string, unknown>,
) {
  const [before, after] = [fieldsByPath(stored), fieldsByPath(next)];
  const changed: Record<string, unknown> = {};
  for (const [field, value] of after) {
    if (!sameStoredValue(before.get(field), value)) changed[field] = value;
  }
  for (const field of before.keys()) {
    if (!after.has(field)) changed[field] = FieldValue.delete();
  }
  if (Object.keys(changed).length > 0) batch.update(ref, changed);
}

export function createRevisionTransaction(
  db: Firestore,
  batch: WriteBatch,
  user: { uid: string },
  targetRef: DocumentReference,
  data: Record<string, unknown> | Node | Edge, // TODO unify this
  options: RevisionWriteOptions = {},
): BatchResult {
  const { automatic = false, approve = false } = options;
  const revisionRef = db.collection("revisions").doc();
  const timestamp = Timestamp.now();

  const revision: Revision = {
    // TODO test it is always set correctly and check if the DB has wrong entries there
    node_id: targetRef.id,
    data: sanitizeFirestoreData(data),
    update_time: timestamp,
    update_user: user.uid,
    // `node_id` is the target's id whatever the target is, so without this an
    // edge revision is indistinguishable from a node one when a reviewer comes
    // to apply it.
    collection: targetRef.parent.id === "edges" ? "edges" : "nodes",
    // A revision written as approved has already had its review; anything else
    // is waiting for one.
    status: approve ? "approved" : "pending",
  };

  if (approve) {
    revision.review_user = user.uid;
    revision.review_time = timestamp;
  }

  // Written whichever way it goes, not only when true. An absent field cannot
  // be matched by any Firestore filter, so while this wrote nothing for a human
  // proposal, the relations readers add through the edge dialogs were invisible
  // to every query that asks for human work - including the review queue at
  // /admin/rewizje#kolejka. Every reader of this field tests `=== true` or
  // `!== true`, so writing `false` changes nothing for them.
  revision.update_automatic = automatic;

  batch.set(revisionRef, revision);

  // See `revisionTargetData`, which is also what `revisionChangesNothing` asks
  // to find out whether this write is worth making.
  const targetData = revisionTargetData(
    targetRef,
    revision.data as Record<string, unknown>,
    options,
  );
  if (approve) {
    console.info(
      `Approving node=${targetRef.id} revision_id=${revisionRef.id}`,
    );
    targetData.revision_id = revisionRef;
  }
  if (options.onlyChanges && options.stored) {
    updateChanged(batch, targetRef, options.stored, targetData);
  } else {
    batch.set(targetRef, targetData);
  }

  return { revisionRef, targetRef };
}

/** The document a revision describes, in whichever collection it belongs to. */
export function revisionTargetRef(
  db: Firestore,
  revision: { id?: string; collection?: unknown; data?: unknown } & {
    node_id?: string;
    nodeId?: string;
  },
): DocumentReference {
  const targetId = revision.node_id ?? revision.nodeId;
  if (!targetId) {
    throw createError({
      statusCode: 422,
      message: `Rewizja ${revision.id ?? "?"} nie wskazuje żadnego dokumentu.`,
    });
  }
  return db.collection(revisionCollection(revision)).doc(targetId);
}

/** The revision a page goes live with when nobody has picked one.
 *
 * Most pages have never had a revision approved by hand - the ingests write
 * their snapshot and move on - so the reviewer who opened one and clicked
 * "Opublikuj" was met with a refusal and no way forward from that screen.
 * What they mean by publishing is "show what this page says now", and what it
 * says now is its newest revision, so that is the one approved on their
 * behalf. Which one that is, `latestPublishableRevision` decides, because the
 * button has to be able to name it before the click.
 *
 * Here rather than in /api/nodes/publish, where it was written, because the
 * declarations automation publishes a page the same way
 * (server/utils/declarationPublish.ts) and must approve the same revision.
 */
export async function latestApplicableRevision(
  db: Firestore,
  nodeId: string,
): Promise<{ ref: DocumentReference; revision: Revision } | null> {
  const newest = latestPublishableRevision(await nodeRevisions(db, nodeId));
  if (!newest) return null;

  return {
    ref: db.collection("revisions").doc(newest.id),
    revision: newest,
  };
}

/** Every revision written against a node, in no particular order.
 *
 * Both spellings, the same way `/api/revisions/byNode` reads them: which one
 * a revision carries depends on which writer created it. Ordering is left to
 * the caller, in memory rather than in the query - `update_time` is a
 * Timestamp on some rows and an ISO string on others, which no single index
 * sorts correctly, and a node's revisions number in the tens. The
 * declarations automation reads all of them, not just the newest, because a
 * person's proposal or a reviewer's no anywhere among them is a reason not to
 * publish the page on its own authority.
 */
export async function nodeRevisions(
  db: Firestore,
  nodeId: string,
): Promise<(Revision & { id: string })[]> {
  const [byUnderscore, byCamel] = await Promise.all([
    db.collection("revisions").where("node_id", "==", nodeId).get(),
    db.collection("revisions").where("nodeId", "==", nodeId).get(),
  ]);

  const revisions = new Map<string, Revision & { id: string }>();
  for (const doc of [...byUnderscore.docs, ...byCamel.docs]) {
    if (revisions.has(doc.id)) continue;
    revisions.set(doc.id, {
      ...(doc.data() as Partial<Revision>),
      id: doc.id,
    } as Revision & { id: string });
  }
  return Array.from(revisions.values());
}

export interface ApplyRevisionOptions {
  /** Who may see the target afterwards; left out, it stays as it is. */
  publish?: boolean;
  /** The fields the reviewer was shown and agreed to lose (decision on
   * 2026-11-18). */
  overwriteNewer?: readonly string[];
}

/** What the body of the 409 holds, under `data`. */
export interface ErasedFieldsRefusal {
  erased: RevisionChange[];
}

/** The 409 for an approval that would erase fields. `data.erased` is what the
 * confirm lists; the message names them for a screen that shows only that. */
export function erasedFieldsRefusal(erased: RevisionChange[]) {
  return createError({
    statusCode: 409,
    message: `Zatwierdzenie usunie z wpisu: ${erased
      .map((change) => change.label)
      .join(", ")}.`,
    data: { erased } satisfies ErasedFieldsRefusal,
  });
}

/** Makes `revision` the one its target points at, inside the caller's batch.
 * `target` is the document as it stands, undefined where there is none.
 *
 * The target document is a materialised copy of its approved revision, so
 * approving means making it say that snapshot - which is also how a revision
 * can be *un*-approved by approving an older one. Everything the node owns
 * rather than the revision (`published`, and the counters the triggers
 * maintain) stays as it is. So do the pages a relation joins (`relationEnds`):
 * approving a revision never moves one.
 *
 * `publish` overrides the target's current visibility; left out, approving a
 * revision never changes who can see the page. When it does change it, the
 * change is audited as a `publish` or `unpublish` of its own, after the
 * approval: "zatwierdź i opublikuj" in the queue and a topic's approval used to
 * leave only the approval behind, so pages went live that neither the
 * publication count on /eksploruj/statystyki nor /aktywnosc ever saw.
 *
 * Except on a removal, where `publish` is ignored. A removal takes the page
 * away by being a removal, not by who may see it, and approving one with
 * "zatwierdź i opublikuj" used to file a publication of the page it deleted:
 * /aktywnosc folded the approval into it and read "opublikował/a", and the
 * publication count went up by a page nobody can open.
 *
 * Refused with a 409 where the revision lacks fields the target holds now
 * (`erasedFields`), unless `overwriteNewer` names every one of them (decision
 * on 2026-11-18): one that arrived after the reviewer was asked is asked
 * about again. A removal is not asked about: it takes the page
 * away whatever the page says.
 */
export function applyRevisionInBatch(
  db: Firestore,
  batch: WriteBatch,
  revisionRef: DocumentReference,
  revision: Revision,
  target: Record<string, unknown> | undefined,
  user: { uid: string },
  options: ApplyRevisionOptions = {},
): { targetRef: DocumentReference; published: boolean } {
  const { publish, overwriteNewer = [] } = options;
  const targetRef = revisionTargetRef(db, { ...revision, id: revisionRef.id });
  const stored = target ?? {};

  // Kept out of the revision on purpose (see INTERNAL_FIELDS), so it has to
  // survive the overwrite explicitly - the same carry `createRevisionTransaction`
  // makes, through the same function, so the two cannot drift apart on which
  // fields a document owns. A removal revision states `deleted` in its own data
  // and so still applies, but approving an ordinary edit no longer resurrects a
  // page somebody had removed.
  const proposed = revision.data as Record<string, unknown>;
  const removal = proposed.deleted === true;
  const owned = nodeOwnedFields(stored);
  if (removal) {
    if (targetRef.parent.id === "edges")
      assertRemovalMeansThisRelation(stored, proposed);
    // The removal states both, and a stored `deleted: false` would undo it.
    delete owned.deleted;
    delete owned.delete_reason;
  }
  const off = target && sourcesTakenOff(revision, target);
  const said = off ? withoutSources(stored, off) : proposed;
  const targetData: Record<string, unknown> = {
    ...said,
    ...owned,
    ...(targetRef.parent.id === "edges"
      ? relationEnds(stored, revision.data)
      : {}),
    revision_id: revisionRef,
  };

  if (!removal) {
    // Against what would be written rather than the revision alone, which says
    // nothing of the fields carried across above. The sources a proposal takes
    // off are what it asks for, and what the reviewer was shown.
    const erased = erasedFields(
      withoutInternalFields(stored),
      targetData,
    ).filter(({ field }) => !(off && field === "references"));
    if (erased.some(({ field }) => !overwriteNewer.includes(field)))
      throw erasedFieldsRefusal(erased);
  }

  const visibility = removal ? undefined : publish;
  const published = visibility ?? stored.published === true;
  targetData.published = published;

  const timestamp = Timestamp.now();
  const next =
    targetRef.parent.id === "nodes"
      ? withSeededNodeStats(targetData)
      : targetData;
  // Only what the approval changes, as `onlyChanges` does and for its reason.
  if (target) {
    updateChanged(batch, targetRef, stored, next);
  } else {
    batch.set(targetRef, next);
  }
  batch.update(revisionRef, {
    // From now on a revision like any other: what the relation says.
    ...(off ? { data: said, sources_off: FieldValue.delete() } : {}),
    status: "approved",
    review_user: user.uid,
    review_time: timestamp,
    reject_reason: FieldValue.delete(),
  });
  // In the same commit as the approval it describes - `review_user` on the
  // revision holds only the latest verdict, so it cannot say who chose the
  // version that an older re-approval has since replaced.
  const collection = targetRef.parent.id === "edges" ? "edges" : "nodes";
  recordAudit(
    db,
    {
      action: "approve",
      collection,
      target_id: targetRef.id,
      revision_id: revisionRef.id,
      user: user.uid,
    },
    batch,
  );
  // Only when visibility really changes, so re-approving a live page is not a
  // second publication. With the revision, as `publishEdgeInBatch` files it,
  // so a reader can tell whose proposal went live.
  if (visibility !== undefined && visibility !== (stored.published === true)) {
    recordAudit(
      db,
      {
        action: visibility ? "publish" : "unpublish",
        collection,
        target_id: targetRef.id,
        revision_id: revisionRef.id,
        user: user.uid,
      },
      batch,
    );
  }
  return { targetRef, published };
}

/** Makes `revision` the one its target points at, in a commit of its own: see
 * `applyRevisionInBatch`. */
export async function applyRevision(
  db: Firestore,
  revisionRef: DocumentReference,
  revision: Revision,
  user: { uid: string },
  options: ApplyRevisionOptions = {},
): Promise<{ targetRef: DocumentReference; published: boolean }> {
  const target = revisionTargetRef(db, { ...revision, id: revisionRef.id });
  const stored = (await target.get()).data();
  const batch = db.batch();
  const applied = applyRevisionInBatch(
    db,
    batch,
    revisionRef,
    revision,
    stored,
    user,
    options,
  );
  await batch.commit();

  console.info(
    `Approved revision=${revisionRef.id} target=${target.path} published=${applied.published} by=${user.uid}`,
  );
  return applied;
}

/** Turns a revision of `targetRef` down inside the caller's batch, with the
 * reason its author is given. That the target does not point at it is the
 * caller's to check. */
export function rejectRevisionInBatch(
  db: Firestore,
  batch: WriteBatch,
  revisionRef: DocumentReference,
  targetRef: DocumentReference,
  user: { uid: string },
  reason: string,
): void {
  batch.update(revisionRef, {
    status: "rejected",
    reject_reason: reason,
    review_user: user.uid,
    review_time: Timestamp.now(),
  });
  recordAudit(
    db,
    {
      action: "reject",
      collection: targetRef.parent.id === "edges" ? "edges" : "nodes",
      target_id: targetRef.id,
      revision_id: revisionRef.id,
      user: user.uid,
      reason,
    },
    batch,
  );
}

/** The document id a standing proposal is stored under.
 *
 * Derived from the target and what is being proposed, so restating the same
 * offer lands on the same document. Two genuinely different proposals about one
 * document stay two documents, which is what a reviewer needs to see.
 *
 * `key` is what "the same offer" means, when the caller has a better answer
 * than the literal content. An edge does: PKW writes one committee in whatever
 * case the spreadsheet had, so hashing the raw text would file the same
 * proposal again under every spelling, while `edgeIdentity` already folds that
 * away. Without one the content is used, with its keys sorted - it is assembled
 * by spreading objects together, and property order there follows insertion,
 * which the id should not depend on.
 */
export function proposalId(
  targetId: string,
  data: Record<string, unknown> | Node | Edge,
  key?: string,
): string {
  const subject =
    key ??
    JSON.stringify(
      Object.entries(data as Record<string, unknown>)
        .filter(([, value]) => value !== undefined)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
    );
  const digest = createHash("sha1")
    .update(subject)
    .digest("base64url")
    .slice(0, 10);
  return `proposal_${targetId}_${digest}`;
}

/** What `proposeRevisionTransaction` did with an offer. */
export type ProposalOutcome =
  /** Nothing stood at its address, so it is filed there now - or, for a
   * person asking again what a reviewer has already answered, under an
   * address of its own. */
  | "created"
  /** A proposal still waiting stood there saying something else, and now
   * says this. */
  | "refreshed"
  /** A proposal still waiting already says exactly this, and is left as it
   * is. */
  | "unchanged"
  /** A reviewer has approved or rejected the pipeline's proposal, or it was
   * rejected for one filed since. Nothing written: the same ask is not asked
   * again. */
  | "decided";

export interface ProposalResult extends BatchResult {
  outcome: ProposalOutcome;
}

/** Record a change to a document that already exists, without making it.
 *
 * `createRevisionTransaction` cannot express this. It writes the revision's
 * data to the target unconditionally, so a revision it was not told to approve
 * still overwrites the live document - fine where it is used, which is only
 * ever on documents this request is creating, but not a way to *propose*
 * anything about one that is already there.
 *
 * So the target is not touched at all. The revision stands as a record of what
 * the pipeline believes, `pending` until somebody acts on it; approving it goes
 * through `applyRevision` like any other. Where the caller can vouch for the
 * change it should call `createRevisionTransaction` with `approve` instead, and
 * pass the target's current `published` through so applying a change neither
 * publishes a document that was awaiting review nor hides one that was live.
 *
 * Reads the address before it writes, because a restatement is not a new ask.
 * This used to `set` the address whatever stood there, so every night the
 * people import re-sent a person it put `pending` back over a reviewer's
 * verdict and deleted `review_user`, `review_time` and `reject_reason`: 14
 * approvals by 2026-10-09, five of them Marian Trela's in the first live
 * import. A rejection would have come back the same way. Now:
 *
 * - nothing there: the proposal is filed with `create`, which fails the batch
 *   rather than overwrite one that appeared since the read;
 * - one still waiting: only `data` and `update_time` move, and only if what it
 *   proposes has changed. A restatement of the same offer writes nothing, so
 *   it no longer reshuffles /admin/rewizje#powiazania, which is ordered by
 *   `update_time`;
 * - one a reviewer answered: the pipeline's is left exactly as it is. A
 *   person's restatement is a second ask, filed beside it, the way
 *   /api/revisions/create files one about a node.
 *
 * The pipeline offers one thing about a document at a time. Filing or
 * restating an offer rejects, in the same batch, the others it has waiting
 * there: approving one would write over the document what the pipeline no
 * longer says (decision on 2026-11-18). A rejected one made again is not filed
 * again. A person's proposals are never touched.
 */
export async function proposeRevisionTransaction(
  db: Firestore,
  batch: WriteBatch,
  user: { uid: string },
  targetRef: DocumentReference,
  data: Record<string, unknown> | Node | Edge,
  options: {
    automatic?: boolean;
    /** What makes two proposals the same one, when the content is a poorer
     * answer than the caller's. See `proposalId`. */
    key?: string;
    /** See `Revision.sources_off`. */
    sourcesOff?: string[];
  } = {},
): Promise<ProposalResult> {
  const automatic = options.automatic === true;

  // A proposal is addressed by what it proposes, not by when it was made. An
  // applied revision is history and each one is its own record; a proposal is a
  // standing offer, and the pipeline restates it on every run until somebody
  // acts on it. With a fresh id each time, the unrecognised committees - the
  // majority, since `committee_to_party` names about sixty - would add a
  // revision per candidacy per night, forever.
  //
  // A person's proposal is addressed by who made it as well. Two contributors
  // proposing the same correction are two proposals, and sharing one document
  // handed the first one's work to whoever came second - the reason
  // /api/revisions/create puts the uid in a node proposal's address. The
  // pipeline is one proposer restating one offer, so its address stays bare.
  const address = automatic ? targetRef.id : `${targetRef.id}_${user.uid}`;
  const revisionRef = db
    .collection("revisions")
    .doc(proposalId(address, data, options.key));
  // A restated proposal comes with the others, and needs no read of its own.
  const waiting = automatic ? await waitingProposals(db, targetRef.id) : [];
  const standing =
    waiting.find((proposal) => proposal.id === revisionRef.id) ??
    (await revisionRef.get());
  const stored = standing.data() ?? {};
  const answered = standing.exists && !revisionIsPending(stored);
  if (answered && automatic) {
    return { revisionRef, targetRef, outcome: "decided" };
  }

  const proposed = sanitizeFirestoreData(data);
  const timestamp = Timestamp.now();
  const revision: Revision = {
    node_id: targetRef.id,
    data: proposed,
    update_time: timestamp,
    update_user: user.uid,
    collection: targetRef.parent.id === "edges" ? "edges" : "nodes",
    status: "pending",
  };
  // Unconditionally, for the reason given in `createRevisionTransaction`.
  revision.update_automatic = automatic;
  if (options.sourcesOff) revision.sources_off = options.sourcesOff;

  for (const other of waiting) {
    if (other.id === revisionRef.id) continue;
    batch.update(
      other.ref,
      {
        status: "rejected",
        reject_reason: "zastąpiona nowszą propozycją",
        // Not `user`, who may be a person: theirs would read as a reviewer's
        // verdict.
        review_user: "pipeline-people-import",
        review_time: timestamp,
      },
      // For the reason given on the refresh below.
      { lastUpdateTime: other.updateTime },
    );
  }

  if (!standing.exists) {
    batch.create(revisionRef, revision);
    return { revisionRef, targetRef, outcome: "created" };
  }

  if (answered) {
    const askedAgain = db.collection("revisions").doc();
    batch.create(askedAgain, revision);
    return { revisionRef: askedAgain, targetRef, outcome: "created" };
  }

  if (sameStoredValue(stored.data, proposed)) {
    return { revisionRef, targetRef, outcome: "unchanged" };
  }

  // On condition that nobody has touched it since the read, so a verdict
  // landing in between fails this batch instead of having its proposal
  // rewritten under it. The next run reads the verdict and leaves it alone.
  const refresh = { data: proposed, update_time: timestamp };
  if (standing.updateTime) {
    batch.update(revisionRef, refresh, {
      lastUpdateTime: standing.updateTime,
    });
  } else {
    batch.update(revisionRef, refresh);
  }
  return { revisionRef, targetRef, outcome: "refreshed" };
}

/** The pipeline's proposals waiting on a document. Not the revision that
 * created a draft, which waits as well but is what the draft says. */
async function waitingProposals(db: Firestore, targetId: string) {
  const { docs } = await db
    .collection("revisions")
    .where("node_id", "==", targetId)
    .where("update_automatic", "==", true)
    .where("status", "==", "pending")
    .get();
  return docs.filter((doc) => doc.id.startsWith("proposal_"));
}
