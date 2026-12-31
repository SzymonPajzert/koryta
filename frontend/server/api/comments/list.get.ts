import { getFirestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { setResponseHeader } from "h3";
import type { Comment } from "~~/shared/model";
import { getUser } from "~~/server/utils/auth";

/** The comments under a page, or with `onlyLeads` the ones about no page,
 * oldest first.
 *
 * Signed in only, as the places that draw them are: a comment carries its
 * author's account and name, and some are tips about somebody. Never cached,
 * so that its author finds it there right after posting it. */
export default defineEventHandler(async (event) => {
  await getUser(event);
  setResponseHeader(event, "Cache-Control", "private, no-store");
  const query = getQuery(event);
  const db = getFirestore(getApp(), "koryta-pl");

  let collectionRef = db.collection("comments") as FirebaseFirestore.Query;

  if (query.onlyLeads === "true") {
    collectionRef = collectionRef
      .where("nodeId", "==", null)
      .where("edgeId", "==", null);
  } else if (query.nodeId) {
    collectionRef = collectionRef.where("nodeId", "==", query.nodeId);
  } else if (query.edgeId) {
    collectionRef = collectionRef.where("edgeId", "==", query.edgeId);
  } else {
    return [];
  }

  const snapshot = await collectionRef.limit(50).get();
  const comments = snapshot.docs.map(
    (doc) => ({ id: doc.id, ...doc.data() }) as Comment,
  );

  // Sort in memory - oldest first for conversation flow
  comments.sort(
    (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime(),
  );

  return comments;
});
