import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import {
  EDGE_SEMANTICS,
  edgeDocumentId,
  edgeIdentity,
  type EdgeLike,
} from "../../server/utils/edges";
import {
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
import { recording, undoing, type CommitReceipt } from "./receipt";
import { reportRemaining } from "./remaining";

/**
 * Remove the second copy of a tie that either holds or does not: a company's
 * seat, an owner.
 *
 * Until its links took their ids from the pair (`edgeDocumentId`), the company
 * ingest gave each a new one, and a company sent twice in the spring of 2026
 * was seated in its region twice. Two more copies were made by hand in August.
 * On the 2026-12-24 export 65 companies have two seats in one region, and
 * Warszawa owns one of its dzielnice twice.
 *
 * No reader sees both: a page shows the first. The night does, in
 * `test_a_state_edge_is_not_stored_twice`, which carries the 66 as known and
 * would not notice a new one while they are there.
 *
 * WHICH COPY STAYS: a live one, then the one whose id is the pair's, then the
 * first by id. It learns whatever only the others say, such as the article
 * somebody named as the source, whose page then lists a live tie. The others
 * are removed as /api/edges/delete removes one, and a revision waiting on one
 * is rejected.
 *
 * WHAT IT LEAVES ALONE, and reports: copies that say something different, a
 * draft that would learn something, a copy with votes or one a fact was
 * promoted into.
 *
 * Each pair is a commit of its own, saved to a receipt before it is made.
 * `--undo` puts back what a receipt names (`undoing` in receipt.ts). The
 * receipt stays outside the repository.
 *
 * After the run, lower `DUPLICATED_STATE_EDGES` in the pipelines'
 * test_invariants.py to what is left.
 *
 * Usage, from frontend/ after `npx nuxt prepare`:
 *   run() { npx tsx --tsconfig .nuxt/tsconfig.server.json scripts/migrate/remove-twin-ties.ts "$@"; }
 *   run                                    # dry run, emulator
 *   run --prod                             # dry run, PRODUCTION
 *   run --prod --commit                    # apply, prints the receipt
 *   run --undo <receipt> --prod --commit   # put them back
 *   ... --receipts <folder>                # not ~/.cache/koryta/twin-ties
 */

const AUTHOR = "migration:remove-twin-ties";

/** The types whose pair is all they say. */
const TIES = Object.keys(EDGE_SEMANTICS).filter(
  (type) => EDGE_SEMANTICS[type]!.kind === "state",
);

/** Whether a field says something of the tie: not when an old upload stamped
 * the document with who wrote it and when. */
const says = (field: string) =>
  field !== "update_time" && field !== "update_user";

function keptFirst(a: StoredEdge, b: StoredEdge): number {
  const draft = ({ data }: StoredEdge) => (data.published === true ? 0 : 1);
  const other = ({ id, data }: StoredEdge) =>
    id === edgeDocumentId(data as EdgeLike) ? 0 : 1;
  return draft(a) - draft(b) || other(a) - other(b) || byId(a, b);
}

/** What to do with every tie among `edges` stored more than once. */
export function planTies(edges: readonly StoredEdge[]): {
  plans: RunPlan[];
  skipped: SkippedRun[];
} {
  const ties = new Map<string, StoredEdge[]>();
  for (const edge of edges) {
    if (!TIES.includes(String(edge.data.type))) continue;
    if (edge.data.deleted === true) continue;
    const tie = edgeIdentity(edge.data as EdgeLike);
    ties.set(tie, [...(ties.get(tie) ?? []), edge]);
  }

  const plans: RunPlan[] = [];
  const skipped: SkippedRun[] = [];
  for (const tie of [...ties.keys()].sort()) {
    const [keep, ...others] = ties.get(tie)!.sort(keptFirst);
    if (!keep || others.length === 0) continue;
    // A tie has no office and no start; what says which it is, is its type.
    const what = {
      personId: String(keep.data.source),
      office: String(keep.data.type),
      startDate: "",
    };
    const skip = (reason: string) =>
      skipped.push({
        reason,
        ...what,
        ids: ties.get(tie)!.map(({ id }) => id),
      });
    if (others.some((copy) => disagree(keep.data, copy.data, says))) {
      skip("copies disagree");
      continue;
    }
    const folded = fold(keep, others, { says });
    if (folded === "draft would learn") skip(folded);
    else plans.push({ ...what, placeId: String(keep.data.target), ...folded });
  }
  return { plans, skipped };
}

type Receipt = { target: string; at: string; ties: CommitReceipt[] };

/** Saves a receipt under `folder`, whole before every commit. */
function savingTo(folder: string, target: string) {
  const at = new Date().toISOString();
  const file = join(folder, `${target}-${at.replaceAll(":", "")}.json`);
  const ties: CommitReceipt[] = [];
  return (receipt: CommitReceipt) => {
    if (ties.length === 0) {
      mkdirSync(folder, { recursive: true });
      console.log(`Receipt: ${file}`);
    }
    ties.push(receipt);
    const whole: Receipt = { target, at, ties };
    writeFileSync(`${file}.part`, JSON.stringify(whole));
    renameSync(`${file}.part`, file);
  };
}

async function remove(
  db: Firestore,
  save: ((receipt: CommitReceipt) => void) | undefined,
): Promise<void> {
  const found = await db.collection("edges").where("type", "in", TIES).get();
  const stored = new Map(found.docs.map((doc) => [doc.id, doc.data()]));
  const { plans, skipped } = planTies(
    found.docs.map((doc) => ({ id: doc.id, data: doc.data() })),
  );
  const { ready, held, pendingOnRemoved } = await holdBack(db, plans, stored);
  const names = await namesOf(
    db,
    [...plans, ...skipped].flatMap((plan) =>
      "placeId" in plan ? [plan.personId, plan.placeId] : [plan.personId],
    ),
  );
  const nameOf = (id: string) => `${names.get(id) ?? id} (${id})`;

  const going = ready.flatMap((plan) => plan.remove);
  const copies = going.length;
  const waiting = going.flatMap((id) => pendingOnRemoved.get(id) ?? []).length;
  console.log(
    `${found.size} ties stored, ${ready.length} more than once: ` +
      `${copies} copies to remove, ${waiting} revisions waiting on them to reject`,
  );
  for (const plan of ready) {
    const learnt = Object.entries(plan.learns).map(
      ([field, value]) => `${field} ${JSON.stringify(value)}`,
    );
    console.log(
      `  ${plan.office} ${nameOf(plan.personId)} -> ${nameOf(plan.placeId)}: ` +
        `keep ${plan.keep} (${plan.published ? "live" : "draft"}), ` +
        `remove ${plan.remove.join(", ")}` +
        (learnt.length > 0 ? `; learns ${learnt.join(", ")}` : ""),
    );
  }
  if (skipped.length + held.length > 0) console.log("\nLeft for a person:");
  for (const { reason, office, personId, ids } of skipped) {
    console.log(
      `  ${reason}: ${office} ${nameOf(personId)}: ${ids.join(", ")}`,
    );
  }
  for (const { plan, why } of held) {
    console.log(`  ${why}: ${plan.office} ${nameOf(plan.personId)}`);
  }

  if (!save) {
    reportRemaining({ ties: ready.length, copies });
    console.log("\nDry run. Re-run with --commit to apply.");
    return;
  }
  for (const plan of ready) {
    const { batch, commit } = recording(db);
    writeFold(
      db,
      batch,
      AUTHOR,
      plan,
      stored,
      pendingOnRemoved,
      `Duplikat: to samo powiązanie jest zapisane drugi raz. Zostaje powiązanie ${plan.keep}.`,
      `Zastąpiona: to samo mówi powiązanie ${plan.keep}.`,
    );
    const name = names.get(plan.placeId) ?? plan.placeId;
    await commit({ page: plan.placeId, name }, save);
  }
  console.log(
    `\nRemoved ${copies} copies. Re-run the dry run: it must report 0.`,
  );
}

async function putBack(
  db: Firestore,
  { ties }: Receipt,
  commit: boolean,
): Promise<void> {
  let back = 0;
  for (const receipt of ties) {
    const { work, back: found, kept } = await undoing(db, receipt);
    for (const { path, why } of kept) {
      console.log(`  ${receipt.name}: ${path} ${why}, left alone`);
    }
    if (found === 0) continue;
    if (commit) {
      const { page, name } = receipt;
      await work.commit({ page, name }, () => {});
    }
    back++;
  }
  console.log(`${commit ? "Put back" : "Would put back"} ${back} ties.`);
  if (!commit) reportRemaining({ ties: back });
}

async function main() {
  const { values } = parseArgs({
    options: {
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
      undo: { type: "string" },
      receipts: {
        type: "string",
        default: join(homedir(), ".cache/koryta/twin-ties"),
      },
    },
  });
  const { prod, commit, undo, receipts } = values;
  if (!prod) {
    process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  const app = initializeApp({ projectId: "koryta-pl" });
  const db = getFirestore(app, "koryta-pl");
  const target = prod ? "PRODUCTION" : "emulator";
  console.log(`${target}, ${commit ? "writing" : "dry run"}`);
  if (undo) {
    const receipt = JSON.parse(readFileSync(undo, "utf8")) as Receipt;
    if (receipt.target !== target) {
      throw new Error(`That receipt is from ${receipt.target}, not ${target}`);
    }
    await putBack(db, receipt, commit);
  } else {
    await remove(db, commit ? savingTo(receipts, target) : undefined);
  }
}

// Importable by the tests, which check the planning without Firestore.
if (process.argv[1]?.endsWith("remove-twin-ties.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
