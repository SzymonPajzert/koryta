import { onDocumentWritten } from "firebase-functions/v2/firestore";
import * as logger from "firebase-functions/logger";
import { getFirestore } from "firebase-admin/firestore";
import { initializeApp, getApps } from "firebase-admin/app";
import { computeVoteStats, isPipelineUid } from "./stats";
import type { VoteDocument } from "./model";

// Ensure the Firebase Admin SDK is initialized
if (getApps().length === 0) {
  initializeApp();
}

export const onVoteWritten = onDocumentWritten(
  {
    document: "votes/{voteId}",
    database: "koryta-pl",
    region: "europe-west1",
  },
  async (event) => {
    const data = event.data?.after.exists
      ? event.data.after.data()
      : event.data?.before.exists
        ? event.data.before.data()
        : null;

    if (!data) return;

    // A scoring model's document, from when the scores were stored as votes
    // too. The page alone holds them now, so neither a write of one nor its
    // deletion changes the page.
    if (isPipelineUid(data.userUid)) return;

    const target = data.extractionId
      ? {
          collection: "extractions",
          field: "extractionId",
          id: data.extractionId,
        }
      : data.nodeId
        ? { collection: "nodes", field: "nodeId", id: data.nodeId }
        : null;

    if (!target) {
      logger.warn(
        `Vote ${event.params.voteId} sets neither nodeId nor extractionId; skipping aggregation`,
      );
      return;
    }

    const db = getFirestore("koryta-pl");
    const page = db.collection(target.collection).doc(target.id);
    const cast = db.collection("votes").where(target.field, "==", target.id);

    try {
      // One transaction, because the models' scores are read off the page and
      // written back with the count: a score the night's import writes in
      // between would be lost.
      await db.runTransaction(async (tx) => {
        const [stored, votes] = await Promise.all([tx.get(page), tx.get(cast)]);
        tx.update(page, {
          "stats.votes": computeVoteStats(
            votes.docs.map((doc) => doc.data() as VoteDocument),
            stored.get("stats.votes.models"),
          ),
        });
      });

      logger.info(
        `Recalculated stats.votes for ${target.collection}/${target.id}`,
      );
    } catch (error) {
      logger.error(
        `Error recalculating stats.votes for ${target.collection}/${target.id}`,
        error,
      );
    }
  },
);
