import { getFirestore } from "firebase-admin/firestore";
import type { Firestore } from "firebase-admin/firestore";
import { getApp } from "firebase-admin/app";
import { z } from "zod";
import { getUser, requireDatascience } from "~~/server/utils/auth";
import type { VoteDocument } from "~~/shared/model";
import { computeVoteStats, isPipelineUid } from "~~/shared/stats";

/** `SCORES_A_REQUEST` in data/pipelines/src/uploader.py. */
const MAX_SCORES = 500;
/** Pages written at a time. Each is a transaction of its own. */
const CONCURRENCY = 25;

const scoresRequestSchema = z.object({
  /** The uid the model goes by, `pipeline-pagerank` and so on. One that does
   * not read as a model's would count as a person looking at the page. */
  model: z.string().refine(isPipelineUid, "not a scoring model's uid"),
  scores: z
    .array(
      z.object({
        nodeId: z.string().regex(/^[^/]+$/),
        /** Null takes the model's score off the page. */
        score: z.number().int().min(1).max(5).nullable(),
      }),
    )
    .min(1)
    .max(MAX_SCORES),
});

export type ScoresIngestResult = {
  /** Scores the pages did not have, or had another of. */
  written: number;
  /** Scores taken off a page. */
  retracted: number;
  /** Pages that said so already. */
  unchanged: number;
  /** Ids no page has. */
  missing: string[];
};

/**
 * One scoring model's scores, onto the people's pages: `stats.votes.models`,
 * and with it the total the queue goes by. The page is the only place that
 * holds them (decision on 2026-12-23).
 *
 * The caller sends what changed, since a write that changes nothing still
 * costs; a page that says so already is only read.
 */
export default defineEventHandler(
  async (event): Promise<ScoresIngestResult> => {
    requireDatascience(await getUser(event));
    const { model, scores } = await readValidatedBody(event, (raw) =>
      scoresRequestSchema.parse(raw),
    );

    const db = getFirestore(getApp(), "koryta-pl");
    const result: ScoresIngestResult = {
      written: 0,
      retracted: 0,
      unchanged: 0,
      missing: [],
    };
    for (let i = 0; i < scores.length; i += CONCURRENCY) {
      await Promise.all(
        scores.slice(i, i + CONCURRENCY).map(async ({ nodeId, score }) => {
          const outcome = await setScore(db, nodeId, model, score);
          if (outcome === "missing") result.missing.push(nodeId);
          else result[outcome]++;
        }),
      );
    }
    return result;
  },
);

/** Sets one model's score on one page, or takes it off, and counts the page's
 * total again. In a transaction, as in `onVoteWritten`
 * (functions/src/votes.ts): either may be writing the page at that moment. */
async function setScore(
  db: Firestore,
  nodeId: string,
  model: string,
  score: number | null,
): Promise<"written" | "retracted" | "unchanged" | "missing"> {
  const page = db.collection("nodes").doc(nodeId);
  return db.runTransaction(async (tx) => {
    const [stored] = await tx.getAll(page, { fieldMask: ["stats.votes"] });
    if (!stored?.exists) return "missing";

    const onPage: Record<string, number> =
      stored.get("stats.votes.models") ?? {};
    if ((onPage[model] ?? null) === score) return "unchanged";
    const { [model]: _before, ...models } = onPage;
    if (score !== null) models[model] = score;

    // Hardly any scored page has a vote on it: the models leave a person
    // somebody has looked at alone.
    const votes = stored.get("stats.votes.humanVoted")
      ? await tx.get(db.collection("votes").where("nodeId", "==", nodeId))
      : undefined;
    tx.update(page, {
      "stats.votes": computeVoteStats(
        votes?.docs.map((doc) => doc.data() as VoteDocument) ?? [],
        models,
      ),
    });
    return score === null ? "retracted" : "written";
  });
}
