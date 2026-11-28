// Fails when a Postgres test file of a vitest run ran none of its tests: the
// pg tests skip themselves when the global setup found no database (no
// PG_TEST_DATABASE_URL and no Docker), so a CI job that lost its database
// would otherwise pass in silence.
//
//   npx vitest run --reporter=default --reporter=json --outputFile.json=vitest.json
//   node scripts/ci/check-pg-ran.mjs vitest.json
import { readFileSync } from "node:fs";

/** Files gated on more than a database, by what they need. */
const GATED = {
  // A loaded seed of production's size (STATS_TEST_DATABASE_URL).
  "tests/server/db/statsSql.pg.test.ts": "STATS_TEST_DATABASE_URL",
};

const report = JSON.parse(
  readFileSync(process.argv[2] ?? "vitest.json", "utf8"),
);
const files = report.testResults.filter((file) =>
  file.name.endsWith(".pg.test.ts"),
);
const idle = [];
for (const file of files) {
  const name = file.name.slice(file.name.indexOf("tests/"));
  const passed = file.assertionResults.filter(
    (t) => t.status === "passed",
  ).length;
  if (passed === 0 && !(name in GATED && !process.env[GATED[name]]))
    idle.push(name);
}
console.log(
  `${files.length} Postgres test files, ${idle.length} without a test run`,
);
if (files.length === 0 || idle.length > 0) {
  for (const name of idle) console.log(`  ${name}`);
  console.log(
    "Set PG_TEST_DATABASE_URL to a Postgres the tests may create databases on.",
  );
  process.exit(1);
}
