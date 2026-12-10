import { describe, it, expect } from "vitest";
import {
  planTwins,
  removalReason,
} from "../../scripts/migrate/remove-open-twin-jobs";
import type { StoredEdge } from "../../scripts/migrate/fold-candidacies";

/** A seat as an upload stored it. */
function job(id: string, fields: Record<string, unknown> = {}): StoredEdge {
  return {
    id,
    data: {
      type: "employed",
      source: "person",
      target: "company",
      name: "Rada Nadzorcza",
      start_date: "2024-07-25",
      published: true,
      ...fields,
    },
  };
}

const open = (id: string, fields: Record<string, unknown> = {}) =>
  job(id, fields);
const ended = (id: string, fields: Record<string, unknown> = {}) =>
  job(id, { end_date: "2025-10-29", ...fields });

describe("remove-open-twin-jobs", () => {
  it("keeps the ended copy and removes the open one, whichever sorts first", () => {
    for (const edges of [
      [open("a"), ended("b")],
      [ended("b"), open("a")],
    ]) {
      const { plans, skipped } = planTwins(edges);

      expect(skipped).toEqual([]);
      expect(plans).toEqual([
        {
          personId: "person",
          office: "Rada Nadzorcza",
          startDate: "2024-07-25",
          placeId: "company",
          keep: "b",
          movedFrom: null,
          published: true,
          data: null,
          learns: {},
          remove: ["a"],
        },
      ]);
    }
  });

  it("finds nothing left once the open copy is removed", () => {
    expect(planTwins([ended("a"), open("b", { deleted: true })])).toEqual({
      plans: [],
      skipped: [],
    });
  });

  it.each([
    ["another start", { start_date: "2025-11-01" }],
    ["another role", { name: "Zarząd" }],
    ["another company", { target: "other" }],
    ["another person", { source: "other" }],
    ["another kind of relation", { type: "owns" }],
  ])("leaves an open job with %s", (_what, fields) => {
    expect(planTwins([ended("a"), open("b", fields)]).plans).toEqual([]);
  });

  it("leaves copies that are all open, or all ended", () => {
    expect(planTwins([open("a"), open("b")]).plans).toEqual([]);
    expect(
      planTwins([ended("a"), ended("b", { end_date: "2025-12-31" })]).plans,
    ).toEqual([]);
  });

  it("leaves copies with no start", () => {
    const undated = { start_date: undefined };
    expect(planTwins([ended("a", undated), open("b", undated)]).plans).toEqual(
      [],
    );
  });

  it("reads a role nobody recorded as the same role", () => {
    expect(
      planTwins([ended("a", { name: undefined }), open("b", { name: "" })])
        .plans,
    ).toHaveLength(1);
  });

  it("keeps the live ended copy of several, then the one that ended last", () => {
    const draft = ended("a", { end_date: "2026-01-31", published: false });
    const [plan] = planTwins([
      draft,
      ended("b"),
      ended("c", { end_date: "2025-12-31" }),
      open("d"),
    ]).plans;

    expect(plan).toMatchObject({ keep: "c", remove: ["d"] });
  });

  it("writes onto the copy that stays what only the open one says", () => {
    const [plan] = planTwins([
      ended("a"),
      open("b", { content: "Z ramienia gminy" }),
    ]).plans;

    expect(plan?.learns).toEqual({ content: "Z ramienia gminy" });
    expect(plan?.data).toMatchObject({
      content: "Z ramienia gminy",
      end_date: "2025-10-29",
    });
  });

  it("removes the open copy of two drafts", () => {
    const draft = { published: false };
    const [plan] = planTwins([ended("a", draft), open("b", draft)]).plans;

    expect(plan).toMatchObject({ published: false, data: null, remove: ["b"] });
  });

  it.each([
    ["ended copy is a draft", [ended("a", { published: false }), open("b")]],
    [
      "copies disagree",
      [ended("a", { content: "jedno" }), open("b", { content: "drugie" })],
    ],
    [
      "draft would learn",
      [
        ended("a", { published: false }),
        open("b", { published: false, content: "Z ramienia gminy" }),
      ],
    ],
  ])("leaves for a person: %s", (reason, edges) => {
    expect(planTwins(edges as StoredEdge[])).toEqual({
      plans: [],
      skipped: [
        {
          reason,
          personId: "person",
          office: "Rada Nadzorcza",
          startDate: "2024-07-25",
          ids: ["a", "b"],
        },
      ],
    });
  });

  it("says on the removed copy which one stays", () => {
    const [plan] = planTwins([ended("a"), open("b")]).plans;
    expect(removalReason(plan!)).toBe(
      "Duplikat: to samo zatrudnienie (Rada Nadzorcza, od 2024-07-25) jest " +
        "zapisane drugi raz, z datą końca. Zostaje powiązanie a.",
    );

    const [roleless] = planTwins([
      ended("a", { name: undefined }),
      open("b", { name: undefined }),
    ]).plans;
    expect(removalReason(roleless!)).toContain("(od 2024-07-25)");
  });
});
