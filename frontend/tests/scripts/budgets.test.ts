import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  defaultAt,
  overBudget,
  unneededExceptions,
  type BudgetException,
  type Budgets,
  type Timing,
} from "../../scripts/pg/budgets";

const timing = (over: Partial<Timing>): Timing => ({
  step: 1,
  name: "nodes person page 1",
  as: "anon",
  method: "GET",
  status: 200,
  bytes: 1000,
  cold: 300,
  warm: 50,
  max: 300,
  warmBlocks: 100,
  ...over,
});

const budgets: Budgets = {
  reads: { warmMs: 200, coldMs: 1000, bytes: 500_000, blocks: 10_000 },
  writes: { warmMs: 1000 },
  steps: {
    "stats hospitals": { warmMs: 400, bytes: 12_000_000, why: "one document" },
    "nodes person page 1@admin": { warmMs: 100 },
  },
};

describe("overBudget", () => {
  it("passes a step within the defaults", () => {
    expect(overBudget([timing({})], budgets)).toEqual([]);
  });

  it("names every limit a read is over", () => {
    expect(
      overBudget(
        [timing({ warm: 250, cold: 1200, bytes: 600_000, warmBlocks: 20_000 })],
        budgets,
      ),
    ).toEqual([
      "  1 nodes person page 1@anon: warm ms 250 > 200",
      "  1 nodes person page 1@anon: cold ms 1200 > 1000",
      "  1 nodes person page 1@anon: bytes 600000 > 500000",
      "  1 nodes person page 1@anon: blocks 20000 > 10000",
    ]);
  });

  it("holds a write to the write defaults", () => {
    expect(
      overBudget(
        [timing({ method: "POST", name: "merge", warm: 1500, cold: 1500 })],
        budgets,
      ),
    ).toEqual(["  1 merge@anon: warm ms 1500 > 1000"]);
  });

  it("takes a step's own budget, and a role's over it", () => {
    expect(
      overBudget(
        [timing({ name: "stats hospitals", warm: 300, bytes: 11_000_000 })],
        budgets,
      ),
    ).toEqual([]);
    expect(overBudget([timing({ as: "admin", warm: 150 })], budgets)).toEqual([
      "  1 nodes person page 1@admin: warm ms 150 > 100",
    ]);
  });
});

describe("exceptions", () => {
  const withExceptions: Budgets = {
    ...budgets,
    scale: "x10",
    config: "B",
    exceptions: {
      $comment: "what they are",
      "x50/A": {
        "nodes person page 1@anon": {
          warmMs: 400,
          measured: { warmMs: 320 },
          why: "x50 on 2 vCPU",
        },
      },
    },
  };
  const slow = timing({ warm: 320 });

  it("hold a step to its exception at its own scale and configuration", () => {
    expect(overBudget([slow], withExceptions, "x50/A")).toEqual([]);
  });

  it("move only the limits they name", () => {
    expect(
      overBudget([timing({ warm: 320, cold: 1500 })], withExceptions, "x50/A"),
    ).toEqual(["  1 nodes person page 1@anon: cold ms 1500 > 1000"]);
  });

  it("still fail a step past the exception, and every other breach", () => {
    expect(
      overBudget(
        [timing({ warm: 450 }), timing({ name: "stats hospitals", warm: 500 })],
        withExceptions,
        "x50/A",
      ),
    ).toEqual([
      "  1 nodes person page 1@anon: warm ms 450 > 400",
      "  1 stats hospitals@anon: warm ms 500 > 400",
    ]);
  });

  it("do not apply at another scale or role", () => {
    expect(defaultAt(withExceptions)).toBe("x10/B");
    expect(overBudget([slow], withExceptions)).toEqual([
      "  1 nodes person page 1@anon: warm ms 320 > 200",
    ]);
    expect(
      overBudget([timing({ warm: 320, as: "user" })], withExceptions, "x50/A"),
    ).toEqual(["  1 nodes person page 1@user: warm ms 320 > 200"]);
  });

  it("are named when the run no longer needs them", () => {
    expect(unneededExceptions([slow], withExceptions, "x50/A")).toEqual([]);
    expect(
      unneededExceptions([timing({ warm: 150 })], withExceptions, "x50/A"),
    ).toEqual(["nodes person page 1@anon"]);
  });
});

describe("tests/perf/budgets.json", () => {
  const file = JSON.parse(
    readFileSync("tests/perf/budgets.json", "utf8"),
  ) as Budgets;

  it("writes every exception down with what was measured and why", () => {
    const runs = Object.entries(file.exceptions ?? {}).filter(
      (run): run is [string, Record<string, BudgetException>] =>
        typeof run[1] === "object",
    );
    expect(runs.map(([at]) => at).sort()).toEqual([
      "x1/A",
      "x10/A",
      "x10/B",
      "x50/A",
    ]);
    for (const [, steps] of runs) {
      for (const [key, exception] of Object.entries(steps)) {
        expect(key).toMatch(/@(anon|user|admin)$/);
        expect(exception.why.length).toBeGreaterThan(20);
        for (const [limit, measured] of Object.entries(exception.measured)) {
          const allowed = exception[limit as keyof typeof exception.measured];
          expect(allowed).toBeGreaterThanOrEqual(measured!);
        }
      }
    }
  });
});
