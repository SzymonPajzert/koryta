import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Firestore } from "firebase-admin/firestore";
import { undoing, type CommitReceipt } from "./receipt";
import { reportRemaining } from "./remaining";

/** The receipt of a run that goes page by page, on disk, and its undo. */
export type RunReceipt = {
  target: string;
  at: string;
  pages: CommitReceipt[];
};

/** Saves a receipt under `folder`, whole before every commit. */
export function savingTo(folder: string, target: string) {
  const at = new Date().toISOString();
  const file = join(folder, `${target}-${at.replaceAll(":", "")}.json`);
  const pages: CommitReceipt[] = [];
  return (receipt: CommitReceipt) => {
    if (pages.length === 0) {
      mkdirSync(folder, { recursive: true });
      console.log(`Receipt: ${file}`);
    }
    pages.push(receipt);
    const whole: RunReceipt = { target, at, pages };
    writeFileSync(`${file}.part`, JSON.stringify(whole));
    renameSync(`${file}.part`, file);
  };
}

/** Puts back what the receipt names, the last commit first. */
export async function undoRun(
  db: Firestore,
  file: string,
  target: string,
  commit: boolean,
): Promise<void> {
  const receipt = JSON.parse(readFileSync(file, "utf8")) as RunReceipt;
  if (receipt.target !== target) {
    throw new Error(`That receipt is from ${receipt.target}, not ${target}`);
  }
  let documents = 0;
  for (const page of receipt.pages.toReversed()) {
    const { work, back, kept } = await undoing(db, page);
    for (const { path, why } of kept) {
      console.log(`  ${page.name}: ${path} ${why}, left alone`);
    }
    if (back === 0) continue;
    if (commit) {
      await work.commit({ page: page.page, name: page.name }, () => {});
    }
    documents += back;
  }
  console.log(
    `${commit ? "Put back" : "Would put back"} ${documents} documents.`,
  );
  if (!commit) reportRemaining({ documents });
}
