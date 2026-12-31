import type { Firestore, WriteBatch } from "firebase-admin/firestore";
import { CONTENT_CHANGED_AT } from "~~/shared/lastmod";
import { recordAudit } from "./audit";

/** Puts a page on the site in `batch`, or takes it off, as somebody's
 * decision: an admin's press (/api/nodes/publish), or a list or a plan
 * somebody has read (scripts/ops/publish-people.ts,
 * scripts/migrate/remove-namesake-jobs.ts).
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
    // This change is the largest one a page ever undergoes, and it is the one
    // the document records least: `published` is a boolean the next decision
    // overwrites, and publishing writes no revision, so
    // `revisions.latest_time` does not move either. Without this a page that
    // reached the public today would advertise in the sitemap the date of the
    // bulk ingest that created it - for most of the company pages, a 41-minute
    // window on 2026-08-29. One more key on a write that was happening anyway,
    // so it costs no operation. See shared/lastmod.ts.
    [CONTENT_CHANGED_AT]: new Date().toISOString(),
  });
  // The page keeps only the answer, so without this nothing said who gave it
  // or when - the one decision that settles what the public sees was the one
  // decision leaving no trace.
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
