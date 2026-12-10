import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { edgeIdentity, type EdgeLike } from "../../server/utils/edges";
import {
  blank,
  byId,
  disagree,
  fold,
  holdBack,
  namesOf,
  writeFold,
  type RunPlan,
  type SkippedRun,
  type StoredEdge,
} from "./fold-candidacies";
import { reportRemaining } from "./remaining";

/**
 * Remove the open copy of a job stored twice, once open and once ended.
 *
 * `extract_people` (data/pipelines/src/scrapers/krs/list.py) used to read every
 * crawl of a company, so a seat that ended between two crawls reached the
 * ingest as two rows: open in the older crawl, ended in the newer. The ingest
 * stores a row per row, so the uploads of May to August 2026 left two edges of
 * one spell. Both show on the page, and the open one says the person still
 * holds the seat.
 *
 * The pipeline has sent one row per spell since 2026-10-10
 * (`one_row_per_spell`). That row fills in a missing end, but only on the one
 * copy it lands on, so an open copy sorting after an ended one stayed open for
 * good, and a pair of open copies became a pair of this kind once the seat
 * ended. The ingest now ends every copy (`findEdgeOrCreate` in
 * server/api/ingest/person.post.ts); this removes the copies left behind.
 *
 * WHICH COPIES: live jobs the ingest reads as one spell (`edgeIdentity`: the
 * person, the company, the role and the start), where at least one has an end
 * and at least one has none. The ended one stays, and the open ones are
 * removed as /api/edges/delete removes one. An ended copy learns whatever only
 * the open one says.
 *
 * On the 2026-12-10 export: 86 pairs, 23 of them on published pages. The
 * register, as the pipeline read it on 2026-12-08, has none of the 86 spells
 * open.
 *
 * WHAT IT LEAVES ALONE, and reports:
 *   - a spell with no start, which names no day to be the same on;
 *   - a live open copy whose ended one is a draft: a reviewer's to approve;
 *   - copies saying something different, or a draft that would learn something;
 *   - a copy with votes, or one a fact was promoted into.
 * Copies that all have an end, or all have none, are not its business.
 *
 * Usage, from frontend/:
 *   npx tsx --tsconfig .nuxt/tsconfig.server.json \
 *     scripts/migrate/remove-open-twin-jobs.ts         # dry run, emulator
 *   ... remove-open-twin-jobs.ts --commit              # apply, emulator
 *   ... remove-open-twin-jobs.ts --prod                # dry run, PRODUCTION
 *   ... remove-open-twin-jobs.ts --prod --commit       # apply, PRODUCTION
 */

const AUTHOR = "migration:remove-open-twin-jobs";

/** Why a pair is left for a person rather than folded. */
export type SkipReason =
  "ended copy is a draft" | "copies disagree" | "draft would learn";

/** The ended copy that stays: a live one, then the one that ended last. */
function keptFirst(a: StoredEdge, b: StoredEdge): number {
  const live = (edge: StoredEdge) => (edge.data.published === true ? 0 : 1);
  const end = (edge: StoredEdge) => String(edge.data.end_date);
  return (
    live(a) - live(b) ||
    (end(a) > end(b) ? -1 : end(a) < end(b) ? 1 : byId(a, b))
  );
}

/** What to do with every job among `edges` stored both open and ended. */
export function planTwins(edges: readonly StoredEdge[]): {
  plans: RunPlan[];
  skipped: SkippedRun[];
} {
  const spells = new Map<string, StoredEdge[]>();
  for (const edge of edges) {
    if (edge.data.type !== "employed" || edge.data.deleted === true) continue;
    if (blank(edge.data.start_date)) continue;
    const spell = edgeIdentity(edge.data as EdgeLike);
    spells.set(spell, [...(spells.get(spell) ?? []), edge]);
  }

  const plans: RunPlan[] = [];
  const skipped: SkippedRun[] = [];
  for (const spell of [...spells.keys()].sort()) {
    const copies = spells.get(spell)!;
    const open = copies.filter((edge) => blank(edge.data.end_date)).sort(byId);
    const ended = copies
      .filter((edge) => !blank(edge.data.end_date))
      .sort(keptFirst);
    const keep = ended[0];
    if (!keep || open.length === 0) continue;

    const job = {
      personId: String(keep.data.source),
      office: String(keep.data.name ?? ""),
      startDate: String(keep.data.start_date),
    };
    const skip = (reason: SkipReason) =>
      skipped.push({
        reason,
        ...job,
        ids: [keep, ...open].map((edge) => edge.id),
      });

    if (
      keep.data.published !== true &&
      open.some((edge) => edge.data.published === true)
    ) {
      skip("ended copy is a draft");
      continue;
    }
    if (open.some((edge) => disagree(keep.data, edge.data))) {
      skip("copies disagree");
      continue;
    }
    const folded = fold(keep, open);
    if (folded === "draft would learn") {
      skip(folded);
      continue;
    }
    plans.push({ ...job, placeId: String(keep.data.target), ...folded });
  }
  return { plans, skipped };
}

