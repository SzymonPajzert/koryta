import type { Firestore } from "firebase-admin/firestore";
import type { VoteDocument } from "~~/shared/model";

/** What every scoring model's uid starts with (`isPipelineUid`), and the
 * first text past all that start so. */
const MODEL_UIDS = "pipeline";
const PAST_MODEL_UIDS = "pipelinf";

/** These fields of the votes people cast, without the documents the scoring
 * models wrote while their scores were stored as votes too: 138,408 of the
 * 140,506 on 2026-12-23.
 *
 * Told apart by the uid and not by `updatedAt`, which no model wrote: 63 of
 * the votes people cast in the spring of 2026 lacked it as well. */
export async function peoplesVotes(
  db: Firestore,
  fields: string[],
): Promise<VoteDocument[]> {
  const votes = db.collection("votes").select(...fields);
  const either = await Promise.all([
    votes.where("userUid", "<", MODEL_UIDS).get(),
    votes.where("userUid", ">=", PAST_MODEL_UIDS).get(),
  ]);
  return either.flatMap(({ docs }) =>
    docs.map((doc) => doc.data() as VoteDocument),
  );
}
