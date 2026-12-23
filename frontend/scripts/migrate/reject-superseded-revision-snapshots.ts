import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  Timestamp,
  type DocumentSnapshot,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { recordAudit } from "../../server/utils/audit";
import { holdsRevision } from "../../server/utils/revisions";
import {
  approvedRevisionId,
  pageIsPublic,
  revisionCollection,
} from "../../shared/model";
import { normalizeUpdateTime } from "../../shared/revisions";
import { isAutomatedUid } from "../../shared/stats";
import { reportRemaining } from "./remaining";

/**
 * Reject the pipelines' pending snapshots of a page that a newer revision has
 * replaced (decision on 2026-11-18).
 *
 * The pipelines write a revision to its page as they file it, approved or
 * not. Nothing closes it once the next one is written over it, so it waits in
 * the queue, and approving it would put the page back to what it said then.
 *
 * A page carries the revision it points at or, where it points at none, the
 * newest one it says exactly what it says. Older snapshots still `pending`
 * are rejected, with what /api/revisions/reject writes: the status, the
 * reason, who and when, and a row of the audit log. 4,439 on 4,330 pages on
 * the 2026-12-09 export, 693 of them on published pages.
 *
 * Nobody is mailed: the mail is sent by /api/revisions/reject, which this
 * does not call.
 *
 * `--also list.json` takes proposals along that somebody has read and wants
 * gone, relations' among them, each for its own reason (decision on
 * 2026-12-23): `[{ "id": "...", "reason": "..." }]`. One decided since is
 * passed over.
 *
 * Left alone, and counted:
 *   - what a person filed, unless listed;
 *   - revisions with no status, from before there was one. The queue does not
 *     list them, and nothing says which were once approved;
 *   - pages that say what none of their revisions says.
 * Left alone, and not read: relations. About 15,000 of their snapshots are
 * superseded too, but that many audit rows would fill the 20,000 that
 * /aktywnosc reads for 30 days.
 *
 * Run it only where the site no longer takes a migration's rejection for a
 * reviewer's no (`turnedDown` in server/utils/declarationPublish.ts), or the
 * drafts it touches can no longer go up by their declarations.
 *
 * Meant to be run again now and then: the people import keeps replacing its
 * own snapshots of drafts.
 *
 * Usage, against the running dev:prod-data emulator:
 *   npx tsx scripts/migrate/reject-superseded-revision-snapshots.ts          # dry run
 *   npx tsx scripts/migrate/reject-superseded-revision-snapshots.ts --commit
 * Against production:
 *   npx tsx scripts/migrate/reject-superseded-revision-snapshots.ts --prod
 *   npx tsx scripts/migrate/reject-superseded-revision-snapshots.ts --prod --commit
 */

const AUTHOR = "migration:reject-superseded-revision-snapshots";
const REASON = "zastąpiona nowszą wersją";

/** The address of a revision that was only proposed, never written to its
 * page. */
const PROPOSAL_PREFIX = "proposal_";

/** Two writes a revision, 400 a batch. */
const BATCH = 200;

/** As much of a revision as deciding about it needs. */
export type RevisionFacts = {
  id: string;
  /** `update_time` as an ISO string. */
  filed: string | null;
  status?: string;
  /** Filed by a pipeline or a migration. */
  automatic: boolean;
  /** Only needed on a page that points at no revision. */
  data?: unknown;
};

/** Whether the revision was written to its page as it was filed. */
function isSnapshot(revision: RevisionFacts): boolean {
  return revision.automatic && !revision.id.startsWith(PROPOSAL_PREFIX);
}

/** The revision a page carries: the approved one it points at or, where it
 * points at none, the newest one it says exactly what it says. */
export function carriedRevision<T extends RevisionFacts>(
  page: Record<string, unknown>,
  revisions: readonly T[],
): T | undefined {
  const approved = approvedRevisionId(page.revision_id);
  if (approved) return revisions.find((revision) => revision.id === approved);
  return [...revisions]
    .sort((a, b) => (b.filed ?? "").localeCompare(a.filed ?? ""))
    .find(
      (revision) =>
        revision.status !== "rejected" &&
        !revision.id.startsWith(PROPOSAL_PREFIX) &&
        holdsRevision(page, revision.data),
    );
}

