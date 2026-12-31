import { describe, it, expect } from "vitest";
import {
  planMoves,
  without,
  type Case,
} from "../../scripts/migrate/move-article-facts";

const entry = (fields: Partial<Case> = {}): Case => ({
  n: 1,
  page: "adam",
  name: "Adam Testowy",
  who: "the minister of the same name",
  facts: ["fakt"],
  ...fields,
});
const on = (personNodeId?: string, fields = {}) =>
  new Map([["fakt", { personNodeId, personNodeName: "Adam", ...fields }]]);
const minister = { type: "person", name: "Adam Maria Testowy" } as const;

describe("move-article-facts", () => {
  it("takes a fact off the page when its person has none", () => {
    expect(planMoves(entry(), on("adam"), undefined)).toEqual({
      moves: [{ fact: "fakt", to: null }],
      left: [],
      done: 0,
    });
  });

  it.each(["person", "subject"])(
    "takes the page's middle name off a %s that goes to nobody's page",
    (field) => {
      const page = entry({ name: "Adam Maria Testowy" });
      const fact = on("adam", { [field]: "Adam Maria Testowy" });
      expect(planMoves(page, fact, undefined).moves).toEqual([
        { fact: "fakt", to: null, named: { [field]: "Adam Testowy" } },
      ]);
      expect(
        planMoves({ ...page, to: "minister" }, fact, minister).moves[0]!.named,
      ).toBeUndefined();
    },
  );

  it("moves it to the page of the person it is about, under their name", () => {
    expect(
      planMoves(entry({ to: "minister" }), on("adam"), minister).moves,
    ).toEqual([
      { fact: "fakt", to: { id: "minister", name: "Adam Maria Testowy" } },
    ]);
  });

  it.each([
    ["off the page", {}, on(undefined)],
    ["moved", { to: "minister" }, on("minister")],
  ])("counts a fact already %s as done", (_, fields, stored) => {
    expect(planMoves(entry(fields), stored, minister)).toEqual({
      moves: [],
      left: [],
      done: 1,
    });
  });

  it.each([
    ["one that is gone", new Map(), minister, "is gone"],
    ["one on another page", on("ktos"), minister, "is on another page by now"],
    [
      "one a relation was made from",
      on("adam", { promotedEdgeIds: ["edge"] }),
      minister,
      "a relation was made from it",
    ],
    [
      "one whose new page was removed",
      on("adam"),
      { ...minister, deleted: true },
      "the page to move it to (minister) is gone",
    ],
    [
      "one whose new page was merged away",
      on("adam"),
      { ...minister, merged_into: "inna" },
      "the page to move it to (minister) is gone",
    ],
    [
      "one whose new page is a company",
      on("adam"),
      { type: "place", name: "Wodociągi" } as const,
      "the page to move it to (minister) is gone",
    ],
  ])("leaves %s", (_, stored, target, why) => {
    expect(planMoves(entry({ to: "minister" }), stored, target)).toEqual({
      moves: [],
      left: [{ fact: "fakt", why }],
      done: 0,
    });
  });

  it("strikes numbers from the list, and stops at one that is not on it", () => {
    const cases = [entry(), entry({ n: 2 }), entry({ n: 3 })];
    expect(without(cases, "").map(({ n }) => n)).toEqual([1, 2, 3]);
    expect(without(cases, "3, 1").map(({ n }) => n)).toEqual([2]);
    expect(() => without(cases, "4")).toThrow("Not on the list: 4");
  });
});
