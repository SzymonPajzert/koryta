import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  type DocumentReference,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import {
  nameChunksToWrite,
  plainLetters,
  searchAliases,
  searchableText,
} from "../../shared/search";
import { reportRemaining } from "./remaining";

/**
 * Re-index every searchable name whose stored `nameChunksLower` is not the
 * one `generateChunksLower` gives it now: above all the names with Polish
 * letters, whose plain spelling the index holds beside them since 2026-11-28
 * (`plainLetters` in `shared/search.ts`; decision on 2026-11-28).
 *
 * Readers type a name without its Polish letters, and the index held it only
 * as written: „lukasz” found no Łukasz, „bialystok” no Białystok, „slask” no
 * Śląsk. Replayed over the 2026-11-28 export, 168 of the 2,775 searches
 * logged out readers made on 11-01..28 that still find nothing there find
 * something with the new index: in 103 the words typed are whole words of the
 * first hit written plain, in 65 they only begin them. A word typed with
 * Polish letters is only matched as written, so „małecki” finds no Malecki.
 *
 * Measured against the 2026-11-28 export, of 42,589 people, places and
 * regions: 24,313 to re-index, every one for its Polish letters (13,764
 * people, 9,821 places, 728 regions); every other stored index already
 * matches. The index grows from 1,825,096 chunks to 2,407,207, and the
 * largest from 310 to 482.
 *
 * In this order, and back to back: roll the site out, deploy the function,
 * run this. The site first, because the old code reads the new index worse
 * than the new code reads the old one. Replayed over the log, the old code
 * against the new index lost a hit from 13 of the 7,182 queries logged out
 * readers typed and every hit from 2 more: a query typed without Polish
 * letters reads the names it now reaches first, and the old check of a hit
 * against the words typed drops them. The new code against the old index
 * already finds 22 of the 2,498 that found nothing; the 4 queries it takes a
 * hit from were typed on the way to a name („adam l”), and lose it to a name
 * whose Polish letter was not typed, as they do once this has run. The
 * site means koryta.pl, not autopush alone, and the order holds however the
 * index gets rewritten: a deploy of the function by itself re-indexes every
 * node the next time anything writes it, which the stats pass does to all of
 * them. The function before this, because the trigger (`onNodeWritten`,
 * `functions/src/nodes.ts`) rewrites the index on any write that finds it out
 * of date by its own rule: while the deployed one still cuts the old way, each
 * write here would be answered by the old index a moment later. So `--commit`
 * checks before it writes in bulk. It stores the first such name's new index
 * less its last chunk, and waits for the trigger to complete it. The new rule
 * puts back exactly the new index, and only then does the run go on. Answered
 * with anything else, the run stops, and that node is left with the deployed
 * trigger's own index, as it was before.
 *
 * Each write is the field alone, conditional on the node being as it was
 * read: a rename landing in between fails the run rather than being answered
 * with the old name's index, and a re-run picks up from there. Each fires the
 * trigger once, which finds the index up to date and writes nothing.
 *
 * Usage, against the running dev:prod-data emulator (`--no-trigger` where the
 * functions emulator is not running, so nothing would answer the check; it is
 * refused with `--prod`):
 *   npx tsx scripts/migrate/reindex-polish-letters.ts            # dry run
 *   npx tsx scripts/migrate/reindex-polish-letters.ts --commit
 * Against production, once the site is rolled out and the function deployed:
 *   npx tsx scripts/migrate/reindex-polish-letters.ts --prod
 *   npx tsx scripts/migrate/reindex-polish-letters.ts --prod --commit
 */

/** The kinds `/api/search` reads, which are the kinds the trigger indexes. */
const SEARCHED = new Set(["person", "place", "region"]);

/** How long `--commit` waits for the trigger to answer its check, and how
 * often it looks. A deployed trigger answers within seconds; a cold start can
 * take a few more. */
