import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { z } from "zod";
import { withoutInternalFields } from "../../server/utils/revisions";
import { reportRemaining } from "./remaining";

/**
 * Put the articles' dates right, so that /zrodla lists the newest first.
 *
 * On the 2026-12-11 export 245 of 940 articles store their date as a map,
 * `{_seconds, _nanoseconds}`, and Firestore orders a map above every
 * timestamp: /zrodla lists those 245 first and the newest article after them.
 * `sanitizeFirestoreData` (server/utils/revisions.ts) took a `Timestamp` apart
 * like any object from 2026-06-14 (a4a1d219) to 2026-09-02 (565bdb2d). Each
 * gets its moment back as a timestamp, and so does each revision that states
 * it, since approving one writes it over the article. The page says what it
 * said, so this files no revision of its own: one would date the page in the
 * sitemap to the day of the run (shared/lastmod.ts).
 *
 * 423 articles show the day they were added, and 66 no date, which keeps them
 * off /zrodla: `getPageMeta` found none on their page. The pages of 100 and 16
 * of them give one, read once on 2026-12-10. `--input <file>` takes those, as
 * `[{id, url, was, date}]` kept outside the repository: `was` is the date the
 * article showed then, or null. Each gets an approved revision.
 *
 * Left alone, and listed: an article whose date or address is no longer the
 * list's, one removed, and one with a proposal waiting for review, which
 * would write the old date back.
 *
 * Usage (against the running emulators:prod-data emulator):
 *   npx tsx scripts/migrate/correct-article-dates.ts                 # dry run
 *   npx tsx scripts/migrate/correct-article-dates.ts --input <file>
 *   npx tsx scripts/migrate/correct-article-dates.ts --input <file> --commit
 * Against production:
 *   npx tsx scripts/migrate/correct-article-dates.ts --input <file> --prod
 *   npx tsx scripts/migrate/correct-article-dates.ts --input <file> --prod --commit
 */

const AUTHOR = "migration:correct-article-dates";

type Data = Record<string, unknown>;

/** Nothing here was published before the web, nor will be tomorrow. */
const usableDate = (raw: string) => {
  const time = Date.parse(raw);
  return time >= Date.UTC(1990, 0, 1) && time <= Date.now() + 24 * 3_600_000;
};

const listSchema = z.array(
  z.object({
    id: z.string().min(1),
    url: z.string().min(1),
    /** The date the article showed when the list was made, or null. */
    was: z.string().datetime().nullable(),
    /** The date its page gives. */
    date: z.string().datetime().refine(usableDate, "Not a date to show"),
  }),
);

export type Listed = z.infer<typeof listSchema>[number];

/** The list, by article. One it cannot read whole is an error. */
export function parseList(text: string): Map<string, Listed> {
  const rows = listSchema.parse(JSON.parse(text));
  const list = new Map(rows.map((row) => [row.id, row]));
  if (list.size < rows.length) throw new Error("The list repeats an article");
  return list;
}

/** The timestamp a map was taken apart from, or undefined for any other
 * value, a timestamp included. */
export function fromMap(value: unknown): Timestamp | undefined {
  if (!value || typeof value !== "object" || value instanceof Timestamp) {
    return undefined;
  }
  const { _seconds, _nanoseconds } = value as Data;
  return typeof _seconds === "number" && typeof _nanoseconds === "number"
    ? new Timestamp(_seconds, _nanoseconds)
    : undefined;
}

/** A stored date in milliseconds: null for none, NaN for what is no date. */
function millis(value: unknown): number | null {
  if (value === undefined || value === null) return null;
  const date = value instanceof Timestamp ? value : fromMap(value);
  return date ? date.toMillis() : Number.NaN;
}

/** Whether two dates are one, to the second. */
function same(a: number | null, b: number | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.abs(a - b) < 1000;
}

/** What becomes of a listed article: it takes the list's date, has it already,
 * or is left alone, and why. */
export type Verdict = "take" | "done" | { leftAlone: string };

export function judge(listed: Listed, article: Data | undefined): Verdict {
  if (!article || article.deleted === true || article.merged_into) {
    return { leftAlone: "no longer an article" };
  }
  if (article.sourceURL !== listed.url) {
    return { leftAlone: "its address has changed" };
  }
  const shown = millis(article.publishedDate);
  if (same(shown, Date.parse(listed.date))) return "done";
  if (!same(shown, listed.was === null ? null : Date.parse(listed.was))) {
    return { leftAlone: "its date has changed" };
  }
  const revisions = article.revisions as { has_unapproved?: unknown } | null;
  if (revisions?.has_unapproved === true) {
    return { leftAlone: "a proposal waits for review" };
  }
  return "take";
}

