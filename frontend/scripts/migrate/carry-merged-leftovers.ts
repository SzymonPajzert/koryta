import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { resolveMergedNode } from "../../server/utils/merge";
import { carryLeftovers, leftoversOn } from "../../server/utils/mergeLeftovers";
import { recording, type CommitReceipt } from "./receipt";
import { savingTo, undoRun } from "./receiptFile";
import { reportRemaining } from "./remaining";

/**
 * Move the notes and the article facts that merges left on the page that went.
 *
 * Until 2026-12-31 a merge carried relations, votes and fields, but not what
 * hangs on a page by its id. A reader is sent on to the page that stays, which
 * asks for notes and facts by its own id, so nobody saw these again: 18 notes
 * and 54 facts on 177 merged pages on that day's export.
 *
 * /api/nodes/merge carries them now, and so does remove-namesake-jobs.ts. A
 * script that merges through `applyNodeMerge` alone does not, so run this after
 * it; with nothing left behind it writes nothing.
 *
 * Every page is saved to a receipt before it is written, and `--undo` puts back
 * what a receipt names. The receipts hold people's notes: they stay outside the
 * repository.
 *
 * Usage, from frontend/ after `npx nuxt prepare`:
 *   run() { npx tsx --tsconfig .nuxt/tsconfig.server.json scripts/migrate/carry-merged-leftovers.ts "$@"; }
 *   run                                    # dry run, emulator
 *   run --prod                             # dry run, PRODUCTION
 *   run --prod --commit                    # apply, prints the receipt
 *   run --undo <receipt> --prod --commit   # put them back
 *   ... --receipts <folder>                # not ~/.cache/koryta/merged-leftovers
 */

async function carry(
  db: Firestore,
  save: ((receipt: CommitReceipt) => void) | undefined,
): Promise<void> {
  const merged = await db
    .collection("nodes")
    .where("merged_into", ">", "")
    .select("name")
    .get();
  const total = { pages: 0, notes: 0, facts: 0 };
  for (const { id } of merged.docs) {
    const left = await leftoversOn(db, id);
    if (left.notes.length + left.facts.length === 0) continue;
    const stays = await resolveMergedNode(db, id);
    const name = stays.snapshot?.data()?.name as string | undefined;
    if (stays.id === id || !name) {
      console.log(`  ${id}: the page it was merged into is gone, left alone`);
      continue;
    }
    total.pages++;
    total.notes += left.notes.length;
    total.facts += left.facts.length;
    console.log(
      `  ${name} (${id} -> ${stays.id}): ` +
        `${left.notes.length} notes, ${left.facts.length} facts`,
    );
    if (!save) continue;
    await carryLeftovers(db, left, { id: stays.id, name }, () => {
      const { batch, commit } = recording(db);
      return { batch, commit: () => commit({ page: stays.id, name }, save) };
    });
  }
  console.log(
    `\n${merged.size} merged pages. ${save ? "Moved" : "Would move"} ` +
      `${total.notes} notes and ${total.facts} facts of ${total.pages}.`,
  );
  if (save) return;
  reportRemaining({ notes: total.notes, facts: total.facts });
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
        default: join(homedir(), ".cache/koryta/merged-leftovers"),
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
    await undoRun(db, undo, target, commit);
  } else {
    await carry(db, commit ? savingTo(receipts, target) : undefined);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
