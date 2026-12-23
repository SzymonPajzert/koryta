import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { initializeApp } from "firebase-admin/app";
import {
  FieldValue,
  getFirestore,
  type Firestore,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { isPipelineUid } from "../../shared/stats";
import { reportRemaining } from "./remaining";

/**
 * Leave the scoring models' scores on the people's pages alone: delete the
 * vote documents that held them a second time (decision on 2026-12-23), and
 * date the votes people cast before the site dated them.
 *
 * Each score was a document in `votes` under the model's uid, and
 * `onVoteWritten` copied it onto the page as `stats.votes.models`. The page's
 * copy is what every reader uses, and since the commits this came with nothing
 * reads the documents: the vote count, the recount and the census leave them
 * out, and the night writes the pages (/api/ingest/scores). On the 2026-12-23
 * export there were 138,408, on 27,084 pages, every one saying what its page
 * says, and they cost about 700,000 reads a day.
 *
 * What it does with `--commit`, in this order:
 *
 * 1. Checks that the deployed `onVoteWritten` is the new one. The old one
 *    counts a page again from the documents left on it, so each deletion would
 *    take a score off its page: 27,000 people out of the queue until the next
 *    night. It is asked on one extracted fact somebody has voted on, which no
 *    page shows: the fact is given a score no document has, the vote on it is
 *    touched, and the trigger either keeps the score or counts it away. Both
 *    are put back as they were, and the run goes on only if the score stayed.
 * 2. Dates the 63 votes people cast on pages in April and May 2026, before the
 *    site wrote `updatedAt`. Without one a vote is missing from /profil and
 *    from the page's `lastVotedAt`. The date is when Firestore made the
 *    document, or `HELD_BY`, the first export with all 63 of them, for the
 *    two a page merge has filed anew since.
 * 3. Deletes the models' documents, 400 at a time. Before each 400 their pages
 *    are read and compared: a document whose page says the same is gone for
 *    good, as nothing is lost with it. One whose page has another score or
 *    none goes to a receipt first, which `--undo` puts back: each night on
 *    the new code changes some 2,000 scores on the pages alone. Where most of
 *    the 400 differ, the pages have lost their scores, and the run stops.
 *
 * Run it about a week after the site is rolled out on both backends and the
 * functions are deployed, and not while a night runs (02:00-06:00). Once the
 * documents are gone, a night with autopush rolled back past this change takes
 * every score off the pages, and they come back only after it is rolled
 * forward. It costs a read for each vote and page, 170,000 or 0.27 PLN, and as
 * many deletes as there are documents, 0.07 PLN. An uploader on the old code
 * would write them all again: then the dry run counts them, and this deletes
 * them once more. The rules that came with it refuse such an uploader.
 *
 * `--undo` is not the way back to the old code: its trigger would count only
 * the documents put back. The old import writes them all again there.
 *
 * Usage, against the running dev:prod-data emulator (`--no-trigger` where the
 * functions emulator is not running; refused with `--prod`):
 *   npx tsx scripts/migrate/fold-model-votes.ts                     # dry run
 *   npx tsx scripts/migrate/fold-model-votes.ts --commit --limit 1000
 *   npx tsx scripts/migrate/fold-model-votes.ts --commit
 *   npx tsx scripts/migrate/fold-model-votes.ts --undo <receipt> [--commit]
 * Against production the same with `--prod`.
 */

/** An export that holds all 63 undated votes, two of them on pages since
 * merged into the ones they are on now. */
export const HELD_BY = "2026-05-15T00:00:09.000Z";

/** Documents deleted at a time, with their pages read just before. */
const PORTION = 400;

/** The score the check gives the fact. Zero, which adds nothing. */
const CHECK_MODEL = "pipeline-check";
/** How long the check waits for the trigger, and how often it looks. A
 * deployed one answers within seconds; a cold start can take a few more. */
const CHECK_TIMEOUT_MS = 90_000;
const CHECK_POLL_MS = 3_000;

type Data = Record<string, unknown>;

/** One score a model stored as a vote. */
export type ModelVote = {
  id: string;
  nodeId: string;
  model: string;
  score: number;
};

/** A document as the score it stands for, or undefined for anything that is
 * not exactly that, which is left alone. */
export function modelVote(id: string, data: Data): ModelVote | undefined {
  const { nodeId, userUid, categoryVotes } = data;
  if (typeof userUid !== "string" || !isPipelineUid(userUid)) return undefined;
  if (typeof nodeId !== "string" || !nodeId) return undefined;
  const votes = (categoryVotes ?? {}) as Data;
  const { interesting } = votes;
  if (typeof interesting !== "number") return undefined;
  if (Object.keys(votes).length !== 1) return undefined;
  return { id, nodeId, model: userUid, score: interesting };
}

/** Whether a person cast this vote without a date. */
export function isUndated(data: Data): boolean {
  return (
    typeof data.userUid === "string" &&
    !isPipelineUid(data.userUid) &&
    !!(data.nodeId || data.extractionId) &&
    !data.updatedAt
  );
}

/** The oldest date such a vote is proven to have had. */
export function provenDate(created: Date): string {
  const made = created.toISOString();
  return made < HELD_BY ? made : HELD_BY;
}

/** The documents whose page says the same, and the rest. */
export function compare(
  votes: ModelVote[],
  scoresOf: (nodeId: string) => Record<string, number> | undefined,
): { same: ModelVote[]; other: ModelVote[] } {
  const same: ModelVote[] = [];
  const other: ModelVote[] = [];
  for (const vote of votes) {
    const onPage = scoresOf(vote.nodeId)?.[vote.model];
    (onPage === vote.score ? same : other).push(vote);
  }
  return { same, other };
}

/** Whether these pages have lost their scores, rather than been given others
 * by the nights since: a night changes a few pages in a hundred. Told of whole
 * portions alone, as a handful left over may well all be out of date. */
export function lostTheirScores(compared: {
  same: ModelVote[];
  other: ModelVote[];
}): boolean {
  const { same, other } = compared;
  return same.length + other.length >= PORTION && other.length > same.length;
}

/** What the check makes of the fact's `stats.votes`: `waiting` until the
 * trigger has written it, `new` where it kept a score no document has, `old`
 * where it counted that score away. */
export function checkVerdict(
  stored: Data | undefined,
): "waiting" | "new" | "old" {
  if (stored?.asked) return "waiting";
  const models = (stored?.models ?? {}) as Data;
  return CHECK_MODEL in models ? "new" : "old";
}

/** The fact's count without what a check cut short has left in it. */
export function withoutCheck(votes: Data): Data {
  const { asked: _asked, models, ...kept } = votes;
  const { [CHECK_MODEL]: _check, ...scores } = (models ?? {}) as Data;
  return Object.keys(scores).length > 0 ? { ...kept, models: scores } : kept;
}

/** Whether the trigger in front of this database keeps the scores a page has.
 * Says why where it does not. `vote` is a person's, on an extracted fact. */
async function triggerKeepsTheScores(
  db: Firestore,
  vote: QueryDocumentSnapshot,
): Promise<boolean> {
  const fact = db.collection("extractions").doc(vote.get("extractionId"));
  const stored = (await fact.get()).get("stats.votes") as Data | undefined;
  if (!stored) throw new Error(`extractions/${fact.id} has no vote count`);
  const before = withoutCheck(stored);
  // A write that changes nothing wakes no trigger, so not the value a check
  // cut short may have left.
  const asked = Date.now();
  let verdict = "waiting";
  console.log(
    `Asking the trigger on extractions/${fact.id}, for up to ` +
      `${CHECK_TIMEOUT_MS / 1000}s. Let it finish: it puts both back.`,
  );
  try {
    await fact.update({
      "stats.votes": { ...before, models: { [CHECK_MODEL]: 0 }, asked },
    });
    await vote.ref.update({ asked });
    const deadline = asked + CHECK_TIMEOUT_MS;
    while (verdict === "waiting" && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, CHECK_POLL_MS));
      verdict = checkVerdict((await fact.get()).get("stats.votes"));
    }
  } finally {
    await fact.update({ "stats.votes": before });
    await vote.ref.update({ asked: FieldValue.delete() });
  }
  if (verdict === "new") return true;
  console.error(
    verdict === "old"
      ? "The onVoteWritten in front of this database still counts the scores " +
          "from the documents, so deleting them would take them off the pages. " +
          (process.argv.includes("--prod")
            ? "Deploy it (firebase deploy --only functions:onVoteWritten)"
            : "Build it (npm --prefix functions run build)") +
          " and run this again. Nothing was deleted."
      : `No trigger answered in ${CHECK_TIMEOUT_MS / 1000}s. Nothing was ` +
          "deleted. --no-trigger is for an emulator that has none.",
  );
  return false;
}

