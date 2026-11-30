import { closeDb } from "../../server/db/client";
import { requeueSettledTwoPlacesHoldsPg } from "../../server/db/declarationPublish";
import { reportRemaining } from "./remaining";

/**
 * Put back in the publication queue the drafts held for two places that the
 * place of their declarations settles (decision on 2026-11-22).
 *
 * A page whose candidacies stand in two places in one election was held for
 * an admin (`two_places`): 266 of them on 2026-11-22. Most carry a common
 * name, and PKW records are attached to everybody they fit, so a namesake's
 * runs sit beside the person's. `publishPagePg` in
 * server/db/declarationPublish.ts takes off the runs outside the place of the
 * declaration, where that place is the other side of every clash, with the
 * parties only they named, and publishes the page. Nothing asks a hold again
 * on its own, so this puts the pages held already back in the queue, where
 * the next passes take them up under the daily limit. 232 of the 266 were
 * such on that day's export.
 *
 * A draft whose clash is gone since, somebody having taken a run off by hand,
 * goes back too. The rest stay held: a clash with no side, or both sides, in
 * the place of the declaration, or a run elsewhere somebody reviewed. A page
 * an admin set aside (`declinedAt`) is left alone, and so is a page public by
 * now, whose hold a recheck closes.
 *
 * Safe to run again, and worth it after a change that can settle a hold - a
 * run taken off by hand, a crop read from another place - so it stays here
 * rather than in archive/.
 *
 * A record keeps its `queuedAt`, so it goes back where it first stood, and
 * only while it is still held as it was read: an admin may publish or set it
 * aside meanwhile (`requeueSettledTwoPlacesHoldsPg`).
 *
 * It reads the site's own code, so it runs through Nuxt's server tsconfig:
 *   DATABASE_URL=... npx tsx --tsconfig .nuxt/tsconfig.server.json \
 *     scripts/migrate/requeue-settled-two-places-holds.ts            # dry run
 *   ... scripts/migrate/requeue-settled-two-places-holds.ts --commit
 */

const commit = process.argv.includes("--commit");

async function main() {
  console.log(
    `Connecting to ${new URL(process.env.DATABASE_URL ?? "postgres://?").host}` +
      (commit ? "" : " (dry run - pass --commit to apply)"),
  );
  const { held, declined, settled, requeued } =
    await requeueSettledTwoPlacesHoldsPg(commit);
  const runs = settled.reduce((sum, page) => sum + page.runs.length, 0);
  console.log(
    `${held} page(s) held for two places, ` +
      `${declined} of them set aside by an admin. ` +
      `${settled.length} the place of their declarations settles, ` +
      `with ${runs} namesake run(s) to take off: ` +
      `${commit ? "put" : "would put"} them back in the queue. ` +
      `${held - declined - settled.length} stay held.`,
  );
  for (const page of settled.slice(0, 10)) {
    console.log(`  ${page.id}  ${page.runs.length} run(s)`);
  }
  if (settled.length > 10) console.log(`  ... and ${settled.length - 10} more`);

  if (!commit) {
    reportRemaining({ pages: settled.length });
    return;
  }
  console.log(
    `Put ${requeued} page(s) back in the queue` +
      (requeued < settled.length
        ? `; ${settled.length - requeued} changed meanwhile and were left.`
        : "."),
  );
}

main()
  .then(() => closeDb())
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