/** The undecided revisions filed before the one the page carries: the
 * snapshots to reject, and the ones left alone. */
export function supersededBy<T extends RevisionFacts>(
  carried: RevisionFacts,
  revisions: readonly T[],
): { snapshots: T[]; byPerson: T[]; noStatus: T[] } {
  const older = revisions.filter(
    (revision) =>
      revision.id !== carried.id &&
      !!revision.filed &&
      !!carried.filed &&
      revision.filed < carried.filed,
  );
  const pending = older.filter((revision) => revision.status === "pending");
  return {
    snapshots: pending.filter(isSnapshot),
    byPerson: pending.filter((revision) => !isSnapshot(revision)),
    noStatus: older.filter((revision) => revision.status === undefined),
  };
}

/** A proposal to reject, as a reader of the queue listed it. */
export type Listed = { id: string; reason: string };

/** The list as read from its file: a row without an id or a reason stops the
 * run, as does an id twice. */
export function parseListed(text: string): Listed[] {
  const rows = JSON.parse(text) as Partial<Listed>[];
  const ids = new Set(rows.map(({ id }) => id));
  if (rows.some(({ id, reason }) => !id || !reason) || ids.size < rows.length) {
    throw new Error("--also: every row needs an id of its own and a reason");
  }
  return rows as Listed[];
}

/** A revision to reject: whose it is, why, and as it was read. */
type Rejection = {
  id: string;
  collection: "nodes" | "edges";
  targetId: string;
  reason: string;
  readAt: Timestamp;
};

type StoredRevision = RevisionFacts & {
  pageId: string;
  /** When the document last changed, so a verdict given meanwhile stands. */
  readAt: Timestamp;
};

function storedRevision(doc: QueryDocumentSnapshot): StoredRevision | null {
  const raw = doc.data();
  if (revisionCollection(raw) !== "nodes") return null;
  const pageId = raw.node_id ?? raw.nodeId;
  if (typeof pageId !== "string" || !pageId) return null;
  return {
    id: doc.id,
    pageId,
    filed: normalizeUpdateTime(raw.update_time),
    ...(typeof raw.status === "string" ? { status: raw.status } : {}),
    automatic: raw.update_automatic === true || isAutomatedUid(raw.update_user),
    readAt: doc.updateTime,
  };
}

function isOpen(revision: RevisionFacts): boolean {
  return revision.status !== "approved" && revision.status !== "rejected";
}