/** The scores each of these pages has, by page. */
async function scoresOnPages(
  db: Firestore,
  votes: ModelVote[],
): Promise<Map<string, Record<string, number> | undefined>> {
  const ids = [...new Set(votes.map((vote) => vote.nodeId))];
  const pages = await db.getAll(
    ...ids.map((id) => db.collection("nodes").doc(id)),
    { fieldMask: ["stats.votes.models"] },
  );
  return new Map(
    pages.map((page) => [page.id, page.get("stats.votes.models")]),
  );
}

/** Puts back the documents a receipt names, but for those there again. */
async function undo(db: Firestore, receipt: string, commit: boolean) {
  const votes = readFileSync(receipt, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as ModelVote);
  let restored = 0;
  for (let i = 0; i < votes.length; i += PORTION) {
    const portion = votes.slice(i, i + PORTION);
    const refs = portion.map((vote) => db.collection("votes").doc(vote.id));
    const stored = await db.getAll(...refs);
    const batch = db.batch();
    portion.forEach(({ nodeId, model, score }, at) => {
      if (stored[at]!.exists) return;
      restored++;
      batch.create(refs[at]!, {
        nodeId,
        userUid: model,
        categoryVotes: { interesting: score },
      });
    });
    if (commit) await batch.commit();
  }
  console.log(
    `${commit ? "Put back" : "Would put back"} ${restored} of the ` +
      `${votes.length} document(s) in the receipt.`,
  );
}

