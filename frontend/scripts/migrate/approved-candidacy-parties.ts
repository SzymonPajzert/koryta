import { initializeApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { withOwnParties } from "../../shared/mainParty";
import { asArray, pageIsPublic, type Edge } from "../../shared/model";
import { OTHER_PARTY } from "../../shared/misc";
import {
  partiesAfterApproval,
  partiesAfterRemoval,
  sameParties,
} from "../../shared/pageParties";
import { showsCandidacyAndPaidPost } from "../../shared/partyFloor";
import { isVerdictRemoval } from "../../server/utils/edges";
import { withoutInternalFields } from "../../server/utils/revisions";
import { reportRemaining } from "./remaining";
import { skippedIds } from "./skip";

/**
 * Brings the party lists of the pages already up in line with the rule the
 * site follows as relations are settled (decision on 2026-11-28, rule in
 * shared/pageParties.ts): a live candidacy's parties are on its page, and a
 * party only runs taken off as somebody else's named is not.
 *
 * The site now does this as a candidacy goes up or comes off
 * (server/utils/pageParties.ts, `fileParties` in
 * server/utils/declarationPublish.ts); the pages up before that keep what the
 * night's import and earlier publications left. On the 2026-11-28 01:00
 * export, 5 published pages lacked a party a live candidacy names and one held
 * a party only removed runs named; the pages the declarations automation put
 * up that evening, whose own run's party the import had left out while it
 * clashed with a namesake's, come on top. A page that would then name no
 * party while it shows a candidacy and a paid public post gets „Inne”, as
 * everywhere else.
 *
 * A list a person set (`partiesSource: "manual"`) is left alone. Each page gets
 * a revision, approved as written, and the node is updated in place; a page
 * whose list changed between the read and the write is skipped.
 *
 * Safe to run again: a second run finds nothing. But the night gives back a
 * party that a run in no region of the site's names: that run is not on the
 * page, and the night reads it. `--skip <id>[,<id>...]` leaves such pages out.
 *
 * Usage, against the running dev:prod-data emulator:
 *   npx tsx scripts/migrate/approved-candidacy-parties.ts            # dry run
 *   npx tsx scripts/migrate/approved-candidacy-parties.ts --commit
 * Against production, once the release that keeps lists so is live:
 *   npx tsx scripts/migrate/approved-candidacy-parties.ts --prod
 *   npx tsx scripts/migrate/approved-candidacy-parties.ts --prod --commit
 */

const AUTHOR = "migration:approved-candidacy-parties";

const isProd = process.argv.includes("--prod");
const commit = process.argv.includes("--commit");
const skip = skippedIds(process.argv);

if (!isProd) {
  process.env.FIRESTORE_EMULATOR_HOST =
    process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
  process.env.GCLOUD_PROJECT = "koryta-pl";
}

const app = initializeApp({ projectId: "koryta-pl" });

type Run = { id: string; data: Edge };
type Change = {
  id: string;
  name: string;
  before: string[];
  parties: string[];
};

async function main() {
  const db = getFirestore(app, "koryta-pl");
  console.log(
    `Connecting to ${isProd ? "PRODUCTION" : "local emulator"} Firestore` +
      (commit ? "" : " (dry run - pass --commit to apply)"),
  );

  const people = await db
    .collection("nodes")
    .where("type", "==", "person")
    .where("published", "==", true)
    .get();
  const pages = people.docs.filter(
    (doc) =>
      pageIsPublic(doc.data()) &&
      !doc.get("merged_into") &&
      doc.get("partiesSource") !== "manual" &&
      !skip.has(doc.id),
  );
  const ids = new Set(pages.map((doc) => doc.id));

  const edges = await db
    .collection("edges")
    .select(
      "source",
      "target",
      "type",
      "name",
      "published",
      "deleted",
      "delete_reason",
      "party",
      "committee",
      "member_parties",
      "backing_parties",
    )
    .get();
  const relations = new Map<string, Run[]>();
  for (const doc of edges.docs) {
    const data = doc.data() as Edge;
    if (!ids.has(data.source)) continue;
    relations.set(data.source, [
      ...(relations.get(data.source) ?? []),
      { id: doc.id, data },
    ]);
  }

  const changes: Change[] = [];
  const floorCandidates: Change[] = [];
  for (const doc of pages) {
    const page = doc.data();
    const runs = (relations.get(doc.id) ?? []).filter(
      ({ data }) => data.type === "election",
    );
    const removed = runs.filter(
      ({ data }) =>
        data.deleted === true &&
        isVerdictRemoval((data as { delete_reason?: unknown }).delete_reason),
    );
    const alive = runs.filter(({ data }) => data.deleted !== true);
    const before = asArray(page.parties as string[] | null);
    const kept =
      partiesAfterRemoval(
        { parties: before },
        [...alive, ...removed],
        new Set(removed.map(({ id }) => id)),
        false,
      ) ?? before;
    const live = alive
      .filter(({ data }) => data.published === true)
      .map(({ data }) => data);
    const parties =
      partiesAfterApproval({ parties: kept }, live, false) ?? kept;
    const change = {
      id: doc.id,
      name: String(page.name ?? doc.id),
      before,
      parties,
    };
    if (parties.length === 0 && before.length > 0) {
      floorCandidates.push(change);
    } else if (!sameParties(before, parties)) {
      changes.push(change);
    }
  }

  // „Inne” for a page left naming none, where it shows a candidacy and a paid
  // public post; read only for those pages.
  const targets = [
    ...new Set(
      floorCandidates.flatMap(({ id }) =>
        (relations.get(id) ?? [])
          .filter(({ data }) => data.type === "employed")
          .map(({ data }) => data.target),
      ),
    ),
  ];
  const companies = new Map<string, Record<string, unknown>>();
  for (let i = 0; i < targets.length; i += 300) {
    const snapshots = await db.getAll(
      ...targets.slice(i, i + 300).map((id) => db.collection("nodes").doc(id)),
    );
    for (const snapshot of snapshots) {
      if (snapshot.exists) companies.set(snapshot.id, snapshot.data() ?? {});
    }
  }
  for (const change of floorCandidates) {
    const shown = (relations.get(change.id) ?? []).map(({ data }) => data);
    if (showsCandidacyAndPaidPost(shown, (id) => companies.get(id))) {
      change.parties = [OTHER_PARTY];
    }
    if (!sameParties(change.before, change.parties)) changes.push(change);
  }

  const added = new Map<string, number>();
  const dropped = new Map<string, number>();
  for (const { before, parties } of changes) {
    for (const party of parties.filter((p) => !before.includes(p))) {
      added.set(party, (added.get(party) ?? 0) + 1);
    }
    for (const party of before.filter((p) => !parties.includes(p))) {
      dropped.set(party, (dropped.get(party) ?? 0) + 1);
    }
  }
  console.log(
    `${pages.length} published person page(s) whose list no person set; ` +
      `${changes.length} ${commit ? "change" : "would change"}.`,
  );
  console.log(`  parties added: ${JSON.stringify(Object.fromEntries(added))}`);
  console.log(
    `  parties taken off: ${JSON.stringify(Object.fromEntries(dropped))}`,
  );
  for (const change of changes.slice(0, 20)) {
    console.log(
      `  ${change.id}  ${change.name}: ` +
        `${JSON.stringify(change.before)} -> ${JSON.stringify(change.parties)}`,
    );
  }
  if (changes.length > 20) console.log(`  ... and ${changes.length - 20} more`);

  if (!commit) {
    reportRemaining({ pages: changes.length });
    return;
  }
  let written = 0;
  for (let i = 0; i < changes.length; i += 150) {
    const chunk = changes.slice(i, i + 150);
    const snapshots = await db.getAll(
      ...chunk.map(({ id }) => db.collection("nodes").doc(id)),
    );
    const batch = db.batch();
    chunk.forEach((change, index) => {
      const snapshot = snapshots[index]!;
      const data = snapshot.data();
      // Changed by somebody else since it was read: left for the next run.
      if (
        !data ||
        data.partiesSource === "manual" ||
        !sameParties(asArray(data.parties as string[] | null), change.before)
      ) {
        return;
      }
      const now = Timestamp.now();
      const fields = withOwnParties(data, change.parties);
      const revisionRef = db.collection("revisions").doc();
      batch.set(revisionRef, {
        node_id: change.id,
        collection: "nodes",
        data: { ...withoutInternalFields(data), ...fields },
        update_time: now,
        update_user: AUTHOR,
        update_automatic: true,
        status: "approved",
        review_user: AUTHOR,
        review_time: now,
      });
      batch.update(snapshot.ref, {
        ...fields,
        ...(data.revision_id ? { revision_id: revisionRef } : {}),
      });
      written++;
    });
    await batch.commit();
  }
  console.log(
    `Changed the party list of ${written} page(s)` +
      (written < changes.length
        ? `; ${changes.length - written} changed meanwhile and were left.`
        : "."),
  );
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