async function main() {
  const isProd = process.argv.includes("--prod");
  const commit = process.argv.includes("--commit");
  const also = process.argv.indexOf("--also");
  const listed =
    also < 0 ? [] : parseListed(readFileSync(process.argv[also + 1]!, "utf8"));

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

  // Every revision, without what it says.
  const byPage = new Map<string, StoredRevision[]>();
  let read = 0;
  const all = db
    .collection("revisions")
    .select(
      "node_id",
      "nodeId",
      "collection",
      "data.source",
      "data.target",
      "update_time",
      "update_user",
      "update_automatic",
      "status",
    )
    .stream() as unknown as AsyncIterable<QueryDocumentSnapshot>;
  for await (const doc of all) {
    read += 1;
    const revision = storedRevision(doc);
    if (!revision) continue;
    const own = byPage.get(revision.pageId);
    if (own) own.push(revision);
    else byPage.set(revision.pageId, [revision]);
  }

  // A page with one revision, or nothing undecided, has nothing superseded.
  const pageIds = [...byPage]
    .filter(([, own]) => own.length > 1 && own.some(isOpen))
    .map(([id]) => id);
  console.log(
    `Read ${read} revisions. ${pageIds.length} pages have more than one, not all decided.`,
  );

  const reject: Rejection[] = [];
  const rejectOn = { draft: 0, published: 0 };
  let byPerson = 0;
  let noStatus = 0;
  let unclear = 0;

  for (let i = 0; i < pageIds.length; i += 100) {
    const pages = (
      await db.getAll(
        ...pageIds
          .slice(i, i + 100)
          .map((id) => db.collection("nodes").doc(id)),
      )
    ).filter((page) => page.exists);

    // What a revision says is only asked on a page that points at none.
    const unpointed = pages.filter(
      (page) => !approvedRevisionId(page.get("revision_id")),
    );
    const said = new Map<string, unknown>();
    const wanted = unpointed.flatMap((page) =>
      byPage.get(page.id)!.map((revision) => revision.id),
    );
    for (let j = 0; j < wanted.length; j += 300) {
      const docs: DocumentSnapshot[] = await db.getAll(
        ...wanted
          .slice(j, j + 300)
          .map((id) => db.collection("revisions").doc(id)),
      );
      for (const doc of docs) said.set(doc.id, doc.get("data"));
    }

    for (const page of pages) {
      const data = page.data()!;
      const revisions = byPage.get(page.id)!.map((revision) => ({
        ...revision,
        data: said.get(revision.id),
      }));
      const carried = carriedRevision(data, revisions);
      if (!carried) {
        unclear += 1;
        continue;
      }
      const superseded = supersededBy(carried, revisions);
      byPerson += superseded.byPerson.length;
      noStatus += superseded.noStatus.length;
      rejectOn[pageIsPublic(data) ? "published" : "draft"] +=
        superseded.snapshots.length;
      for (const { id, pageId, readAt } of superseded.snapshots) {
        reject.push({
          id,
          collection: "nodes",
          targetId: pageId,
          reason: REASON,
          readAt,
        });
      }
    }
  }

  const pagesTouched = new Set(reject.map(({ targetId }) => targetId)).size;
  console.log(
    `\nSuperseded snapshots to reject: ${reject.length} on ${pagesTouched} pages`,
  );
  console.log(`  on published pages: ${rejectOn.published}`);
  console.log(`  on drafts:          ${rejectOn.draft}`);
  console.log("Older than their page too, left alone:");
  console.log(`  filed by a person:  ${byPerson}`);
  console.log(`  with no status:     ${noStatus}`);
  console.log(
    `Pages that say what none of their revisions says, left alone: ${unclear}`,
  );

  const taken = new Set(reject.map(({ id }) => id));
  const superseded = reject.length;
  const revisions = db.collection("revisions");
  for (let i = 0; i < listed.length; i += 100) {
    const rows = listed.slice(i, i + 100).filter(({ id }) => !taken.has(id));
    if (rows.length === 0) continue;
    const docs = await db.getAll(...rows.map(({ id }) => revisions.doc(id)));
    docs.forEach((doc, at) => {
      const raw = doc.data();
      if (raw?.status !== "pending") return;
      reject.push({
        id: doc.id,
        collection: revisionCollection(raw),
        targetId: raw.node_id ?? raw.nodeId,
        reason: rows[at]!.reason,
        readAt: doc.updateTime!,
      });
    });
  }
  if (listed.length > 0) {
    console.log(
      `Listed proposals to reject: ${reject.length - superseded} of ${listed.length}`,
    );
  }

  if (!commit) {
    console.log("\nFor example:");
    for (const revision of reject.slice(0, 5)) {
      console.log(
        `  https://koryta.pl/admin/rewizje?rewizja=${revision.id}#kolejka`,
      );
    }
    console.log("\nDry run. Re-run with --commit to apply.");
    reportRemaining({ superseded: reject.length });
    return;
  }

  // Each on condition that nobody has touched it since the read, so a verdict
  // given meanwhile fails the run instead of being overwritten. Running it
  // again picks up from what is there then.
  for (let i = 0; i < reject.length; i += BATCH) {
    const batch = db.batch();
    for (const revision of reject.slice(i, i + BATCH)) {
      batch.update(
        db.collection("revisions").doc(revision.id),
        {
          status: "rejected",
          reject_reason: revision.reason,
          review_user: AUTHOR,
          review_time: Timestamp.now(),
        },
        { lastUpdateTime: revision.readAt },
      );
      recordAudit(
        db,
        {
          action: "reject",
          collection: revision.collection,
          target_id: revision.targetId,
          revision_id: revision.id,
          user: AUTHOR,
          reason: revision.reason,
        },
        batch,
      );
    }
    await batch.commit();
  }
  console.log(`\nRejected ${reject.length} revisions.`);
  console.log("Re-run the dry run: it must report 0.");
}

// Importable by the tests, which check the decisions without Firestore. Same
// guard as `repair-unapplied-proposal-approvals.ts`.
if (process.argv[1]?.endsWith("reject-superseded-revision-snapshots.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