function inputFile(): string | undefined {
  const flag = process.argv.indexOf("--input");
  if (flag < 0) return undefined;
  const file = process.argv[flag + 1];
  if (!file) throw new Error("--input needs a file");
  return file;
}

async function main() {
  const isProd = process.argv.includes("--prod");
  const commit = process.argv.includes("--commit");
  const input = inputFile();
  const list = input
    ? parseList(readFileSync(input, "utf8"))
    : new Map<string, Listed>();
  if (!isProd) {
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  const db = getFirestore(
    initializeApp({ projectId: "koryta-pl" }),
    "koryta-pl",
  );
  console.info(
    `${isProd ? "PRODUCTION" : `emulator ${process.env.FIRESTORE_EMULATOR_HOST}`}, ` +
      `${commit ? "writing" : "dry run"}`,
  );

  const articles = await db
    .collection("nodes")
    .where("type", "==", "article")
    .get();
  const revisions = await db
    .collection("revisions")
    .where("data.type", "==", "article")
    .select("data.publishedDate")
    .get();
  const maps = articles.docs.filter((doc) => fromMap(doc.get("publishedDate")));
  const mapRevisions = revisions.docs.filter((doc) =>
    fromMap(doc.get("data.publishedDate")),
  );
  console.info(
    `${articles.size} articles: ${maps.length} store their date as a map, and ` +
      `so do ${mapRevisions.length} revisions.`,
  );

  const byId = new Map(articles.docs.map((doc) => [doc.id, doc]));
  const taking = new Map<string, Listed>();
  const leftAlone: string[] = [];
  let done = 0;
  for (const listed of list.values()) {
    const verdict = judge(listed, byId.get(listed.id)?.data());
    if (verdict === "take") taking.set(listed.id, listed);
    else if (verdict === "done") done += 1;
    else leftAlone.push(`  ${verdict.leftAlone}: ${listed.url}`);
  }
  for (const { url, was, date } of taking.values()) {
    const from = was?.slice(0, 10) ?? "no date";
    console.info(`  ${from.padEnd(10)} -> ${date.slice(0, 10)}  ${url}`);
  }
  console.info(
    `${list.size} listed: ${taking.size} take their page's date, ${done} have ` +
      `it already, ${leftAlone.length} are left alone.`,
  );
  for (const line of leftAlone) console.info(line);

  if (!commit) {
    reportRemaining({
      maps: maps.length,
      revisions: mapRevisions.length,
      dates: taking.size,
    });
    console.info("Dry run. Re-run with --commit to apply.");
    return;
  }

  let batch = db.batch();
  let pending = 0;
  const written = async (writes: number) => {
    pending += writes;
    if (pending < 400) return;
    await batch.commit();
    batch = db.batch();
    pending = 0;
  };
  for (const article of articles.docs) {
    const listed = taking.get(article.id);
    const date = listed
      ? Timestamp.fromDate(new Date(listed.date))
      : fromMap(article.get("publishedDate"));
    if (!date) continue;
    const update: Data = { publishedDate: date };
    if (listed) {
      const revisionRef = db.collection("revisions").doc();
      const now = Timestamp.now();
      batch.set(revisionRef, {
        node_id: article.id,
        collection: "nodes",
        data: { ...withoutInternalFields(article.data()), publishedDate: date },
        update_time: now,
        update_user: AUTHOR,
        update_automatic: true,
        status: "approved",
        review_user: AUTHOR,
        review_time: now,
      });
      update.revision_id = revisionRef;
    }
    batch.update(article.ref, update, { lastUpdateTime: article.updateTime });
    await written(2);
  }
  // Last, as `onRevisionWritten` answers each with a write to its article,
  // which has to be as it was read until then.
  for (const revision of mapRevisions) {
    batch.update(revision.ref, {
      "data.publishedDate": fromMap(revision.get("data.publishedDate")),
    });
    await written(1);
  }
  if (pending > 0) await batch.commit();
  console.info(
    "Done. Re-run the dry run: it must report nothing left to change.",
  );
}

// Importable by the tests, which check the decisions without Firestore.
if (process.argv[1]?.endsWith("correct-article-dates.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
