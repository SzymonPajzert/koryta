import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  takeNamesakePlaceRunsOff,
  type NamesakePlaceRuns,
} from "../../server/utils/declarationPublish";
import { PUBLICATIONS } from "../../server/utils/declarations";
import { OTHER_PARTY } from "../../shared/misc";
import { reportRemaining } from "./remaining";

/**
 * Take off the pages the declarations automation put up the namesake's runs
 * it left on them, with the parties only those runs named (decision on
 * 2026-12-09).
 *
 * Where the place of a page's declaration settled a clash, `publishPage` took
 * the namesake's clashing runs off as the page went up, and only those
 * (decision on 2026-11-22). His runs of other years in the same places stayed
 * on the page as drafts, and their parties on its list: on the 2026-12-09
 * export 32 of the 234 such pages keep 48 of those runs, and 13 a party only
 * they name. `publishPage` now takes them off too (`namesakeRuns` in
 * server/utils/declarationPublish.ts, `runsInPlaces` in shared/twoPlaces.ts);
 * this does it for the pages up already (`takeNamesakePlaceRunsOff`).
 *
 * A run comes off as the automation takes one off: kept with `deleted` and
 * the reason, under an approved revision and an audit row, here signed
 * `migration:take-namesake-place-runs-off`. The night then detaches it from
 * the PKW record (`removed_candidacies` in data/pipelines), so the import
 * sends it no more. The page's list loses the parties only the runs taken off
 * named, under an approved revision, and names „Inne” where it would then
 * name none while it shows a candidacy and a paid public post. A list a
 * person set stays as it is.
 *
 * Left alone and reported: a run a person stands behind (live, or a version
 * somebody wrote or reviewed), and a page that is not public any more,
 * marked as two people, or whose declarations no longer have its birth date.
 * A page's list is written before its runs come off, so the script run again
 * finds a run a failure left behind, and once all is done its dry run finds
 * nothing.
 *
 * It reads the site's own code, so it runs through Nuxt's server tsconfig.
 * From frontend/, against the running dev:prod-data emulator:
 *   npx tsx --tsconfig .nuxt/tsconfig.server.json \
 *     scripts/migrate/take-namesake-place-runs-off.ts            # dry run
 *   ... scripts/migrate/take-namesake-place-runs-off.ts --commit
 * Against production, once the release that takes them off as pages go up is
 * live:
 *   ... scripts/migrate/take-namesake-place-runs-off.ts --prod
 *   ... scripts/migrate/take-namesake-place-runs-off.ts --prod --commit
 */

const AUTHOR = "migration:take-namesake-place-runs-off";

const isProd = process.argv.includes("--prod");
const commit = process.argv.includes("--commit");

if (!isProd) {
  process.env.FIRESTORE_EMULATOR_HOST =
    process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
  process.env.GCLOUD_PROJECT = "koryta-pl";
}

const app = initializeApp({ projectId: "koryta-pl" });

async function main() {
  const db = getFirestore(app, "koryta-pl");
  console.log(
    `Connecting to ${isProd ? "PRODUCTION" : "local emulator"} Firestore` +
      (commit ? "" : " (dry run - pass --commit to apply)"),
  );

  const records = await db
    .collection(PUBLICATIONS)
    .where("status", "==", "published")
    .get();
  const settled = records.docs.filter(
    (doc) => (doc.get("edges.removed") ?? []).length > 0,
  );

  const pages: (NamesakePlaceRuns & { id: string })[] = [];
  let skipped = 0;
  for (const doc of settled) {
    const found = await takeNamesakePlaceRunsOff(db, doc.id, {
      by: AUTHOR,
      commit,
    });
    if (!found) skipped++;
    else if (found.runs.length > 0 || found.vouched.length > 0) {
      pages.push({ id: doc.id, ...found });
    }
  }

  const withRuns = pages.filter((page) => page.runs.length > 0);
  const runs = withRuns.reduce((sum, page) => sum + page.runs.length, 0);
  const vouched = pages.reduce((sum, page) => sum + page.vouched.length, 0);
  const parties = new Map<string, number>();
  for (const page of withRuns) {
    for (const party of page.parties.dropped) {
      parties.set(party, (parties.get(party) ?? 0) + 1);
    }
  }
  const losing = withRuns.filter((page) => page.parties.dropped.length > 0);
  const floored = withRuns.filter((page) =>
    page.parties.added.includes(OTHER_PARTY),
  );
  console.log(
    `${settled.length} published page(s) the automation took a namesake's ` +
      `runs off, ${skipped} of them no longer public or no longer matching ` +
      `their declarations. ${withRuns.length} keep ${runs} run(s) of his in ` +
      `the places it took them off in: ${commit ? "took" : "would take"} ` +
      `them off. ${vouched} run(s) there a person stands behind stay.`,
  );
  console.log(
    `${losing.length} page(s) ${commit ? "lost" : "would lose"} a party only ` +
      `those runs named: ` +
      ([...parties]
        .sort((a, b) => b[1] - a[1])
        .map(([party, count]) => `${party} ${count}`)
        .join(", ") || "none") +
      `; ${floored.length} ${commit ? "now name" : "would name"} „Inne”.`,
  );
  for (const page of withRuns.slice(0, 10)) {
    console.log(
      `  ${page.id}  ${page.runs.length} run(s)` +
        (page.parties.dropped.length > 0
          ? `, without ${page.parties.dropped.join(", ")}`
          : "") +
        (floored.includes(page) ? ", now „Inne”" : ""),
    );
  }
  if (withRuns.length > 10) {
    console.log(`  ... and ${withRuns.length - 10} more`);
  }

  if (!commit) reportRemaining({ pages: withRuns.length, runs });
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
