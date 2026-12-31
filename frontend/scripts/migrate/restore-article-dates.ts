import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  Timestamp,
  type DocumentData,
  type Firestore,
} from "firebase-admin/firestore";
import {
  createRevisionTransaction,
  withoutInternalFields,
} from "../../server/utils/revisions";
import { recording, type CommitReceipt } from "./receipt";
import { savingTo, undoRun } from "./receiptFile";
import { reportRemaining } from "./remaining";

/**
 * Give the articles whose publication date is stored as a map their date back.
 *
 * `sanitizeFirestoreData` (server/utils/revisions.ts) used to take a Firestore
 * time apart into `{ _seconds, _nanoseconds }`. That is fixed, but 245 of the
 * 940 articles of the export of 2026-12-31 still hold their date so. Firestore
 * sorts a map after every time, so /zrodla, newest first, lists all of them
 * above the others, and backfill-article-dates.ts takes them for dated.
 *
 * The time is the one the map holds; no page is read. It is written as an
 * approved revision, as `publishedDate` is a revision's field and a bare write
 * would leave the node disagreeing with its own.
 *
 * Left alone, and listed: a removed or merged article, one with an edit waiting
 * for review, which would bring the map back, and a map that holds no usable
 * time.
 *
 * Every article is a commit of its own, saved to a receipt before it is made,
 * and `--undo` puts back what a receipt names.
 *
 * Usage, from frontend/ after `npx nuxt prepare`:
 *   run() { npx tsx --tsconfig .nuxt/tsconfig.server.json scripts/migrate/restore-article-dates.ts "$@"; }
 *   run                                    # dry run, emulator
 *   run --prod                             # dry run, PRODUCTION
 *   run --prod --commit                    # apply, prints the receipt
 *   run --undo <receipt> --prod --commit   # put them back
 */

const AUTHOR = "migration:restore-article-dates";

/** Nothing here was published before the web, nor will be tomorrow. */
const FIRST = Date.UTC(1990, 0, 1);

/** The time a stored date holds as a map, null where the map holds none, and
 * undefined for anything but a map: a time, or no date at all. */
export function timeInMap(value: unknown): Timestamp | null | undefined {
  if (value === null || typeof value !== "object") return undefined;
  if (value instanceof Timestamp) return undefined;
  const { _seconds, _nanoseconds = 0 } = value as Record<string, unknown>;
  if (typeof _seconds !== "number" || typeof _nanoseconds !== "number") {
    return null;
  }
  const time = _seconds * 1000;
  if (!(time >= FIRST && time <= Date.now() + 24 * 3_600_000)) return null;
  return new Timestamp(_seconds, _nanoseconds);
}

/** What to do with an article, from its document as stored. */
export function planArticle(
  article: DocumentData,
): { date: Timestamp } | { left: string } | undefined {
  const date = timeInMap(article.publishedDate);
  if (date === undefined) return undefined;
  if (article.deleted === true) return { left: "is removed" };
  if (article.merged_into) return { left: "is merged into another" };
  if (article.revisions?.has_unapproved === true) {
    return { left: "has an edit waiting for review" };
  }
  return date ? { date } : { left: "holds a map with no time in it" };
}

export async function restore(
  db: Firestore,
  save: ((receipt: CommitReceipt) => void) | undefined,
): Promise<void> {
  const articles = await db
    .collection("nodes")
    .where("type", "==", "article")
    .get();
  let dated = 0;
  const left: string[] = [];
  for (const doc of articles.docs) {
    const { id, ref } = doc;
    if (!planArticle(doc.data())) continue;
    // Read again before it is written: the revision is the whole page, and one
    // approved since the list was read would be lost under it.
    const stored = save ? ((await ref.get()).data() ?? {}) : doc.data();
    const plan = planArticle(stored);
    if (!plan) continue;
    const name = String(stored.name ?? "(bez nazwy)");
    if ("left" in plan) {
      left.push(`${name} (${id}): ${plan.left}`);
      continue;
    }
    dated++;
    console.log(
      `  ${plan.date.toDate().toISOString().slice(0, 10)}  ${name.slice(0, 90)} (${id})`,
    );
    if (!save) continue;
    const { batch, commit } = recording(db);
    createRevisionTransaction(
      db,
      batch,
      { uid: AUTHOR },
      ref,
      { ...withoutInternalFields(stored), publishedDate: plan.date },
      { stored, approve: true, automatic: true, onlyChanges: true },
    );
    await commit({ page: id, name }, save);
  }
  for (const line of left) console.log(`  left: ${line}`);
  console.log(
    `\n${save ? "Dated" : "Would date"} ${dated} of ${articles.size} articles. Left alone: ${left.length}.`,
  );
  if (save) return;
  reportRemaining({ articles: dated });
  console.log("\nDry run. Re-run with --commit to apply.");
}

async function main() {
  const { values } = parseArgs({
    options: {
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
      undo: { type: "string" },
      receipts: {
        type: "string",
        default: join(homedir(), ".cache/koryta/article-dates"),
      },
    },
  });
  const { prod, commit, undo, receipts } = values;
  if (!prod) {
    // Set to nothing it is no emulator: that run would reach production.
    process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  const app = initializeApp({ projectId: "koryta-pl" });
  const db = getFirestore(app, "koryta-pl");
  const target = prod ? "PRODUCTION" : "emulator";
  console.log(`${target}, ${commit ? "writing" : "dry run"}`);
  if (undo) await undoRun(db, undo, target, commit);
  else await restore(db, commit ? savingTo(receipts, target) : undefined);
}

// Importable by the tests, which check the planning without Firestore.
if (process.argv[1]?.endsWith("restore-article-dates.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
