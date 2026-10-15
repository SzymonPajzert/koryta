import { getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { requireAdmin } from "~~/server/utils/auth";
import { refuseOnTrial } from "~~/server/utils/trialAdmins";
import { removeEdgeInBatch } from "~~/server/utils/edgeRemoval";
import { fileRemovalParties } from "~~/server/utils/pageParties";
import type { Edge } from "~~/shared/model";
import { z } from "zod";

const bodyValidator = z.object({
  edge_id: z.string().min(1),
  reason: z.string().trim().min(1, "Powód usunięcia jest wymagany"),
});

export type EdgeDeleted = {
  edge_id: string;
  deleted: true;
  /** The removal revision written for it, or null when the edge was already
   * gone and nothing new was recorded. */
  revision_id: string | null;
};

/** Takes one relation off the graph, on an administrator's own authority.
 *
 * The reviewed route - propose, queue, approve - is the right one for a claim
 * somebody disagrees with. This is for a relation that is not a claim at all:
 * two people merged into one node bring their employers with them, and the
 * relations that came off the wrong half assert something nobody ever said.
 * Making an admin file a proposal against themselves to clear one adds a queue
 * entry and a second click, and the verdict was never in doubt.
 *
 * A soft delete, like every other removal here - see `removeEdgeInBatch`,
 * which writes it.
 */
export default defineEventHandler(async (event): Promise<EdgeDeleted> => {
  const body = await readValidatedBody(event, (body) =>
    bodyValidator.parse(body),
  );

  const user = await requireAdmin(event);
  const db = getFirestore(getApp(), "koryta-pl");

  const edgeRef = db.collection("edges").doc(body.edge_id);
  const snapshot = await edgeRef.get();
  if (!snapshot.exists) {
    throw createError({
      statusCode: 404,
      message: `Nie ma powiązania o id: ${body.edge_id}`,
    });
  }

  const data = snapshot.data() ?? {};
  // Idempotent rather than a 409: two admins clearing the same bad merge, or
  // one double-clicking, both mean the relation is gone. Writing a second
  // removal revision would only add a duplicate to its history.
  if (data.deleted === true) {
    return { edge_id: body.edge_id, deleted: true, revision_id: null };
  }
  // No proposal says a relation should go, so an administrator on trial takes
  // off drafts alone (decision on 2026-12-29).
  if (data.published === true) {
    await refuseOnTrial(
      user,
      "W okresie próbnym powiązanie widoczne na stronie usuwa inny administrator.",
    );
  }

  // The removal itself - the revision, the audit entry, the facts promoted into
  // it - is `removeEdgeInBatch`, which `remove-namesake-jobs.ts` shares.
  const batch = db.batch();
  const { revisionId } = await removeEdgeInBatch(
    db,
    batch,
    user,
    edgeRef,
    data,
    body.reason,
  );

  // A candidacy taken off as somebody else's takes off the parties only it gave
  // the page (decision on 2026-11-28), in the same commit.
  await fileRemovalParties(
    db,
    batch,
    user,
    { id: edgeRef.id, data: data as Edge },
    body.reason,
  );

  await batch.commit();

  // The entity and graph endpoints are cached per handler for six hours, so a
  // relation removed now would otherwise stay on the page for the rest of the
  // day. Same clear as /api/edges/publish.
  await useStorage("cache").clear("nitro:handlers");

  return { edge_id: body.edge_id, deleted: true, revision_id: revisionId };
});
