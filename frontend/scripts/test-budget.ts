/**
 * Checks the test time budget of frontend/CLAUDE.md and says which part of it
 * is broken: the full vitest run, `vitest --changed`, any one test file, and
 * the typecheck with lint from their caches. Exits 1 on a breach.
 *
 *   npm run test:budget                  # all of it
 *   npm run test:budget -- full changed  # only these parts
 *   npm run test:budget -- --since main  # `--changed` against a branch
 *
 * The times are wall clock on this machine: measure on an idle one.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const BUDGET = {
  /** `npm test`: every project, Postgres included. */
  fullMs: 30_000,
  /** `vitest run --changed`: the files a change touches. */
  changedMs: 10_000,
  /** Any one test file, in the full run. */
  fileMs: 5_000,
  /** `npm run typecheck:cached` and `npm run lint`, their caches warm. */
  staticMs: 10_000,
};

type Part = "full" | "changed" | "static";

function timed(command: string, args: string[]): { ms: number; ok: boolean } {
  const started = performance.now();
  const result = spawnSync(command, args, { stdio: "inherit" });
  return { ms: performance.now() - started, ok: result.status === 0 };
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} s`;

function main() {
  const args = process.argv.slice(2);
  const sinceAt = args.indexOf("--since");
  const since = sinceAt >= 0 ? args.splice(sinceAt, 2)[1] : undefined;
  const parts = (
    args.length > 0 ? args : ["full", "changed", "static"]
  ) as Part[];
  const lines: string[] = [];
  const breaches: string[] = [];
  const check = (what: string, ms: number, budget: number, ok = true) => {
    lines.push(`${what}: ${seconds(ms)} (budget ${seconds(budget)})`);
    if (ms > budget)
      breaches.push(`${what} over budget by ${seconds(ms - budget)}`);
    if (!ok) breaches.push(`${what} failed`);
  };

  if (parts.includes("full")) {
    const out = join(mkdtempSync(join(tmpdir(), "test-budget-")), "run.json");
    const run = timed("npx", [
      "vitest",
      "run",
      "--reporter=dot",
      "--reporter=json",
      `--outputFile.json=${out}`,
    ]);
    check("vitest run", run.ms, BUDGET.fullMs, run.ok);
    const report = JSON.parse(readFileSync(out, "utf8")) as {
      testResults: { name: string; startTime: number; endTime: number }[];
    };
    const files = report.testResults
      .map((r) => ({
        name: r.name.replace(`${process.cwd()}/`, ""),
        ms: r.endTime - r.startTime,
      }))
      .sort((a, b) => b.ms - a.ms);
    lines.push("slowest files:");
    for (const file of files.slice(0, 10))
      lines.push(`  ${seconds(file.ms).padStart(7)}  ${file.name}`);
    for (const file of files.filter((f) => f.ms > BUDGET.fileMs))
      breaches.push(
        `${file.name} takes ${seconds(file.ms)} (a file: ${seconds(BUDGET.fileMs)})`,
      );
  }

  if (parts.includes("changed")) {
    const run = timed("npx", [
      "vitest",
      "run",
      since ? `--changed=${since}` : "--changed",
      "--passWithNoTests",
    ]);
    check(
      `vitest run --changed${since ? `=${since}` : ""}`,
      run.ms,
      BUDGET.changedMs,
      run.ok,
    );
  }

  if (parts.includes("static")) {
    const typecheck = timed("npm", ["run", "typecheck:cached"]);
    const lint = timed("npm", ["run", "lint"]);
    check(
      "typecheck + lint",
      typecheck.ms + lint.ms,
      BUDGET.staticMs,
      typecheck.ok && lint.ok,
    );
  }

  console.log(`\n${lines.join("\n")}`);
  if (breaches.length > 0) {
    console.log(
      `\nOver budget:\n${breaches.map((b) => `  - ${b}`).join("\n")}`,
    );
    process.exit(1);
  }
  console.log("\nWithin budget.");
}

main();