const CHECK_TIMEOUT_MS = 90_000;
const CHECK_POLL_MS = 3_000;

/** One node's new index, and whether a Polish letter is what made it new. */
export type Reindex = {
  id: string;
  type: string;
  name: string;
  chunks: string[];
  polishLetters: boolean;
};

/** The nodes whose stored index is not the one their name gives now, by the
 * trigger's own comparison. Anything search does not read, or without a name
 * to index, is not looked at. */
export function plan(
  nodes: Array<{ id: string; data: Record<string, unknown> }>,
): Reindex[] {
  const rewrites: Reindex[] = [];
  for (const { id, data } of nodes) {
    const { type, name } = data;
    if (typeof type !== "string" || !SEARCHED.has(type)) continue;
    if (typeof name !== "string" || !name) continue;
    const aliases = searchAliases(data);
    const chunks = nameChunksToWrite(name, data.nameChunksLower, type, aliases);
    if (!chunks) continue;
    rewrites.push({
      id,
      type,
      name,
      chunks,
      polishLetters: [name, ...aliases].some(hasPolishLetters),
    });
  }
  return rewrites;
}

/** Whether the index holds a phrase written plain as well as written:
 * whether it has a letter `plainLetters` writes otherwise. */
function hasPolishLetters(phrase: string): boolean {
  const text = searchableText(phrase);
  return plainLetters(text) !== text;
}

/** What the check makes of the index it reads back off the node it wrote
 * `stale` to: `done` once the trigger has put back `expected`, `waiting` while
 * the node still holds what was written, and `old` for anything else - an
 * index the deployed trigger worked out by another rule. */
export function checkVerdict(
  stored: unknown,
  stale: string[],
  expected: string[],
): "done" | "waiting" | "old" {
  const read = JSON.stringify(stored);
  if (read === JSON.stringify(expected)) return "done";
  if (read === JSON.stringify(stale)) return "waiting";
  return "old";
}

/** "13764 person, 9821 place" - how many of each kind. */
function byType(rewrites: Reindex[]): string {
  const counts = new Map<string, number>();
  for (const { type } of rewrites) {
    counts.set(type, (counts.get(type) ?? 0) + 1);
  }
  const parts = [...counts]
    .sort(([, a], [, b]) => b - a)
    .map(([type, count]) => `${count} ${type}`);
  return parts.length > 0 ? parts.join(", ") : "none";
}

/** How many chunks a stored index holds, nothing for anything but a list. */
function storedLength(stored: unknown): number {
  return Array.isArray(stored) ? stored.length : 0;
}

/** Writes `one` less its last chunk and waits for the trigger to complete
 * it. True once it has; false, after saying why, when the run must stop. */
async function triggerCutsTheNewWay(
  ref: DocumentReference,
  snapshot: QueryDocumentSnapshot,
  one: Reindex,
): Promise<boolean> {
  const stale = one.chunks.slice(0, -1);
  await ref.update(
    { nameChunksLower: stale },
    { lastUpdateTime: snapshot.updateTime },
  );
  const deadline = Date.now() + CHECK_TIMEOUT_MS;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, CHECK_POLL_MS));
    const stored = (await ref.get()).get("nameChunksLower");
    const verdict = checkVerdict(stored, stale, one.chunks);
    if (verdict === "done") return true;
    if (verdict === "old") {
      console.error(
        `The trigger rewrote ${one.id} by another rule: the onNodeWritten ` +
          "in front of this database does not index names written plain yet. " +
          (process.argv.includes("--prod")
            ? "Deploy the functions (firebase deploy --only functions:onNodeWritten)"
            : "Build the functions (npm --prefix functions run build), so the emulator loads the new trigger,") +
          " and run this again.",
      );
      return false;
    }
  }
  // Nothing answered. Leave the node as the run would have, and stop: a
  // database with no trigger in front of it is not the one this was written
  // for.
  await ref.update({ nameChunksLower: one.chunks });
  console.error(
    `No trigger answered for ${one.id} in ${CHECK_TIMEOUT_MS / 1000}s. ` +
      "Pass --no-trigger to re-index a database that has none.",
  );
  return false;
}

