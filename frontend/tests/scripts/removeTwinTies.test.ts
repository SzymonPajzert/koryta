import { describe, it, expect } from "vitest";
import { planTies } from "../../scripts/migrate/remove-twin-ties";
import type { StoredEdge } from "../../scripts/migrate/fold-candidacies";

/** A company's seat as the ingest stored it. */
function seat(id: string, fields: Record<string, unknown> = {}): StoredEdge {
  return {
    id,
    data: {
      type: "seat",
      source: "teryt9901",
      target: "wodociagi",
      published: true,
      ...fields,
    },
  };
}

const DERIVED = "edge_teryt9901_wodociagi_seat";

describe("remove-twin-ties", () => {
  it("keeps the first of two copies that say the same, whichever comes first", () => {
    for (const edges of [
      [seat("a"), seat("b")],
      [seat("b"), seat("a")],
    ]) {
      expect(planTies(edges)).toEqual({
        skipped: [],
        plans: [
          {
            personId: "teryt9901",
            office: "seat",
            startDate: "",
            placeId: "wodociagi",
            keep: "a",
            movedFrom: null,
            published: true,
            data: null,
            learns: {},
            remove: ["b"],
          },
        ],
      });
    }
  });

  it("keeps the live copy, then the one under the pair's own id", () => {
    const draft = { published: false };
    expect(planTies([seat("a", draft), seat("b")]).plans).toMatchObject([
      { keep: "b", remove: ["a"] },
    ]);
    expect(planTies([seat("a"), seat(DERIVED)]).plans).toMatchObject([
      { keep: DERIVED, remove: ["a"] },
    ]);
  });

  it("finds nothing left once a copy is removed", () => {
    expect(planTies([seat("a"), seat("b", { deleted: true })])).toEqual({
      plans: [],
      skipped: [],
    });
  });

  it.each([
    ["another region", { source: "teryt9902" }],
    ["another company", { target: "szpital" }],
    ["another kind of tie", { type: "owns" }],
  ])("leaves a copy of %s", (_, fields) => {
    expect(planTies([seat("a"), seat("b", fields)]).plans).toEqual([]);
  });

  it.each(["employed", "election", "connection"])(
    "leaves two relations of the kind %s, which can both hold",
    (type) => {
      expect(planTies([seat("a", { type }), seat("b", { type })])).toEqual({
        plans: [],
        skipped: [],
      });
    },
  );

  it("writes onto the live copy the source a form's copy names", () => {
    const form = {
      published: false,
      name: "",
      content: "",
      elected: false,
      references: ["artykul"],
    };
    expect(planTies([seat("a", form), seat("b")]).plans).toMatchObject([
      { keep: "b", remove: ["a"], learns: { references: ["artykul"] } },
    ]);
  });

  it("teaches a draft nothing", () => {
    const draft = { published: false };
    expect(
      planTies([
        seat("a", draft),
        seat("b", { ...draft, references: ["artykul"] }),
      ]),
    ).toMatchObject({
      plans: [],
      skipped: [{ reason: "draft would learn", ids: ["a", "b"] }],
    });
  });

  it("leaves copies that say different things for a person", () => {
    expect(
      planTies([
        seat("a", { content: "od 2019" }),
        seat("b", { content: "?" }),
      ]),
    ).toMatchObject({
      plans: [],
      skipped: [{ reason: "copies disagree", ids: ["a", "b"] }],
    });
  });

  it("does not read an old upload's stamps as a difference", () => {
    const stamped = (minute: number) => ({
      published: false,
      update_user: "uploader",
      update_time: { minute },
    });
    expect(
      planTies([seat("a", stamped(1)), seat("b", stamped(2))]).plans,
    ).toMatchObject([{ keep: "a", remove: ["b"], learns: {} }]);
  });
});