function argument(name: string): string | undefined {
  const at = process.argv.indexOf(name);
  return at < 0 ? undefined : process.argv[at + 1];
}

async function main() {
  const isProd = process.argv.includes("--prod");
  const commit = process.argv.includes("--commit");
  const noTrigger = process.argv.includes("--no-trigger");
  const limit = Number(argument("--limit") ?? Infinity);
  if (isProd && noTrigger) {
    throw new Error("--no-trigger is for an emulator without functions");
  }
  if (!(limit > 0)) throw new Error("--limit takes a number of documents");
  const receiptToUndo = argument("--undo");
  if (process.argv.includes("--undo") && !receiptToUndo?.endsWith(".jsonl")) {
    throw new Error("--undo takes the receipt of a run, a .jsonl file");
  }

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

  if (receiptToUndo) return undo(db, receiptToUndo, commit);

  const { docs } = await db
    .collection("votes")
    .select("userUid", "nodeId", "extractionId", "categoryVotes", "updatedAt")
    .get();
  const undated = docs.filter((doc) => isUndated(doc.data()));
  const byExport = undated.filter(
    (doc) => provenDate(doc.createTime.toDate()) === HELD_BY,
  ).length;
  const stored = new Map(docs.map((doc) => [doc.id, doc]));
  const all = docs
    .map((doc) => modelVote(doc.id, doc.data()))
    .filter((vote) => vote !== undefined);
  const strange =
    docs.filter((doc) => isPipelineUid(doc.get("userUid"))).length - all.length;

  console.log(`Read ${docs.length} vote(s).`);
  console.log(
    `Votes of people without a date: ${undated.length}, ` +
      `${undated.length - byExport} to date by when Firestore made them and ` +
      `${byExport} by the export of ${HELD_BY}.`,
  );
  console.log(`Documents of the models: ${all.length}.`);
  if (strange > 0) {
    console.log(`${strange} more of theirs hold no plain score: left alone.`);
  }
  if (all.length > 0) {
    // Moves on only while an uploader on the old code still writes them.
    const last = all
      .map(({ id }) => stored.get(id)!.updateTime.toDate().toISOString())
      .reduce((a, b) => (a > b ? a : b));
    console.log(`The last of them was written at ${last}.`);
  }

  if (commit && all.length > 0 && !noTrigger) {
    const vote = docs.find(
      (doc) => doc.get("extractionId") && !isPipelineUid(doc.get("userUid")),
    );
    if (!vote) throw new Error("No vote on a fact to check the trigger with");
    if (!(await triggerKeepsTheScores(db, vote))) {
      process.exitCode = 1;
      return;
    }
    console.log("The trigger keeps the scores a page has.");
  }

  if (commit) {
    for (let i = 0; i < undated.length; i += PORTION) {
      const batch = db.batch();
      for (const doc of undated.slice(i, i + PORTION)) {
        batch.update(
          doc.ref,
          { updatedAt: provenDate(doc.createTime.toDate()) },
          { lastUpdateTime: doc.updateTime },
        );
      }
      await batch.commit();
    }
    console.log(`Dated ${undated.length} vote(s).`);
  }

  const folder = join(homedir(), ".cache", "koryta", "fold-model-votes");
  const started = new Date().toISOString().replaceAll(":", "-");
  const receipt = join(folder, `${started}.jsonl`);
  const asked = all.slice(0, limit);
  const pages = new Set<string>();
  let reads = docs.length;
  let same = 0;
  let other = 0;
  for (let i = 0; i < asked.length; i += PORTION) {
    const portion = asked.slice(i, i + PORTION);
    const scores = await scoresOnPages(db, portion);
    for (const id of scores.keys()) pages.add(id);
    reads += scores.size;
    const compared = compare(portion, (nodeId) => scores.get(nodeId));
    same += compared.same.length;
    other += compared.other.length;
    if (!commit) continue;

    if (lostTheirScores(compared)) {
      throw new Error(
        `${compared.other.length} of ${portion.length} documents say what ` +
          "their pages no longer do, so they may be the last copy. Stopped " +
          `before them, after ${i} deleted: the night's scores step ` +
          "(koryta_score_import) puts the scores back on the pages.",
      );
    }
    if (compared.other.length > 0) {
      mkdirSync(folder, { recursive: true });
      appendFileSync(
        receipt,
        compared.other.map((vote) => JSON.stringify(vote) + "\n").join(""),
      );
    }
    const batch = db.batch();
    for (const { id } of portion) {
      const doc = stored.get(id)!;
      batch.delete(doc.ref, { lastUpdateTime: doc.updateTime });
    }
    await batch.commit();
    if ((i / PORTION) % 25 === 24) {
      console.log(`  ${i + portion.length} of ${asked.length} deleted...`);
    }
  }

  console.log(
    `${commit ? "Deleted" : "Would delete"} ${asked.length} document(s) on ` +
      `${pages.size} page(s): ${same} the page says the same of, ${other} it ` +
      "has another score of, or none.",
  );
  if (commit && other > 0) console.log(`Those ${other} are in ${receipt}`);
  console.log(`This run read ${reads} document(s).`);
  if (!commit) {
    reportRemaining({ undated: undated.length, modelVotes: all.length });
  }
}

// Importable by the tests, which check the decisions without Firestore. Same
// guard as `split-seat-edges.ts`.
if (process.argv[1]?.endsWith("fold-model-votes.ts")) {
  main()
    .then(() => process.exit(process.exitCode ?? 0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
