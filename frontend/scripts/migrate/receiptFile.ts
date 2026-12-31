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

/** Saves the pages of a run in `file` under `head`, whole at each of them, so
 * that a run cut short leaves a receipt that can be read. */
function saving<Page>(file: string, head: object) {
  const pages: Page[] = [];
  return (page: Page) => {
    pages.push(page);
    writeFileSync(`${file}.part`, JSON.stringify({ ...head, pages }));
    renameSync(`${file}.part`, file);
  };
}

/** Saves a receipt under `folder`, whole before every commit. */
export function savingTo(folder: string, target: string) {
  const at = new Date().toISOString();
  const file = join(folder, `${target}-${at.replaceAll(":", "")}.json`);
  const head: Omit<RunReceipt, "pages"> = { target, at };
  const save = saving<CommitReceipt>(file, head);
  let named = false;
  return (receipt: CommitReceipt) => {
    if (!named) {
      mkdirSync(folder, { recursive: true });
      console.log(`Receipt: ${file}`);
      named = true;
    }
    save(receipt);
  };
}

/** A receipt beside the list at `path`: `head`, then the pages in the order
 * they are saved. */
export function receiptBeside<Page>(path: string, head: object) {
  const at = new Date().toISOString();
  const stamp = at.replace(/\D/g, "").slice(0, 14);
  const file = `${path.replace(/\.json$/, "")}-receipt-${stamp}.json`;
  const write = saving<Page>(file, { ...head, at });
  let written = false;
  return {
    save: (page: Page) => {
      write(page);
      written = true;
    },
    /** Names the file, where there is one. */
    say: () => {
      if (written) console.log(`Receipt: ${file}`);
    },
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
