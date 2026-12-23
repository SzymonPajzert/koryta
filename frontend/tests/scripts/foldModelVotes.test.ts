import { describe, expect, it } from "vitest";
import {
  checkVerdict,
  compare,
  HELD_BY,
  isUndated,
  lostTheirScores,
  modelVote,
  provenDate,
  withoutCheck,
  type ModelVote,
} from "../../scripts/migrate/fold-model-votes";
import { computeVoteStats } from "../../shared/stats";
import type { VoteDocument } from "../../shared/model";

const score = (extra: Record<string, unknown> = {}) => ({
  nodeId: "person",
  userUid: "pipeline-pagerank",
  categoryVotes: { interesting: 4 },
  ...extra,
});

describe("modelVote", () => {
  it("reads a model's document as the score it stands for", () => {
    expect(modelVote("person_pipeline-pagerank", score())).toEqual({
      id: "person_pipeline-pagerank",
      nodeId: "person",
      model: "pipeline-pagerank",
      score: 4,
    });
  });

  it("leaves a person's vote alone, and anything it does not understand", () => {
    for (const other of [
      { userUid: "aB3xYz" },
      { userUid: undefined },
      { nodeId: undefined },
      { nodeId: "", extractionId: "fact" },
      { categoryVotes: undefined },
      { categoryVotes: { quality: 1 } },
      { categoryVotes: { interesting: 4, quality: 1 } },
    ]) {
      expect(modelVote("x", score(other)), JSON.stringify(other)).toBe(
        undefined,
      );
    }
  });
});

describe("the dates", () => {
  it("are for votes people cast on something, and dated nowhere", () => {
    const vote = { nodeId: "person", userUid: "aB3xYz", categoryVotes: {} };

    expect(isUndated(vote)).toBe(true);
    expect(isUndated({ ...vote, updatedAt: "2026-06-01T10:00:00.000Z" })).toBe(
      false,
    );
    expect(isUndated(score())).toBe(false);
    // The format from before 2025, which names nobody and nothing.
    expect(isUndated({ scores: {}, reference: {} })).toBe(false);
  });

  it("are when the document was made, or the export that already held it", () => {
    expect(provenDate(new Date("2026-04-23T18:01:02.003Z"))).toBe(
      "2026-04-23T18:01:02.003Z",
    );
    // Filed again by the merge of two pages, months after it was cast.
    expect(provenDate(new Date("2026-08-31T19:33:07.544Z"))).toBe(HELD_BY);
  });
});

describe("compare", () => {
  it("keeps apart the documents whose page does not say the same", () => {
    const vote = (nodeId: string, value: number): ModelVote => ({
      id: `${nodeId}_pipeline`,
      nodeId,
      model: "pipeline",
      score: value,
    });
    const pages: Record<string, Record<string, number>> = {
      same: { pipeline: 4 },
      changed: { pipeline: 2 },
      taken: { "pipeline-facts": 4 },
    };

    const { same, other } = compare(
      ["same", "changed", "taken", "gone"].map((id) => vote(id, 4)),
      (nodeId) => pages[nodeId],
    );

    expect(same.map((one) => one.nodeId)).toEqual(["same"]);
    expect(other.map((one) => one.nodeId)).toEqual([
      "changed",
      "taken",
      "gone",
    ]);
  });
});

describe("lostTheirScores", () => {
  const votes = (count: number) =>
    Array.from({ length: count }, (_, i): ModelVote => ({
      id: `${i}_pipeline`,
      nodeId: `${i}`,
      model: "pipeline",
      score: 1,
    }));

  it("tells pages emptied from pages the nights have changed", () => {
    expect(lostTheirScores({ same: votes(370), other: votes(30) })).toBe(false);
    expect(lostTheirScores({ same: votes(0), other: votes(400) })).toBe(true);
    // What is left at the end, or was put back from a receipt.
    expect(lostTheirScores({ same: [], other: votes(8) })).toBe(false);
  });
});

describe("checkVerdict", () => {
  const asked = {
    humanVoted: true,
    models: { "pipeline-check": 0 },
    asked: 1_798_000_000_000,
  };
  const votes = [
    { userUid: "aB3xYz", extractionId: "fact", categoryVotes: { correct: 1 } },
  ] as unknown as VoteDocument[];

  it("waits until the trigger has counted the fact again", () => {
    expect(checkVerdict(asked)).toBe("waiting");
  });

  it("knows the trigger that hands the page's scores back", () => {
    expect(checkVerdict(computeVoteStats(votes, asked.models))).toBe("new");
  });

  it("knows the one that counts them from the documents", () => {
    expect(checkVerdict(computeVoteStats(votes, undefined))).toBe("old");
    expect(checkVerdict(undefined)).toBe("old");
  });
});

describe("withoutCheck", () => {
  it("drops what a check cut short left on the fact, and nothing else", () => {
    const count = { humanVoted: true, lastVotedAt: "2026-06-01T10:00:00.000Z" };
    expect(
      withoutCheck({ ...count, asked: 1, models: { "pipeline-check": 0 } }),
    ).toEqual(count);

    const scored = { ...count, models: { pipeline: 4 } };
    expect(withoutCheck(scored)).toEqual(scored);
  });
});
