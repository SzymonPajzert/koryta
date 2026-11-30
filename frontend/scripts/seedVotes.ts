import { computeVoteStats } from "../shared/stats";
import type { VoteDocument } from "../shared/model";

type SeededNode = {
  stats?: {
    votes?: {
      interesting?: number;
      humanVoted?: boolean;
      models?: Record<string, number>;
    };
  };
};

/**
 * The vote rows behind the `stats.votes` scripts/nodes.json gives a node.
 *
 * A node's vote counts are derived from the `votes` table (node_stats), so a
 * fixture's `stats.votes` alone left the table and /eksploruj/nowe at 0. Each
 * model score becomes the row a pipeline upload writes
 * (`applyPipelineVotesPg`), under the id `voteDocId` gives it. The fixture
 * claims no human votes, so none are made, and a claim the rows would not add
 * up to stops the seed rather than seeding two different numbers.
 */
export function seededVotes(
  nodes: Record<string, SeededNode>,
): Record<string, VoteDocument> {
  const rows: Record<string, VoteDocument> = {};
  for (const [nodeId, node] of Object.entries(nodes)) {
    const claimed = node.stats?.votes;
    if (!claimed) continue;
    const own = Object.entries(claimed.models ?? {}).map(
      ([model, score]) =>
        ({
          nodeId,
          userUid: model,
          categoryVotes: { interesting: score },
        }) as VoteDocument,
    );
    if (claimed.humanVoted) {
      throw new Error(
        `${nodeId}: the seed makes no human votes to back humanVoted`,
      );
    }
    const derived = computeVoteStats(own);
    if ((derived.interesting ?? 0) !== (claimed.interesting ?? 0)) {
      throw new Error(
        `${nodeId}: stats.votes.interesting is ${claimed.interesting}, its model scores add up to ${derived.interesting}`,
      );
    }
    for (const vote of own) rows[`${nodeId}_${vote.userUid}`] = vote;
  }
  return rows;
}
