import type { Firestore, WriteBatch } from "firebase-admin/firestore";
import { CONTENT_CHANGED_AT } from "~~/shared/lastmod";
import { recordAudit } from "./audit";

/** Puts a page on the site in `batch`, or takes it off, as somebody's
 * decision: an admin's press (/api/nodes/publish), or a list the owner has
 * read (scripts/ops/publish-people.ts).
 *
 * Its relations are the caller's: none may be live while one of its ends is a
 * draft, so they go down with the page or before it, and up with it or after.
 */
export function setPagePublished(
  db: Firestore,
  batch: WriteBatch,
  pageId: string,
  published: boolean,
  user: { uid: string },
): void {
  batch.update(db.collection("nodes").doc(pageId), {
    published,
    // Publishing writes no revision, so nothing else dates the change: without
    // this the sitemap gives a page that went up today the date of the import
    // that made it (shared/lastmod.ts).
    [CONTENT_CHANGED_AT]: new Date().toISOString(),
  });
  // The page keeps only the answer: this is who gave it, and when.
  recordAudit(
    db,
    {
      action: published ? "publish" : "unpublish",
      collection: "nodes",
      target_id: pageId,
      user: user.uid,
    },
    batch,
  );
}
