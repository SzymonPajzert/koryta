/** The budgets of tests/perf/budgets.json and the check scripts/pg/bench-api.ts
 * runs against them. */

export type Timing = {
  step: number;
  name: string;
  as: string;
  method: string;
  status: number;
  bytes: number;
  cold: number;
  /** Median of the warm runs; for a write, its one run. */
  warm: number;
  max: number;
  /** Shared blocks touched, cold and warm (median); with BENCH_DATABASE_URL. */
  coldBlocks?: number;
  warmBlocks?: number;
};

/** A step's budget (tests/perf/budgets.json): the most it may take. */
export type Budget = {
  /** Median of the warm runs, ms; for a write, its one run. */
  warmMs?: number;
  /** The first request after a restart, ms. */
  coldMs?: number;
  /** The answer, bytes. */
  bytes?: number;
  /** Shared blocks the request's statements touched, warm (median). */
  blocks?: number;
};
/** A step over its budget at one scale and configuration, written down:
 * the limit it is held to there instead, what was measured, and why. */
export type BudgetException = Budget & { measured: Budget; why: string };

export type Budgets = {
  /** The scale and configuration the budgets are for, e.g. "x10", "B". */
  scale?: string;
  config?: string;
  /** What each GET may take when its step names no budget. */
  reads: Budget;
  /** What each write may take, the same. */
  writes: Budget;
  /** By step name, or by `name@role` for one role. */
  steps: Record<string, Budget & { why?: string }>;
  /** By `<scale>/<config>` (e.g. "x50/A"), then by `name@role`: the known
   * breaches of a run there. Only the limits an exception names move. */
  exceptions?: Record<string, Record<string, BudgetException> | string>;
};

/** The `<scale>/<config>` a run is held to by default: the budgets' own. */
export function defaultAt(budgets: Budgets): string {
  return `${budgets.scale ?? "x10"}/${budgets.config ?? "B"}`;
}

/** The exceptions of `at`, by `name@role`. */
export function exceptionsAt(
  budgets: Budgets,
  at: string,
): Record<string, BudgetException> {
  const found = budgets.exceptions?.[at];
  return typeof found === "object" ? found : {};
}

const LIMITS = ["warmMs", "coldMs", "bytes", "blocks"] as const;

/** The limits an exception moves, without what was measured and why. */
function limitsOf(exception: BudgetException | undefined): Budget {
  const out: Budget = {};
  for (const key of LIMITS) {
    if (exception?.[key] !== undefined) out[key] = exception[key];
  }
  return out;
}

/** The steps over their budget, one line each. At `at` (`<scale>/<config>`)
 * the exceptions written for it apply, and only those. */
export function overBudget(
  timings: Timing[],
  budgets: Budgets,
  at: string = defaultAt(budgets),
): string[] {
  const out: string[] = [];
  const exceptions = exceptionsAt(budgets, at);
  for (const t of timings) {
    const budget: Budget = {
      ...(t.method === "GET" ? budgets.reads : budgets.writes),
      ...budgets.steps[t.name],
      ...budgets.steps[`${t.name}@${t.as}`],
      ...limitsOf(exceptions[`${t.name}@${t.as}`]),
    };
    const checks: [string, number | undefined, number | undefined][] = [
      ["warm ms", t.warm, budget.warmMs],
      ["cold ms", t.cold, budget.coldMs],
      ["bytes", t.bytes, budget.bytes],
      ["blocks", t.warmBlocks, budget.blocks],
    ];
    for (const [what, value, limit] of checks) {
      if (value !== undefined && limit !== undefined && value > limit)
        out.push(
          `${String(t.step).padStart(3)} ${t.name}@${t.as}: ${what} ${Math.round(value)} > ${limit}`,
        );
    }
  }
  return out;
}

/** The exceptions of `at` that a run no longer needs: every limit they move
 * is met by the step's own budget. Shown so they can be dropped. */
export function unneededExceptions(
  timings: Timing[],
  budgets: Budgets,
  at: string = defaultAt(budgets),
): string[] {
  const exceptions = exceptionsAt(budgets, at);
  const ran = new Map(timings.map((t) => [`${t.name}@${t.as}`, t]));
  const out: string[] = [];
  for (const key of Object.keys(exceptions)) {
    const t = ran.get(key);
    if (!t) continue;
    const without = overBudget([t], { ...budgets, exceptions: {} }, at);
    if (without.length === 0) out.push(key);
  }
  return out;
}
