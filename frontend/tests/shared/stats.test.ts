import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  calculateExperience,
  computeVoteStats,
  computeEdgeStats,
  computeNodeStats,
  isCurrentPost,
  isPublicEmployment,
  pipelineContribution,
  PUBLISH_CHANCE_MODEL,
} from "~~/shared/stats";
import type { Edge, VoteDocument, Note } from "~~/shared/model";
import type { UnpaidSeats } from "~~/shared/companyBodies";

/** A hospital's rada społeczna: the seats on the organ are not posts. */
const hospitalSeats = new Map<string, UnpaidSeats>([
  ["szpital", "supervisory"],
]);

describe("shared/stats.ts", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // Set a consistent 'now' so calculations are deterministic
    vi.setSystemTime(new Date("2024-01-01T00:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("calculateExperience", () => {
    it("should return 0 for empty edges", () => {
      expect(calculateExperience([])).toBe(0);
    });

    it("should ignore non-employed edges", () => {
      const edges: Edge[] = [
        { type: "connection", source: "a", target: "b" } as Edge,
        { type: "election", source: "a", target: "c" } as Edge,
      ];
      expect(calculateExperience(edges)).toBe(0);
    });

    it("should calculate years of experience correctly based on dates", () => {
      const edges: Edge[] = [
        {
          type: "employed",
          start_date: "2020-01-01T00:00:00Z",
          end_date: "2021-01-01T00:00:00Z",
        } as Edge,
      ];
      // 1 year = 365 or 366 days. The function uses 30.44 days/month.
      // 366 days / 30.44 = 12.02 months -> 1.0 years
      expect(calculateExperience(edges)).toBeCloseTo(1.0, 1);
    });

    it("should assume current date if end_date is missing", () => {
      const edges: Edge[] = [
        {
          type: "employed",
          start_date: "2023-01-01T00:00:00Z",
        } as Edge,
      ];
      // From 2023-01-01 to 2024-01-01 is 1 year.
      expect(calculateExperience(edges)).toBeCloseTo(0.9, 1);
    });

    it("should correctly handle overlapping employment periods", () => {
      const edges: Edge[] = [
        {
          type: "employed",
          start_date: "2020-01-01T00:00:00Z",
          end_date: "2022-01-01T00:00:00Z",
        } as Edge,
        {
          type: "employed", // Fully overlapping inside
          start_date: "2020-06-01T00:00:00Z",
          end_date: "2021-06-01T00:00:00Z",
        } as Edge,
        {
          type: "employed", // Overlapping tail end
          start_date: "2021-06-01T00:00:00Z",
          end_date: "2023-01-01T00:00:00Z",
        } as Edge,
      ];
      // Total span is 2020-01-01 to 2023-01-01. That's exactly 3 years (1096 days).
      // 1096 / 30.44 = 36 months -> 3.0 years
      expect(calculateExperience(edges)).toBeCloseTo(3.0, 1);
    });

    it("should correctly handle non-overlapping employment periods", () => {
      const edges: Edge[] = [
        {
          type: "employed",
          start_date: "2020-01-01T00:00:00Z",
          end_date: "2021-01-01T00:00:00Z", // 366 days
        } as Edge,
        {
          type: "employed",
          start_date: "2022-01-01T00:00:00Z",
          end_date: "2023-01-01T00:00:00Z", // 365 days
        } as Edge,
      ];
      // Total span is 366 + 365 = 731 days
      // 731 / 30.44 = 24.01 months -> 2.0 years
      expect(calculateExperience(edges)).toBeCloseTo(2.0, 1);
    });
  });

  describe("computeVoteStats", () => {
    it("should aggregate votes across categories", () => {
      const votes: VoteDocument[] = [
        {
          categoryVotes: { interesting: 1, quality: 1, other: 5 },
        } as unknown as VoteDocument,
        {
          categoryVotes: { interesting: -1, other: 2 },
        } as unknown as VoteDocument,
      ];

      const stats = computeVoteStats(votes, undefined);
      expect(stats.interesting).toBe(0);
      expect(stats.quality).toBe(1);
      expect(stats.other).toBe(7);
    });

    it("should handle empty votes with default keys", () => {
      const nothing = { interesting: 0, quality: 0, humanVoted: false };
      expect(computeVoteStats([], undefined)).toEqual(nothing);
      expect(computeVoteStats([], {})).toEqual(nothing);
    });

    it("takes the best model rather than summing them", () => {
      // Five models agreeing that somebody is a 4 is one dataset seen five
      // ways, not five voters — summing would put them at 20 on a 1-5 scale.
      const stats = computeVoteStats([], {
        pipeline: 2,
        "pipeline-pagerank": 4,
        "pipeline-turnover": 1,
      });

      expect(stats.interesting).toBe(4);
      expect(stats.humanVoted).toBe(false);
    });

    it("adds the best model's score on top of the human votes", () => {
      const stats = computeVoteStats(
        [
          { userUid: "aB3xYz", categoryVotes: { interesting: 3 } },
          { userUid: "cD4wVu", categoryVotes: { interesting: 2 } },
        ] as unknown as VoteDocument[],
        { "pipeline-together": 5, "pipeline-capture": 1 },
      );

      expect(stats.interesting).toBe(3 + 2 + 5);
      expect(stats.humanVoted).toBe(true);
    });

    it("counts the publication chance instead of the best model", () => {
      // Decision on 2026-11-20: the chance a person gets published is the
      // pipeline's number; a 5 from another model is one of its reasons.
      const models = { "pipeline-pagerank": 5, [PUBLISH_CHANCE_MODEL]: 2 };
      const stats = computeVoteStats(
        [
          { userUid: "aB3xYz", categoryVotes: { interesting: 1 } },
        ] as unknown as VoteDocument[],
        models,
      );

      expect(stats.interesting).toBe(1 + 2);
      expect(stats.models).toEqual(models);
    });

    it("falls back to the best model where the chance is not scored yet", () => {
      expect(
        pipelineContribution({ "pipeline-pagerank": 4, pipeline: 2 }),
      ).toBe(4);
      expect(pipelineContribution({})).toBeUndefined();
      expect(pipelineContribution(undefined)).toBeUndefined();
    });

    it("reads nothing off a document a model wrote", () => {
      // The scores were stored as votes too until December 2026, and the page
      // is what says them now: an old document is neither a person's vote nor
      // a newer score.
      const stats = computeVoteStats(
        [
          {
            userUid: "pipeline-pagerank",
            nodeId: "n1",
            categoryVotes: { interesting: 5, quality: 5 },
            updatedAt: "2026-08-01T00:00:00.000Z",
          },
        ],
        { "pipeline-pagerank": 2 },
      );

      expect(stats).toEqual({
        interesting: 2,
        quality: 0,
        humanVoted: false,
        models: { "pipeline-pagerank": 2 },
      });
    });

    it("counts the people who voted, not the votes they cast", () => {
      // The total cannot say whether a 4 is four models agreeing or one reader
      // insisting; this is the number that tells them apart.
      const stats = computeVoteStats(
        [
          { userUid: "aB3xYz", categoryVotes: { interesting: 3 } },
          { userUid: "cD4wVu", categoryVotes: { interesting: 1 } },
        ] as unknown as VoteDocument[],
        { "pipeline-capture": 5 },
      );

      expect(stats.humanCount).toBe(2);
    });

    it("counts one person voting twice as one voter", () => {
      // One reader casting a verdict in two categories is one person who
      // looked, which is what the count is meant to answer.
      const stats = computeVoteStats(
        [
          { userUid: "aB3xYz", categoryVotes: { interesting: 3 } },
          { userUid: "aB3xYz", categoryVotes: { quality: -1 } },
        ] as unknown as VoteDocument[],
        undefined,
      );

      expect(stats.humanCount).toBe(1);
    });

    it("leaves humanCount off a node no person has voted on", () => {
      // Absent rather than 0: firestore cannot query for a field that is not
      // there, and writing a 0 onto every node to say nothing happened is a
      // migration with no reader.
      const stats = computeVoteStats([], { "pipeline-capture": 5 });

      expect(stats.humanCount).toBeUndefined();
    });

    it("dates the page by the last vote a person cast", () => {
      const stats = computeVoteStats(
        [
          {
            userUid: "aB3xYz",
            categoryVotes: { interesting: 1 },
            updatedAt: "2026-02-01T00:00:00.000Z",
          },
          {
            userUid: "cD4wVu",
            categoryVotes: { interesting: 1 },
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ] as unknown as VoteDocument[],
        { "pipeline-pagerank": 5 },
      );

      expect(stats.lastVotedAt).toBe("2026-02-01T00:00:00.000Z");
    });
  });

  describe("computeEdgeStats", () => {
    it("should partition all vs approved edges and extract target arrays", () => {
      const edges: Edge[] = [
        { target: "node1", type: "connection" } as Edge, // hidden
        { target: "node2", type: "employed", published: true } as Edge, // public
        { target: "node3", type: "election" } as Edge, // hidden election
        { target: "node4", type: "election", published: true } as Edge, // public election
      ];

      const stats = computeEdgeStats(edges, new Set(["node2"]));

      // 'all' expectations
      expect(stats.all.targetNodeIds).toEqual([
        "node1",
        "node2",
        "node3",
        "node4",
      ]);

      // 'approved' expectations
      expect(stats.approved.targetNodeIds).toEqual(["node2", "node4"]);
    });

    it("names the województwo of every region a node is tied to, in each list", () => {
      const edges: Edge[] = [
        // A run in Warsaw, published, and a hidden one in Kraków.
        { target: "teryt1465", type: "election", published: true } as Edge,
        { target: "teryt1261", type: "election" } as Edge,
        // A current job at a company seated in a Radom gmina.
        {
          target: "company1",
          type: "employed",
          published: true,
          start_date: "2020-01-01",
        } as Edge,
      ];

      const stats = computeEdgeStats(edges, new Set(["company1"]), {
        company1: ["teryt1425011"],
      });

      expect(stats.all.targetNodeIds).toEqual([
        "teryt1465",
        "teryt1261",
        "company1",
        "teryt1425011",
        "woj:14",
        "woj:12",
      ]);
      expect(stats.approved.targetNodeIds).toEqual([
        "teryt1465",
        "company1",
        "teryt1425011",
        "woj:14",
      ]);
      expect(stats.approved.currentlyEmployedTargetNodeIds).toEqual([
        "company1",
        "teryt1425011",
        "woj:14",
      ]);
    });

    it("should include transitive targets for companies", () => {
      const edges: Edge[] = [
        { target: "company1", type: "employed", published: true } as Edge,
        { target: "company2", type: "employed" } as Edge, // hidden
      ];

      const transitiveTargets = {
        company1: ["region-A", "region-B"],
        company2: ["region-C"],
      };

      const stats = computeEdgeStats(
        edges,
        new Set(["company1", "company2"]),
        transitiveTargets,
      );

      // 'all' expectations should include all companies and their regions
      expect(stats.all.targetNodeIds).toEqual([
        "company1",
        "region-A",
        "region-B",
        "company2",
        "region-C",
      ]);

      // 'approved' expectations should only include approved companies and their regions
      expect(stats.approved.targetNodeIds).toEqual([
        "company1",
        "region-A",
        "region-B",
      ]);
    });

    it("should count experience and latest employment only in public companies", () => {
      const edges: Edge[] = [
        {
          target: "public-co",
          type: "employed",
          start_date: "2020-01-01T00:00:00Z",
          end_date: "2021-01-01T00:00:00Z",
        } as Edge,
        {
          // More recent, but private — must not win the latest-employment date
          target: "private-co",
          type: "employed",
          start_date: "2022-01-01T00:00:00Z",
          end_date: "2023-01-01T00:00:00Z",
        } as Edge,
      ];

      const stats = computeEdgeStats(edges, new Set(["public-co"]));

      expect(stats.all.latestEmploymentStart).toBe("2020-01-01");
      expect(stats.all.experienceMonths).toBeCloseTo(1.0, 1);
      // Both companies are still reachable targets, only the metrics are filtered
      expect(stats.all.targetNodeIds).toEqual(["public-co", "private-co"]);
    });

    it("should report no experience when every company is private", () => {
      const edges: Edge[] = [
        {
          target: "private-co",
          type: "employed",
          start_date: "2020-01-01T00:00:00Z",
          end_date: "2021-01-01T00:00:00Z",
        } as Edge,
      ];

      const stats = computeEdgeStats(edges, new Set());

      expect(stats.all.latestEmploymentStart).toBeNull();
      expect(stats.all.experienceMonths).toBe(0);
    });

    it("should treat only public companies as current employment", () => {
      const edges: Edge[] = [
        // Ongoing, but private
        { target: "private-co", type: "employed" } as Edge,
        {
          target: "public-co",
          type: "employed",
          start_date: "2020-01-01T00:00:00Z",
          end_date: "2021-01-01T00:00:00Z",
        } as Edge,
      ];

      const stats = computeEdgeStats(edges, new Set(["public-co"]));

      expect(stats.all.currentlyEmployed).toBe(false);
      expect(stats.all.currentlyEmployedTargetNodeIds).toEqual([]);
    });

    it("should list only public companies as current employers", () => {
      const edges: Edge[] = [
        { target: "public-co", type: "employed" } as Edge,
        { target: "private-co", type: "employed" } as Edge,
      ];

      const stats = computeEdgeStats(edges, new Set(["public-co"]), {
        "public-co": ["region-A"],
        "private-co": ["region-B"],
      });

      expect(stats.all.currentlyEmployed).toBe(true);
      expect(stats.all.currentlyEmployedTargetNodeIds).toEqual([
        "public-co",
        "region-A",
      ]);
    });

    it("should ignore non-employment edges pointing at public companies", () => {
      const edges: Edge[] = [
        {
          target: "public-co",
          type: "election",
          start_date: "2023-01-01T00:00:00Z",
        } as Edge,
      ];

      const stats = computeEdgeStats(edges, new Set(["public-co"]));

      expect(stats.all.latestEmploymentStart).toBeNull();
      expect(stats.all.experienceMonths).toBe(0);
    });

    describe("seats on an unpaid supervisory organ", () => {
      // How the 892 stored SPZOZ seats look: a public hospital, an `employed`
      // edge, and the role every supervisory seat carries whatever the organ
      // is really called.
      const councilSeat = {
        target: "szpital",
        type: "employed",
        name: "Rada Nadzorcza",
        start_date: "2024-01-01T00:00:00Z",
      } as Edge;

      it("drops them from every employment number", () => {
        const edges: Edge[] = [
          councilSeat,
          {
            target: "public-co",
            type: "employed",
            name: "Zarząd",
            start_date: "2020-01-01T00:00:00Z",
            end_date: "2021-01-01T00:00:00Z",
          } as Edge,
        ];

        const stats = computeEdgeStats(
          edges,
          new Set(["szpital", "public-co"]),
          {},
          hospitalSeats,
        );

        // The 2024 seat is the most recent thing this person did, and it must
        // not be what the „Ostatnie zatrudnienie" column reports.
        expect(stats.all.latestEmploymentStart).toBe("2020-01-01");
        expect(stats.all.experienceMonths).toBeCloseTo(1.0, 1);
        expect(stats.all.currentlyEmployed).toBe(false);
        expect(stats.all.currentlyEmployedTargetNodeIds).toEqual([]);
      });

      it("leaves the hospital reachable as a target", () => {
        const stats = computeEdgeStats(
          [councilSeat],
          new Set(["szpital"]),
          {},
          hospitalSeats,
        );

        // The seat is still a fact about the person, so they stay in the
        // hospital's „Firmy" column and on the graph. Only the counters change.
        expect(stats.all.targetNodeIds).toEqual(["szpital"]);
      });

      it("keeps a management post at the same hospital", () => {
        // The register lists an SPZOZ's kierownik as its representation, which
        // rejestr.io reports as a board seat: 16 stored `Zarząd` edges point at
        // these hospitals, and every one of them is a salaried director.
        const edges: Edge[] = [
          {
            target: "szpital",
            type: "employed",
            name: "Zarząd",
            start_date: "2024-01-01T00:00:00Z",
          } as Edge,
        ];

        const stats = computeEdgeStats(
          edges,
          new Set(["szpital"]),
          {},
          hospitalSeats,
        );

        expect(stats.all.latestEmploymentStart).toBe("2024-01-01");
        expect(stats.all.currentlyEmployed).toBe(true);
      });

      it("keeps the same seat at a company with an ordinary board", () => {
        const stats = computeEdgeStats(
          [{ ...councilSeat, target: "public-co" } as Edge],
          new Set(["public-co"]),
          {},
          hospitalSeats,
        );

        expect(stats.all.latestEmploymentStart).toBe("2024-01-01");
      });

      it("counts everything when no caller worked the organs out", () => {
        const stats = computeEdgeStats([councilSeat], new Set(["szpital"]));

        expect(stats.all.latestEmploymentStart).toBe("2024-01-01");
      });

      // `isPublicEmployment` is the same rule for one edge and the company's
      // node, for a caller asking whether a page has any such post at all
      // (the declarations automation, and the order its readers' queue is in).
      // Checked side by side with `computeEdgeStats`, since two expressions of
      // one rule are two things that can drift apart.
      describe("the same rule, one edge at a time", () => {
        const szpital = { isPublic: true, supervisoryBody: "rada-spoleczna" };

        it("agrees that the seat is no post and the job at it is", () => {
          expect(isPublicEmployment(councilSeat, szpital)).toBe(false);
          expect(
            isPublicEmployment({ ...councilSeat, name: "Zarząd" }, szpital),
          ).toBe(true);
          expect(
            computeEdgeStats(
              [councilSeat],
              new Set(["szpital"]),
              {},
              hospitalSeats,
            ).all.latestEmploymentStart,
          ).toBe(null);
        });

        it("counts the seat where nobody worked the organ out", () => {
          expect(isPublicEmployment(councilSeat, { isPublic: true })).toBe(
            true,
          );
        });

        it("asks for a company somebody has shown to be public", () => {
          expect(isPublicEmployment(councilSeat, { isPublic: false })).toBe(
            false,
          );
          expect(isPublicEmployment(councilSeat, {})).toBe(false);
          expect(isPublicEmployment(councilSeat, undefined)).toBe(false);
        });

        it("is about employment and nothing else on the page", () => {
          expect(
            isPublicEmployment(
              { ...councilSeat, type: "election", name: "kandydatura" },
              { isPublic: true },
            ),
          ).toBe(false);
        });
      });
    });

    describe("posts at a place whose statute pays nobody", () => {
      // An association of gminy: its board is the mayors of its members, and
      // its statute pays none of them (`Company.paidSeats`).
      const board = {
        target: "zwiazek",
        type: "employed",
        name: "Zarząd",
        start_date: "2024-01-01T00:00:00Z",
      } as Edge;
      const audit = { ...board, name: "Rada Nadzorcza" } as Edge;
      const unpaid = new Map<string, UnpaidSeats>([["zwiazek", "all"]]);

      it("drops every post there, the board's too", () => {
        const stats = computeEdgeStats(
          [board, audit],
          new Set(["zwiazek"]),
          {},
          unpaid,
        );

        expect(stats.all.latestEmploymentStart).toBe(null);
        expect(stats.all.currentlyEmployed).toBe(false);
        expect(stats.all.currentlyEmployedTargetNodeIds).toEqual([]);
        // Still a fact about the person: the place stays a target.
        expect(stats.all.targetNodeIds).toEqual(["zwiazek"]);
      });

      it("agrees one edge at a time", () => {
        const zwiazek = { isPublic: true, paidSeats: false };
        expect(isPublicEmployment(board, zwiazek)).toBe(false);
        expect(isPublicEmployment(audit, zwiazek)).toBe(false);
      });

      it("counts a rada społeczna that its statute pays", () => {
        const szpital = {
          isPublic: true,
          supervisoryBody: "rada-spoleczna",
          paidSeats: true,
        };
        expect(
          isPublicEmployment({ ...audit, target: "szpital" }, szpital),
        ).toBe(true);
      });
    });

    it("counts no mandate as a job, however long it was held", () => {
      const job = {
        type: "employed",
        source: "osoba",
        target: "spolka",
        start_date: "2020-01-01",
        end_date: "2021-01-01",
        published: true,
      } as Edge;
      const run = {
        type: "election",
        source: "osoba",
        target: "teryt1465",
        position: "Rada powiatu",
        start_date: "2018-01-01",
        published: true,
      } as Edge;
      const places = new Set(["spolka", "teryt1465"]);
      const numbers = (...edges: Edge[]) => {
        const { all, approved } = computeEdgeStats(edges, places);
        // What the elections filter reads is about the seat, and nothing else.
        return [all, approved].map(({ elections: _, ...rest }) => rest);
      };

      const lost = numbers(job, run);
      expect(lost[0]).toMatchObject({ currentlyEmployed: false });
      for (const mandate of [
        { elected: true },
        { elected: true, end_date: "2022-05-31", end_reason: "śmierć" },
        { elected: true, seat_from: "2022-06-14" },
        { elected: true, end_reason: "nieznany" },
      ]) {
        expect(numbers(job, { ...run, ...mandate })).toEqual(lost);
      }
    });

    describe("removed relations", () => {
      // A relation an admin deleted, or one a merge collapsed into the
      // survivor's copy, keeps its document with `deleted: true`. The
      // `approved` scope dropped it through `pageIsPublic`; the `all` scope -
      // what a logged-in editor's table is filtered and sorted by - did not.
      const deletedJob = {
        target: "szpital",
        type: "employed",
        published: true,
        deleted: true,
        start_date: "2024-01-01",
      } as Edge;

      it("leaves a deleted relation out of both scopes", () => {
        const stats = computeEdgeStats([deletedJob], new Set(["szpital"]));

        expect(stats.all.targetNodeIds).toEqual([]);
        expect(stats.all.currentlyEmployed).toBe(false);
        expect(stats.all.latestEmploymentStart).toBe(null);
        expect(stats.all.currentlyEmployedTargetNodeIds).toEqual([]);
        expect(stats.approved.targetNodeIds).toEqual([]);
      });

      it("does not carry a deleted seat's region into the targets", () => {
        const stats = computeEdgeStats(
          [{ target: "company1", type: "seat", deleted: true } as Edge],
          new Set(),
          { company1: ["region-A"] },
        );

        expect(stats.all.targetNodeIds).toEqual([]);
        expect(stats.all.seatNodeIds).toEqual([]);
      });

      it("still counts the relations that were left alone", () => {
        const stats = computeEdgeStats(
          [
            deletedJob,
            {
              target: "szpital",
              type: "employed",
              published: true,
              start_date: "2020-01-01",
            } as Edge,
          ],
          new Set(["szpital"]),
        );

        expect(stats.all.targetNodeIds).toEqual(["szpital"]);
        expect(stats.all.latestEmploymentStart).toBe("2020-01-01");
      });
    });
  });

  describe("computeNodeStats", () => {
    it("should compose all stats and sum up note sources", () => {
      const edges: Edge[] = [{ type: "connection", target: "t1" } as Edge];
      const notes: Note[] = [
        { sources: ["s1", "s2"] } as Note,
        { sources: ["s3"] } as Note,
        {} as Note, // No sources
      ];
      const votes: VoteDocument[] = [
        { categoryVotes: { quality: 5 } } as unknown as VoteDocument,
      ];

      const transitiveTargets = {
        t1: ["region-XYZ"],
      };

      const stats = computeNodeStats(
        true,
        edges,
        notes,
        votes,
        { "pipeline-pagerank": 3 },
        new Set(),
        transitiveTargets,
      );

      expect(stats.isApproved).toBe(true);
      expect(stats.notesCount).toBe(3);
      expect(stats.votes).toMatchObject({
        quality: 5,
        interesting: 3,
        models: { "pipeline-pagerank": 3 },
      });
      expect(stats.edges.all.targetNodeIds).toEqual(["t1", "region-XYZ"]);
    });

    it("counts no note a robot filed: it is nobody's look at the page", () => {
      const note = (userUid: string, entries: number) =>
        ({
          userUid,
          nodeId: "p1",
          sources: Array.from({ length: entries }, () => ({ note: "x" })),
        }) as Note;
      const counted = (...notes: Note[]) =>
        computeNodeStats(false, [], notes, [], undefined, new Set()).notesCount;

      expect(counted(note("pipeline-declarations", 3))).toBe(0);
      expect(counted(note("pipeline-declarations", 3), note("reader", 2))).toBe(
        2,
      );
    });

    /** Zero rather than absent: /eksploruj/tabela orders by this field, and
     * Firestore drops a document that does not carry it instead of sorting it
     * last - so a person with no facts has to say so to stay in the table. */
    it("carries the facts count, zero included", () => {
      const empty = computeNodeStats(true, [], [], [], undefined, new Set());
      expect(empty.factsCount).toBe(0);

      const counted = computeNodeStats(
        true,
        [],
        [],
        [],
        undefined,
        new Set(),
        {},
        new Set(),
        4,
      );
      expect(counted.factsCount).toBe(4);
    });
  });

  describe("computeEdgeStats, the elections a node stood in", () => {
    const run = (fields: Partial<Edge>) =>
      ({
        type: "election",
        source: "p1",
        target: "teryt22",
        start_date: "2023-01-01",
        position: "Sejm",
        ...fields,
      }) as Edge;

    it("lists each election once, and a guest's only from published runs", () => {
      const stats = computeEdgeStats(
        [
          run({ published: true }),
          run({ position: "Senat" }),
          run({ start_date: "2024-01-01", position: "Rada miasta" }),
        ],
        new Set(),
        {},
        new Set(),
        "p1",
      );

      expect(stats.all.elections).toEqual(["local-2024", "parliament-2023"]);
      expect(stats.approved.elections).toEqual(["parliament-2023"]);
    });

    it("forgets a run somebody has removed", () => {
      const stats = computeEdgeStats(
        [run({ published: true, deleted: true } as Partial<Edge>)],
        new Set(),
        {},
        new Set(),
        "p1",
      );

      expect(stats.all.elections).toEqual([]);
      expect(stats.approved.elections).toEqual([]);
    });

    /** /api/stats/computeNodes hands a node its edges from both ends, so a
     * region gets every candidacy filed in it. Those are not its runs. */
    it("counts only the node's own runs", () => {
      const stats = computeEdgeStats(
        [run({ source: "p2", published: true })],
        new Set(),
        {},
        new Set(),
        "teryt22",
      );

      expect(stats.all.elections).toEqual([]);
    });
  });

  describe("computeEdgeStats, what became of a node in each election", () => {
    const run = (fields: Partial<Edge>) =>
      ({
        type: "election",
        source: "p1",
        target: "teryt22",
        start_date: "2024-01-01",
        position: "Rada miasta",
        published: true,
        ...fields,
      }) as Edge;
    const elections = (edges: Edge[]) =>
      computeEdgeStats(edges, new Set(), {}, new Map(), "p1");

    /** The question is whether the election gave them a seat: a council
     * won and a mayoralty lost on the same day is a win. */
    it("files an election any run won as won", () => {
      const stats = elections([
        run({ elected: true }),
        run({ position: "Prezydent", elected: false }),
      ]);

      expect(stats.all.elections).toEqual(["local-2024", "local-2024:won"]);
    });

    it("files one as lost only when every run is a recorded loss", () => {
      expect(
        elections([
          run({ elected: false }),
          run({ position: "Prezydent", elected: false }),
        ]).all.elections,
      ).toEqual(["local-2024", "local-2024:lost"]);

      // A run with no result says nothing, so it keeps the election off the
      // „lost” list: not knowing is not losing.
      expect(
        elections([run({ elected: false }), run({ position: "Prezydent" })]).all
          .elections,
      ).toEqual(["local-2024"]);
    });

    it("gives a guest only what published runs say", () => {
      const stats = elections([
        run({ elected: false }),
        run({ position: "Prezydent", elected: true, published: false }),
      ]);

      expect(stats.all.elections).toEqual(["local-2024", "local-2024:won"]);
      expect(stats.approved.elections).toEqual([
        "local-2024",
        "local-2024:lost",
      ]);
    });
  });
});

describe("isCurrentPost", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-10-29T12:00:00Z"));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("holds a job with no end date, or one still ahead", () => {
    expect(isCurrentPost({ type: "employed" })).toBe(true);
    expect(isCurrentPost({ type: "employed", end_date: null })).toBe(true);
    expect(isCurrentPost({ type: "employed", end_date: "2027-01-01" })).toBe(
      true,
    );
  });

  it("does not hold one that has ended, or anything but a job", () => {
    expect(isCurrentPost({ type: "employed", end_date: "2026-06-25" })).toBe(
      false,
    );
    expect(isCurrentPost({ type: "election" })).toBe(false);
  });

  it("does not hold a job whose end date it cannot read", () => {
    expect(isCurrentPost({ type: "employed", end_date: "wkrótce" })).toBe(
      false,
    );
  });
});
