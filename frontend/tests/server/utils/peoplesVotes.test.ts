import { describe, expect, it } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import { peoplesVotes } from "../../../server/utils/peoplesVotes";
import { inRange } from "../range";

/** The uids whose votes come back out of a collection holding one of each. */
async function votersOf(uids: (string | undefined)[]): Promise<string[]> {
  const db = {
    collection: (name: string) => {
      expect(name).toBe("votes");
      return {
        select: () => ({
          where: (field: string, op: string, bound: string) => {
            expect(field).toBe("userUid");
            return {
              get: async () => ({
                docs: uids
                  .filter((uid) => inRange(uid, op, bound))
                  .map((userUid) => ({ data: () => ({ userUid }) })),
              }),
            };
          },
        }),
      };
    },
  };
  const votes = await peoplesVotes(db as unknown as Firestore, ["userUid"]);
  return votes.map((vote) => vote.userUid);
}

describe("peoplesVotes", () => {
  it("reads no document a scoring model wrote", async () => {
    expect(
      await votersOf([
        "pipeline",
        "pipeline-pagerank",
        "pipeline-publishable",
        "pipeline-deepseek-v4-flash-investigator-v0",
        // The format from before 2025 names nobody.
        undefined,
      ]),
    ).toEqual([]);
  });

  it("reads everybody else's, once each", async () => {
    // Firebase uids are digits and letters of both cases.
    const people = [
      "0aB3xYzHumanLookingUid000001",
      "ZaB3xYzHumanLookingUid000001",
      "aaB3xYzHumanLookingUid000001",
      "pZB3xYzHumanLookingUid000001",
      "pipB3xYzHumanLookingUid00001",
      "pzB3xYzHumanLookingUid000001",
      "zaB3xYzHumanLookingUid000001",
    ];

    expect(await votersOf([...people, "pipeline"])).toEqual(people);
  });
});
