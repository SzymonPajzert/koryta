import { describe, it, expect, vi } from "vitest";
import { dropDraftStats, publicCopy } from "../../../server/utils/fetch";

// Hoisted above the import: fetch.ts defines its cached functions at load.
vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedFunction = (fn: any) => fn;
});

describe("dropDraftStats", () => {
  it("does not count the województwo markers as hidden ties", () => {
    const node = {
      name: "Anna Nowak",
      stats: {
        edges: {
          all: {
            targetNodeIds: ["teryt1465", "teryt1261", "woj:14", "woj:12"],
          },
          approved: { targetNodeIds: ["teryt1465", "woj:14"] },
        },
      },
    };

    const shown = dropDraftStats(node);

    expect(shown.stats.edges).toEqual({
      approved: { targetNodeIds: ["teryt1465", "woj:14"] },
      hiddenTargets: 1,
    });
    // The cached original is left as it was.
    expect(node.stats.edges).toHaveProperty("all");
  });

  it("reads arrays stored as maps the same way", () => {
    const shown = dropDraftStats({
      stats: {
        edges: {
          all: { targetNodeIds: { 0: "teryt1261", 1: "woj:12" } },
          approved: { targetNodeIds: [] },
        },
      },
    });
    expect(shown.stats.edges).toMatchObject({ hiddenTargets: 1 });
  });

  // One of them is over the relations nobody has approved too.
  it("takes off the lines the search box draws", () => {
    const node = {
      stats: {
        isApproved: true,
        searchLine: {
          approved: { what: "WODNIK", ties: ["company-1"] },
          all: { where: "Mielec", what: "Rada miasta", ties: ["teryt1811"] },
        },
      },
    };

    expect(dropDraftStats(node)).toEqual({ stats: { isApproved: true } });
    expect(node.stats).toHaveProperty("searchLine");
  });

  it("takes off how many people the page reaches, drafts among them", () => {
    const powiat = { stats: { people: 40, nodeGroupSize: 139 } };

    expect(dropDraftStats(powiat)).toEqual({ stats: { people: 40 } });
    expect(powiat.stats.nodeGroupSize).toBe(139);
  });
});

describe("publicCopy", () => {
  it("names none of the accounts that worked on the page", () => {
    const uid = "uidWspolpracownika0000000001";
    const node = {
      name: "Anna Nowak",
      published: true,
      user: uid,
      update_user: uid,
      update_time: "2026-10-01T12:00:00.000Z",
      votes: { interesting: { [uid]: 1 } },
      revision_id: `revisions/proposal_person-1_${uid}_1`,
      revisions: { latest_id: `proposal_person-1_${uid}_1`, total: 1 },
      needs_split: {
        reason: "Dwie osoby o jednym nazwisku.",
        at: "2026-10-02T12:00:00.000Z",
        user: uid,
      },
    };

    expect(publicCopy(node)).toEqual({
      name: "Anna Nowak",
      published: true,
      update_time: "2026-10-01T12:00:00.000Z",
      needs_split: { at: "2026-10-02T12:00:00.000Z" },
    });
    // The cached original is left as it was.
    expect(node).toHaveProperty("user", uid);
  });

  it("leaves out the unpublished relations too", () => {
    const all = { targetNodeIds: ["company-1"] };
    const approved = { targetNodeIds: [] };

    expect(publicCopy({ stats: { edges: { all, approved } } })).toEqual({
      stats: { edges: { approved, hiddenTargets: 1 } },
    });
  });
});
