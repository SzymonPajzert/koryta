import { describe, it, expect } from "vitest";
import { seededVotes } from "../../scripts/seedVotes";
import { computeVoteStats } from "../../shared/stats";
import nodes from "../../scripts/nodes.json";

describe("seededVotes", () => {
  it("writes the model scores scripts/nodes.json claims, as pipeline votes", () => {
    const rows = seededVotes(nodes);
    expect(rows).toEqual({
      "nowePerson1_pipeline-facts": {
        nodeId: "nowePerson1",
        userUid: "pipeline-facts",
        categoryVotes: { interesting: 3 },
      },
      "nowePerson1_pipeline-pagerank": {
        nodeId: "nowePerson1",
        userUid: "pipeline-pagerank",
        categoryVotes: { interesting: 2 },
      },
    });
    // What node_stats derives from them is what the fixture says.
    const derived = computeVoteStats(Object.values(rows));
    expect(derived).toMatchObject({
      interesting: 3,
      humanVoted: false,
      models: { "pipeline-facts": 3, "pipeline-pagerank": 2 },
    });
  });

  it("refuses a claim the rows would not add up to", () => {
    expect(() =>
      seededVotes({
        a: {
          stats: { votes: { interesting: 5, models: { "pipeline-x": 2 } } },
        },
      }),
    ).toThrow(/interesting is 5/);
    expect(() =>
      seededVotes({
        a: { stats: { votes: { interesting: 0, humanVoted: true } } },
      }),
    ).toThrow(/humanVoted/);
  });
});
