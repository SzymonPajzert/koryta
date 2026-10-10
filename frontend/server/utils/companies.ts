import type { DocumentSnapshot, Firestore } from "firebase-admin/firestore";
import { resolveMergedNode } from "./merge";

/** Whether a page is out of use: removed, or merged into another. Both keep
 * their document, so a query on a field they still carry finds them. */
export function isRetiredPage(data: Record<string, unknown>): boolean {
  if (data.deleted === true) return true;
  return typeof data.merged_into === "string" && data.merged_into !== "";
}

/** The company page a KRS number names, or undefined when the site has none.
 * Both ingests look a company up by its number here.
 *
 * 1. The first page with the number still in use, in document id order. Two
 *    of them are for a merge to settle, not a lookup.
 * 2. Failing that, the page a merged-away one went into.
 * 3. Failing that, the first page with it however retired. A company whose
 *    only page was removed is still one the site knows: answering nothing
 *    would have the company ingest make it a fresh, published page the next
 *    night.
 *
 * `isRetiredPage` on the answer tells the last case from the others. */
export async function lookupCompanyByKrs(
  db: Firestore,
  krs: string,
): Promise<DocumentSnapshot | undefined> {
  const snapshot = await db
    .collection("nodes")
    .where("krsNumber", "==", krs)
    .get();

  const live = snapshot.docs.find((doc) => !isRetiredPage(doc.data()));
  if (live) return live;

  for (const doc of snapshot.docs) {
    const next = doc.data().merged_into;
    if (typeof next !== "string" || !next) continue;
    const { snapshot: survivor } = await resolveMergedNode(db, next);
    if (survivor?.exists && !isRetiredPage(survivor.data() ?? {})) {
      return survivor;
    }
  }
  return snapshot.docs[0];
}
