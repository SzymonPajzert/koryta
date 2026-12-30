import { getFirestore } from "firebase-admin/firestore";
import type { DocumentReference, Firestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { requireAdmin } from "~~/server/utils/auth";
import { refuseOwnOnTrial } from "~~/server/utils/trialAdmins";
import { afterHandPublication } from "~~/server/utils/declarationDecisions";
import {
  applyRevision,
  relationEnds,
  revisionTargetRef,
} from "~~/server/utils/revisions";
import { notifyRevisionReviewed } from "~~/server/utils/revisionNotifications";
import { resolveEdgeEndpoints } from "~~/server/utils/edgePublication";
import { forgetQueued } from "~~/server/utils/queueScan";
import { fileApprovedParties } from "~~/server/utils/pageParties";
import { BLOG_EDITOR_ONLY } from "~~/shared/blog";
import { isBlogPostNode, type Edge, type Revision } from "~~/shared/model";
import { z } from "zod";

const bodyValidator = z.object({
  revision_id: z.string(),
  /** Publish the target in the same step. Left out, approving changes what the
   * page says without changing who can see it. */
  publish: z.boolean().optional(),
  /** The fields the reviewer agreed to lose. An approval that erases any
   * other answers 409 with all of them under `data.erased`. */
  overwriteNewer: z.array(z.string()).optional(),
});

/** Refuses to leave an edge published while one of its ends is a draft.
 *
 * Only edges are checked, and only when the write would end with the edge
 * live: published by it, or live already and kept so. The pages are the ones
 * the edge joins after it (`relationEnds`), not the ones the revision names.
 */
async function assertEdgeRevisionPublishable(
  db: Firestore,
  revisionRef: DocumentReference,
  revision: Partial<Revision>,
  publish: boolean | undefined,
): Promise<void> {
  const targetRef = revisionTargetRef(db, {
    ...revision,
    id: revisionRef.id,
  } as Parameters<typeof revisionTargetRef>[1]);
  if (targetRef.parent.id !== "edges") return;
  // A removal leaves nothing live, whatever became of the ends.
  if ((revision.data as { deleted?: unknown }).deleted === true) return;

  const stored = (await targetRef.get()).data() ?? {};
  const willBePublished = publish ?? stored.published === true;
  if (!willBePublished) return;

  const { source, target } = relationEnds(stored, revision.data);
  if (!source || !target) return;

  const endpoints = await resolveEdgeEndpoints(db, [
    { id: targetRef.id, source, target },
  ]);
  const state = endpoints.get(targetRef.id);
  if (state?.publishable) return;

  const names = (state?.blockedBy ?? []).map((node) => node.name ?? node.id);
  throw createError({
    statusCode: 400,
    message: `Nie można opublikować powiązania, którego druga strona nie jest opublikowana: ${names.join(
      ", ",
    )}.`,
  });
}

/** Makes a revision the approved one for its node or edge.
 *
 * Until this existed, `revision_id` was only ever written as a side effect of
 * an ingest writing a revision of its own, so nothing a person suggested could
 * be accepted. Approving is idempotent: re-approving the revision a target
 * already points at rewrites the same snapshot.
 *
 * Answers 409 where the snapshot lacks fields the target holds now, naming
 * them, unless `overwriteNewer` names them all (see `applyRevision`).
 */
export default defineEventHandler(async (event) => {
  const body = await readValidatedBody(event, (body) =>
    bodyValidator.parse(body),
  );
  const user = await requireAdmin(event);

  const db = getFirestore(getApp(), "koryta-pl");
  const revisionRef = db.collection("revisions").doc(body.revision_id);
  const revisionSnap = await revisionRef.get();
  if (!revisionSnap.exists) {
    throw createError({
      statusCode: 404,
      message: `Nie ma rewizji o id=${body.revision_id}`,
    });
  }

  // `data` is required by the type but not by anything that wrote these
  // documents, and applying a revision that has none would blank the target.
  const revision = revisionSnap.data() as Partial<Revision>;
  if (!revision.data) {
    throw createError({
      statusCode: 422,
      message: `Rewizja ${body.revision_id} nie ma danych do zatwierdzenia.`,
    });
  }
  await refuseOwnOnTrial(user, [revision.update_user]);
  // Applied from here, an old text of a post would skip the editor's checks
  // of its address and markdown; to bring one back, save it in the editor.
  if (isBlogPostNode(revision.data)) {
    throw createError({ statusCode: 409, message: BLOG_EDITOR_ONLY });
  }

  // Approving an edge revision can leave it published two ways: because the
  // caller asked, or because the edge was already live and `applyRevision`
  // carries that across. Either one has to answer to the rule that a relation
  // never outlives its endpoints.
  await assertEdgeRevisionPublishable(db, revisionRef, revision, body.publish);

  // A person's page this approval takes from draft to public is a publication
  // by hand, as on /api/nodes/publish: it closes the page's declaration hold.
  const before =
    body.publish === true
      ? (
          await revisionTargetRef(db, { ...revision, id: revisionRef.id }).get()
        ).data()
      : undefined;

  const { targetRef, published } = await applyRevision(
    db,
    revisionRef,
    revision as Revision,
    user,
    { publish: body.publish, overwriteNewer: body.overwriteNewer },
  );

  // The node and entity endpoints are cached per handler, so a page approved
  // now would otherwise keep serving its previous answer.
  await useStorage("cache").clear("nitro:handlers");
  forgetQueued(body.revision_id, "approved");

  if (
    published &&
    before?.type === "person" &&
    before.published !== true &&
    targetRef.parent.id === "nodes"
  ) {
    await afterHandPublication(db, targetRef.id, user.uid, true);
  }

  // A live candidacy's parties join its page's (decision on 2026-11-28), as
  // when /api/edges/publish puts one up.
  if (published && targetRef.parent.id === "edges") {
    const edge = await targetRef.get();
    if (edge.exists) {
      await fileApprovedParties(db, user, [
        { id: targetRef.id, data: edge.data() as Edge },
      ]);
    }
  }

  await notifyRevisionReviewed(db, {
    decision: "approved",
    revisionId: body.revision_id,
    revision,
    targetRef,
    published,
    reviewerUid: user.uid,
    siteUrl: useRuntimeConfig(event).public.siteUrl,
  });

  return {
    revision_id: body.revision_id,
    id: targetRef.id,
    collection: targetRef.parent.id,
    published,
  };
});
