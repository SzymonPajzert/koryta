import { initializeApp } from "firebase-admin/app";
import {
  FieldValue,
  getFirestore,
  Timestamp,
  type DocumentReference,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { asArray } from "../../shared/model";
import { withoutInternalFields } from "../../server/utils/revisions";
import { reportRemaining } from "./remaining";

/**
 * Takes `partiesSource: "manual"` off the empty party lists nobody stated
 * (decision on 2026-10-11).
 *
 * The mark says a person decided a page's parties, so the ingest never adds the
 * ones PKW knows, and a merge keeps the list as it is. The edit form sends
 * `parties` whatever was done with the select, and `/api/revisions/create` used
 * to mark whatever it got: a page added or edited without touching the select
 * was left "in no party". `backfill-parties-source.ts` read the older pages'
 * creating revisions the same way. The code fix is `statesParties` in
 * `server/api/revisions/create.post.ts`.
 *
 * A page is unmarked where it names no party and no revision of it ever did,
 * whoever filed it and whether or not it was approved: not in the list, and not
 * as a pale tag, a confirmed or a main party, which are one answer with it.
 * Where one did, somebody may have emptied the list, so the page is reported
 * and left alone.
 *
 * Each change is filed as a revision, approved where the page has an approved
 * one and pending on a draft. Pending revisions carrying the mark lose it too,
 * on any page that never named a party: approved, one would put it back.
 * Nothing is published, approved or given a party here.
 *
 * Usage, against the running dev:prod-data emulator:
 *   npx tsx scripts/migrate/unstamp-default-empty-parties.ts           # dry run
 *   npx tsx scripts/migrate/unstamp-default-empty-parties.ts --commit
 * Against production, once the release that stops the marking is live:
 *   npx tsx scripts/migrate/unstamp-default-empty-parties.ts --prod
 *   npx tsx scripts/migrate/unstamp-default-empty-parties.ts --prod --commit
 */

const AUTHOR = "migration:unstamp-default-empty-parties";

/** As much of a revision as deciding about it needs. */
export type RevisionFacts = {
  id: string;
  status?: string;
  /** Every party its party fields name. */
  parties: string[];
  /** Its data says `partiesSource: "manual"`. */
  pinned: boolean;
};

/** As much of a person node as deciding about it needs. */
export type NodeFacts = {
  parties: string[];
  pinned: boolean;
  /** Deleted, or folded into another page by a merge. */
  gone: boolean;
};

export type Decision = { action: "unpin" } | { action: "skip"; reason: string };

function everNamedAParty(node: NodeFacts, revisions: RevisionFacts[]): boolean {
  return [node, ...revisions].some(({ parties }) => parties.length > 0);
}

/** What to do about one person node, or undefined when it is none of this
 * migration's business: not marked, or naming a party. */
export function decide(
  node: NodeFacts,
  revisions: RevisionFacts[],
): Decision | undefined {
  if (!node.pinned || node.parties.length > 0) return undefined;
  if (node.gone) return { action: "skip", reason: "deleted or merged" };
  if (everNamedAParty(node, revisions)) {
    return {
      action: "skip",
      reason: "a revision names a party, so the list may have been emptied",
    };
  }
  return { action: "unpin" };
}

/** The revisions to unmark: stored as `pending`, which is what the review queue
 * lists, and carrying the mark on a page that never named a party - whether or
 * not the page itself is marked. */
export function proposalsToUnpin(
  node: NodeFacts,
  revisions: RevisionFacts[],
): string[] {
  if (node.gone || everNamedAParty(node, revisions)) return [];
  return revisions
    .filter((revision) => revision.pinned && revision.status === "pending")
    .map((revision) => revision.id);
}

/** Every party the party fields of a page or a revision name. */
export function partiesNamed(data: Record<string, unknown>): string[] {
  const list = (value: unknown) => asArray<string>(value as string[]);
  const main = data.mainParty;
  return [
    ...list(data.parties),
    ...list(data.connectedParties),
    ...list(data.confirmedParties),
    ...(typeof main === "string" && main ? [main] : []),
  ];
}

/** The fields a revision is read for: the collection holds every revision of
 * every node and edge. */
const REVISION_FIELDS = [
  "node_id",
  "nodeId",
  "collection",
  "status",
  "data.parties",
  "data.connectedParties",
  "data.confirmedParties",
  "data.mainParty",
  "data.partiesSource",
];

/** A document pointer as an id, whichever way it was stored: a reference, as
 * the code writes it, or a path string, as some old documents carry it. */
function idOf(pointer: unknown): string | undefined {
  if (!pointer) return undefined;
  if (typeof pointer === "string") return pointer.split("/").at(-1);
  return (pointer as Partial<DocumentReference>).id;
}

function revisionFacts(doc: QueryDocumentSnapshot): RevisionFacts {
  const raw = doc.data();
  const data = (raw.data ?? {}) as Record<string, unknown>;
  return {
    id: doc.id,
    status: typeof raw.status === "string" ? raw.status : undefined,
    parties: partiesNamed(data),
    pinned: data.partiesSource === "manual",
  };
}

function nodeFacts(data: Record<string, unknown>): NodeFacts {
  return {
    parties: partiesNamed(data),
    pinned: data.partiesSource === "manual",
    gone: data.deleted === true || !!data.merged_into,
  };
}

async function main() {
  const isProd = process.argv.includes("--prod");
  const commit = process.argv.includes("--commit");

  if (!isProd) {
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }

  const app = initializeApp({ projectId: "koryta-pl" });
  const db = getFirestore(app, "koryta-pl");
  console.log(
    `Connecting to ${isProd ? "PRODUCTION" : "local emulator"} Firestore` +
      (commit ? "" : " (dry run - pass --commit to apply)"),
  );

  const people = await db
    .collection("nodes")
    .where("type", "==", "person")
    .get();
  const personIds = new Set(people.docs.map((doc) => doc.id));

  const revisionDocs = await db
    .collection("revisions")
    .select(...REVISION_FIELDS)
    .get();
  const revisionsByNode = new Map<string, QueryDocumentSnapshot[]>();
  for (const doc of revisionDocs.docs) {
    const raw = doc.data();
    if (raw.collection === "edges") continue;
    const nodeId = idOf(raw.node_id ?? raw.nodeId);
    if (!nodeId || !personIds.has(nodeId)) continue;
    revisionsByNode.set(nodeId, [...(revisionsByNode.get(nodeId) ?? []), doc]);
  }
  console.log(
    `Read ${people.size} person nodes and ${revisionDocs.size} revisions.`,
  );

  const unpins: QueryDocumentSnapshot[] = [];
  const skipped: string[] = [];
  const proposals: QueryDocumentSnapshot[] = [];
  let onUnpinnedPages = 0;

  for (const doc of people.docs) {
    const data = doc.data();
    const node = nodeFacts(data);
    const docs = revisionsByNode.get(doc.id) ?? [];
    const facts = docs.map(revisionFacts);

    const decision = decide(node, facts);
    if (decision?.action === "skip") {
      skipped.push(`  ${doc.id}  ${data.name}: ${decision.reason}`);
    } else if (decision?.action === "unpin") {
      unpins.push(doc);
    }

    const pending = new Set(proposalsToUnpin(node, facts));
    if (!node.pinned) onUnpinnedPages += pending.size;
    proposals.push(...docs.filter((revision) => pending.has(revision.id)));
  }

  const drafts = unpins.filter((doc) => !doc.data().revision_id);
  console.log(`\nTaking the mark off (${unpins.length}):`);
  for (const doc of unpins) {
    const data = doc.data();
    console.log(
      `  ${doc.id}  ${data.name}` +
        (data.published === true ? "" : " (unpublished)") +
        (data.revision_id ? "" : " (draft)"),
    );
  }
  if (skipped.length > 0) {
    console.log(`\nLeft alone (${skipped.length}):`);
    skipped.forEach((line) => console.log(line));
  }

  console.log("");
  console.log(`  to unmark, never named a party:     ${unpins.length}`);
  console.log(`    of which drafts:                  ${drafts.length}`);
  console.log(`  marked and empty, left alone:       ${skipped.length}`);
  console.log(`  pending revisions to unmark:        ${proposals.length}`);
  console.log(`    of which on unmarked pages:       ${onUnpinnedPages}`);

  if (!commit) {
    reportRemaining({ unpins: unpins.length, proposals: proposals.length });
    console.log("\nDry run. Re-run with --commit to apply.");
    return;
  }

  let batch = db.batch();
  let pending = 0;
  const flush = async (writes: number) => {
    pending += writes;
    if (pending < 400) return;
    await batch.commit();
    batch = db.batch();
    pending = 0;
  };

  // The nodes before the proposals. Filing a revision makes
  // `onRevisionWritten` rewrite its node's `revisions` summary, which moves
  // that node's update time - so unmarking a proposal first would trip the
  // precondition below on the node it belongs to.
  for (const doc of unpins) {
    const data = doc.data();
    const { partiesSource: _mark, ...revisionData } =
      withoutInternalFields(data);

    const approved = !!data.revision_id;
    const revisionRef = db.collection("revisions").doc();
    const now = Timestamp.now();
    batch.set(revisionRef, {
      node_id: doc.id,
      collection: "nodes",
      data: revisionData,
      update_time: now,
      update_user: AUTHOR,
      update_automatic: true,
      status: approved ? "approved" : "pending",
      ...(approved ? { review_user: AUTHOR, review_time: now } : {}),
    });

    // Conditional on the node being as it was read, so an edit landing in
    // between fails the run. A re-run picks up from there.
    const update: Record<string, unknown> = {
      partiesSource: FieldValue.delete(),
    };
    if (approved) update.revision_id = revisionRef;
    batch.update(doc.ref, update, { lastUpdateTime: doc.updateTime });
    await flush(2);
  }

  for (const doc of proposals) {
    batch.update(
      doc.ref,
      { "data.partiesSource": FieldValue.delete() },
      { lastUpdateTime: doc.updateTime },
    );
    await flush(1);
  }

  if (pending > 0) await batch.commit();

  console.log(
    `\nUnmarked ${unpins.length} people (${drafts.length} drafts) and ` +
      `${proposals.length} pending revisions.`,
  );
  console.log("Re-run the dry run: it must report nothing left to do.");
}

// Importable by the tests, which check the decision without Firestore. Same
// guard as `seed-public-institutions.ts`.
if (process.argv[1]?.endsWith("unstamp-default-empty-parties.ts")) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
