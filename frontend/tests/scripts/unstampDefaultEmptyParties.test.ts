import { describe, it, expect } from "vitest";
import {
  decide,
  partiesNamed,
  proposalsToUnpin,
  type NodeFacts,
  type RevisionFacts,
} from "../../scripts/migrate/unstamp-default-empty-parties";

function node(overrides: Partial<NodeFacts> = {}): NodeFacts {
  return { parties: [], pinned: true, gone: false, ...overrides };
}

function revision(
  id: string,
  overrides: Partial<RevisionFacts> = {},
): RevisionFacts {
  return { id, parties: [], pinned: false, ...overrides };
}

describe("decide", () => {
  it("unmarks the empty list a page was created with", () => {
    const revisions = [
      revision("created", { status: "approved", pinned: true }),
    ];
    expect(decide(node(), revisions)).toEqual({ action: "unpin" });
  });

  it("unmarks a draft whose only revisions are pending", () => {
    const revisions = [
      revision("created", { status: "pending" }),
      revision("backfill", { status: "pending", pinned: true }),
    ];
    expect(decide(node(), revisions)).toEqual({ action: "unpin" });
  });

  it.each([
    ["one from before statuses were recorded", undefined],
    ["a proposal nobody answered", "pending"],
    ["the pipeline's own", "approved"],
  ])("keeps the mark where a revision ever named a party: %s", (_, status) => {
    // Somebody may have taken it off, and then the mark is their answer.
    const revisions = [
      revision("created"),
      revision("named", { parties: ["PO"], status }),
      revision("backfill", { status: "pending", pinned: true }),
    ];
    expect(decide(node(), revisions)).toMatchObject({ action: "skip" });
  });

  it("leaves a page that names a party", () => {
    expect(decide(node({ parties: ["PSL"] }), [])).toBeUndefined();
  });

  it("leaves a list nobody marked", () => {
    expect(decide(node({ pinned: false }), [])).toBeUndefined();
  });

  it("leaves a deleted or merged page", () => {
    expect(decide(node({ gone: true }), [])).toEqual({
      action: "skip",
      reason: "deleted or merged",
    });
  });
});

describe("partiesNamed", () => {
  it("counts a pale tag, a confirmed and a main party as named", () => {
    // One answer with the list: a page somebody only tied to a party has one.
    expect(partiesNamed({ parties: [], connectedParties: ["PSL"] })).toEqual([
      "PSL",
    ]);
    expect(partiesNamed({ parties: { 0: "PiS" }, mainParty: "PiS" })).toEqual([
      "PiS",
      "PiS",
    ]);
    expect(partiesNamed({ parties: [], mainParty: "" })).toEqual([]);
    expect(partiesNamed({})).toEqual([]);
  });
});

describe("proposalsToUnpin", () => {
  it("unmarks every pending revision carrying the mark on a page it unmarks", () => {
    const revisions = [
      revision("created", { status: "pending", pinned: true }),
      revision("backfill", { status: "pending", pinned: true }),
      revision("edit", { status: "pending", pinned: true }),
    ];
    expect(proposalsToUnpin(node(), revisions)).toEqual([
      "created",
      "backfill",
      "edit",
    ]);
  });

  it("unmarks a marked proposal on a page that was never marked", () => {
    const revisions = [
      revision("created", { status: "approved" }),
      revision("edit", { status: "pending", pinned: true }),
    ];
    expect(proposalsToUnpin(node({ pinned: false }), revisions)).toEqual([
      "edit",
    ]);
  });

  it("leaves decided revisions and the ones from before statuses", () => {
    const revisions = [
      revision("approved", { status: "approved", pinned: true }),
      revision("rejected", { status: "rejected", pinned: true }),
      revision("old", { pinned: true }),
      revision("unmarked", { status: "pending" }),
    ];
    expect(proposalsToUnpin(node(), revisions)).toEqual([]);
  });

  it("leaves everything on a page that ever named a party", () => {
    const revisions = [
      revision("old-edit", { parties: ["PiS"] }),
      revision("backfill", { status: "pending", pinned: true }),
    ];
    expect(proposalsToUnpin(node(), revisions)).toEqual([]);
    expect(proposalsToUnpin(node({ parties: ["PiS"] }), [])).toEqual([]);
  });

  it("leaves a deleted or merged page", () => {
    const revisions = [revision("edit", { status: "pending", pinned: true })];
    expect(proposalsToUnpin(node({ gone: true }), revisions)).toEqual([]);
  });
});