async function main() {
  const isProd = process.argv.includes("--prod");
  const commit = process.argv.includes("--commit");
  const noTrigger = process.argv.includes("--no-trigger");
  if (isProd && noTrigger) {
    // Production has the trigger, and skipping the check is how a run would
    // write its whole index for the deployed trigger to undo.
    throw new Error("--no-trigger is for an emulator without functions");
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

  // The fields the decision needs. The whole collection either way -
  // Firestore cannot ask for a name holding a Polish letter - but not the
  // bodies.
  const snapshot = await db
    .collection("nodes")
    .select("type", "name", "nameChunksLower", "aliases")
    .get();
  console.log(`Scanning ${snapshot.docs.length} node(s).`);

  const docs = new Map<string, QueryDocumentSnapshot>(
    snapshot.docs.map((doc) => [doc.id, doc]),
  );
  const rewrites = plan(
    snapshot.docs.map((doc) => ({ id: doc.id, data: doc.data() })),
  );
  const withPolishLetters = rewrites.filter((one) => one.polishLetters);
  const other = rewrites.filter((one) => !one.polishLetters);

  console.log(
    `Names with Polish letters to re-index: ${byType(withPolishLetters)}`,
  );
  console.log(`Other out-of-date indexes: ${byType(other)}`);
  for (const one of rewrites.slice(0, 10)) {
    console.log(`  ${one.id} ${JSON.stringify(one.name)}`);
  }
  if (rewrites.length > 0) {
    const before = rewrites.reduce(
      (sum, one) =>
        sum + storedLength(docs.get(one.id)!.get("nameChunksLower")),
      0,
    );
    const after = rewrites.reduce((sum, one) => sum + one.chunks.length, 0);
    const largest = Math.max(...rewrites.map((one) => one.chunks.length));
    console.log(
      `Their index goes from ${before} chunk(s) to ${after}; ` +
        `the largest holds ${largest}.`,
    );
  }

  if (!commit) {
    console.log("Dry run - nothing written.");
    reportRemaining({
      polishLetters: withPolishLetters.length,
      other: other.length,
    });
    return;
  }
  if (rewrites.length === 0) {
    console.log("Nothing to re-index.");
    return;
  }

  // Checked on a name with Polish letters: on any other the old rule and the
  // new one agree, so the old trigger would complete it just the same. Where
  // there is none, there is nothing the two would write differently.
  const probe = noTrigger ? undefined : withPolishLetters[0];
  if (probe) {
    const doc = docs.get(probe.id)!;
    if (!(await triggerCutsTheNewWay(doc.ref, doc, probe))) {
      process.exitCode = 1;
      return;
    }
    console.log(
      `The trigger indexes names written plain (checked on ${probe.id}).`,
    );
  }

  let batch = db.batch();
  let pending = 0;
  let written = probe ? 1 : 0;
  for (const one of rewrites) {
    if (one === probe) continue;
    const doc = docs.get(one.id)!;
    batch.update(
      doc.ref,
      { nameChunksLower: one.chunks },
      { lastUpdateTime: doc.updateTime },
    );
    pending++;
    if (pending === 400) {
      await batch.commit();
      written += pending;
      batch = db.batch();
      pending = 0;
    }
  }
  if (pending > 0) {
    await batch.commit();
    written += pending;
  }

  console.log(`Re-indexed ${written} node(s).`);
  console.log("Re-run the dry run: it must report nothing left to do.");
}

// Importable by the tests, which check the decision without Firestore. Same
// guard as `archive/reindex-punctuated-names.ts`.
if (process.argv[1]?.endsWith("reindex-polish-letters.ts")) {
  main()
    .then(() => process.exit(process.exitCode ?? 0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