/** Why a copy went, on the copy. */
export function removalReason(plan: RunPlan): string {
  return (
    `Duplikat: to samo zatrudnienie (${plan.office ? `${plan.office}, ` : ""}` +
    `od ${plan.startDate}) jest zapisane drugi raz, z datą końca. ` +
    `Zostaje powiązanie ${plan.keep}.`
  );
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
  console.info(
    `${isProd ? "PRODUCTION" : `emulator ${process.env.FIRESTORE_EMULATOR_HOST}`}, ` +
      `${commit ? "writing" : "dry run"}`,
  );

  const edges = await db
    .collection("edges")
    .where("type", "==", "employed")
    .get();
  const stored = new Map(edges.docs.map((doc) => [doc.id, doc.data()]));
  const { plans, skipped } = planTwins(
    edges.docs.map((doc) => ({ id: doc.id, data: doc.data() })),
  );
  const { ready, held, pendingOnRemoved } = await holdBack(db, plans, stored);

  const names = await namesOf(
    db,
    [...plans, ...skipped].flatMap((plan) =>
      "placeId" in plan ? [plan.personId, plan.placeId] : [plan.personId],
    ),
  );
  const nameOf = (id: string) => `${names.get(id) ?? id} (${id})`;
  const removed = ready.reduce((n, plan) => n + plan.remove.length, 0);
  const live = ready.filter((plan) => plan.published).length;
  console.info(
    `\n${edges.size} jobs stored, ${ready.length} both open and ended ` +
      `(${live} live, ${ready.length - live} drafts): ${removed} open copies to remove`,
  );
  for (const plan of ready) {
    console.info(
      `  ${nameOf(plan.personId)} ${plan.office || "no role"} from ${plan.startDate} ` +
        `at ${nameOf(plan.placeId)}: keep ${plan.keep}, ` +
        `ended ${String(stored.get(plan.keep)?.end_date)}; ` +
        `remove ${plan.remove.join(", ")}`,
    );
  }
  if (skipped.length + held.length > 0) console.info("\nLeft for a person:");
  for (const { reason, personId, office, startDate, ids } of skipped) {
    console.info(
      `  ${reason}: ${nameOf(personId)} ${office} from ${startDate}: ${ids.join(", ")}`,
    );
  }
  for (const { plan, why } of held) {
    console.info(`  ${why}: ${nameOf(plan.personId)} ${plan.office}`);
  }

  if (!commit) {
    reportRemaining({ jobs: ready.length, removed });
    console.info("\nDry run. Re-run with --commit to apply.");
    return;
  }

  // One batch per job, so none is left half-folded.
  for (const plan of ready) {
    const batch = db.batch();
    writeFold(
      db,
      batch,
      AUTHOR,
      plan,
      stored,
      pendingOnRemoved,
      removalReason(plan),
      `Zastąpiona: to samo zatrudnienie jest w powiązaniu ${plan.keep}.`,
    );
    await batch.commit();
  }
  console.info(`\nRemoved ${removed} open copies of ${ready.length} jobs.`);
  console.info(
    "Re-run the dry run: it must report 0. The pages update when their " +
      "six-hour cache turns over.",
  );
}

// Importable by the tests, which check the planning without Firestore.
if (process.argv[1]?.endsWith("remove-open-twin-jobs.ts")) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
