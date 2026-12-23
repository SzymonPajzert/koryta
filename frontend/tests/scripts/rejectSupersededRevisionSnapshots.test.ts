import { describe, it, expect } from "vitest";
import {
  carriedRevision,
  parseListed,
  supersededBy,
  type RevisionFacts,
} from "../../scripts/migrate/reject-superseded-revision-snapshots";

const anna = { type: "person", name: "Anna Testowa" };
const annaBorn = { ...anna, birthDate: "1970-01-03" };

/** A snapshot an import filed on that day of September. */
function snapshot(
  id: string,
  day: number,
  fields: Partial<RevisionFacts> = {},
): RevisionFacts {
  return {
    id,
    filed: `2026-09-${String(day).padStart(2, "0")}T02:00:00.000Z`,
    status: "pending",
    automatic: true,
    ...fields,
  };
}

const ids = (revisions: RevisionFacts[]) => revisions.map(({ id }) => id);

describe("carriedRevision", () => {
  it("is the approved revision the page points at", () => {
    const page = { ...annaBorn, revision_id: { path: "revisions/second" } };
    const revisions = [snapshot("first", 1), snapshot("second", 2)];

    expect(carriedRevision(page, revisions)?.id).toBe("second");
  });

  it("is nothing where the page points at a revision that is gone", () => {
    const page = { ...anna, revision_id: { path: "revisions/gone" } };

    expect(
      carriedRevision(page, [snapshot("first", 1, { data: anna })]),
    ).toBeUndefined();
  });

  it("is the newest one a draft holds, whatever is the draft's own", () => {
    const draft = { ...annaBorn, published: false, stats: { interesting: 3 } };
    const revisions = [
      snapshot("old", 1, { data: anna }),
      snapshot("held", 2, { data: annaBorn }),
      snapshot("again", 3, { data: annaBorn }),
    ];

    expect(carriedRevision(draft, revisions)?.id).toBe("again");
  });

  it("is never a proposal or a rejected revision", () => {
    const revisions = [
      snapshot("held", 1, { data: annaBorn }),
      snapshot("rejected", 2, { data: annaBorn, status: "rejected" }),
      snapshot("proposal_anna_x", 3, { data: annaBorn, automatic: false }),
    ];

    expect(carriedRevision(annaBorn, revisions)?.id).toBe("held");
  });

  it("is nothing on a draft that says what none of them says", () => {
    const draft = { ...annaBorn, wikipedia: "https://pl.wikipedia.org/x" };

    expect(
      carriedRevision(draft, [snapshot("held", 1, { data: annaBorn })]),
    ).toBeUndefined();
  });
});

describe("supersededBy", () => {
  const carried = snapshot("carried", 10);

  it("rejects the snapshots older than the one the page carries", () => {
    const { snapshots } = supersededBy(carried, [
      snapshot("old", 1),
      snapshot("older", 2),
      carried,
      snapshot("newer", 11),
    ]);

    expect(ids(snapshots)).toEqual(["old", "older"]);
  });

  it("leaves what a person filed, and counts it", () => {
    const { snapshots, byPerson } = supersededBy(carried, [
      snapshot("by-hand", 1, { automatic: false }),
      snapshot("proposal_anna_x", 2, { automatic: false }),
    ]);

    expect(snapshots).toEqual([]);
    expect(ids(byPerson)).toEqual(["by-hand", "proposal_anna_x"]);
  });

  it("leaves a pipeline's proposal, which never was the page", () => {
    const { snapshots } = supersededBy(carried, [
      snapshot("proposal_anna_x", 1),
    ]);

    expect(snapshots).toEqual([]);
  });

  it("leaves a revision with no status, and counts it", () => {
    const { snapshots, noStatus } = supersededBy(carried, [
      snapshot("before-statuses", 1, { status: undefined }),
    ]);

    expect(snapshots).toEqual([]);
    expect(ids(noStatus)).toEqual(["before-statuses"]);
  });

  it("leaves the decided ones", () => {
    const { snapshots, byPerson, noStatus } = supersededBy(carried, [
      snapshot("approved", 1, { status: "approved" }),
      snapshot("rejected", 2, { status: "rejected" }),
    ]);

    expect([...snapshots, ...byPerson, ...noStatus]).toEqual([]);
  });

  it("leaves one filed at the same moment, or at none on record", () => {
    const { snapshots } = supersededBy(carried, [
      snapshot("same", 10),
      snapshot("undated", 1, { filed: null }),
    ]);

    expect(snapshots).toEqual([]);
  });
});

describe("parseListed", () => {
  const row = { id: "one", reason: "strona już to zawiera" };

  it("takes a list of proposals, each with its reason", () => {
    expect(parseListed(JSON.stringify([row]))).toEqual([row]);
  });

  it.each([
    ["an id twice", [row, row]],
    ["no reason", [{ id: "one" }]],
    ["no id", [{ reason: "strona już to zawiera" }]],
  ])("stops at %s", (_what, rows) => {
    expect(() => parseListed(JSON.stringify(rows))).toThrow("--also");
  });
});
