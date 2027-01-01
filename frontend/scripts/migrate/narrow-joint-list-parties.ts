import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  Timestamp,
  type DocumentSnapshot,
} from "firebase-admin/firestore";
import { withOwnParties } from "../../shared/mainParty";
import { asArray } from "../../shared/model";
import { placeClashes, type Candidacy } from "../../shared/twoPlaces";
import { withoutInternalFields } from "../../server/utils/revisions";
import { reportRemaining } from "./remaining";
import { skippedIds } from "./skip";

/**
 * Take off the pages, drafts too (decision on 2026-12-23), the party that only
 * a joint list gave them, where the person's own record names the other
 * partner (decision on 2026-12-09; `list_parties` in
 * data/pipelines/src/analysis/payloads/person.py).
 *
 * The import never takes a party off a page (`partiesAfterImport` in
 * shared/partyFloor.ts), so the pages up already keep both. Run this only once
 * the night builds people with that rule: before, it puts each party back.
 *
 * It reads a page's live candidacies, drafts included, as the pipeline reads
 * the person's: a run that shares an election with one somewhere else
 * (`placeClashes`) says nothing, and a joint list's own `party` field is not
 * read, since on Koalicja Obywatelska's it is the pipeline's reading of the
 * list.
 *
 * Left alone, and listed: a page whose list a person set (`partiesSource`),
 * and one that does not hold the partner its record names yet, which would be
 * left with neither until the night adds it. `--skip <id>[,<id>...]` leaves
 * out a page whose other partner is named by a run in no region of the site's:
 * it is not on the page, the night reads it, and would put the party back.
 *
 * Each page gets a revision, as the ingest files the parties it learns: on a
 * live page approved as written, on a draft waiting, as the version that
 * publishing it approves.
 *
 * Usage, against the running dev:prod-data emulator:
 *   npx tsx scripts/migrate/narrow-joint-list-parties.ts            # dry run
 *   npx tsx scripts/migrate/narrow-joint-list-parties.ts --commit
 * Against production:
 *   npx tsx scripts/migrate/narrow-joint-list-parties.ts --prod
 *   npx tsx scripts/migrate/narrow-joint-list-parties.ts --prod --commit
 */

const AUTHOR = "migration:narrow-joint-list-parties";

/** A joint list: the site's parties that stood on it, and what it gives where
 * nothing names the candidate's own (`partners_of_committee` and
 * `committee_to_party` in data/pipelines/src/scrapers/pkw/elections.py). */
type JointList = { partners: string[]; reading: string[] };

const TRZECIA_DROGA: JointList = {
  partners: ["PSL", "Polska 2050"],
  reading: ["PSL", "Polska 2050"],
};
const KONFEDERACJA_BS: JointList = {
  partners: ["Konfederacja", "Bezpartyjni Samorządowcy"],
  reading: ["Konfederacja", "Bezpartyjni Samorządowcy"],
};
const KOALICJA_OBYWATELSKA: JointList = {
  partners: ["Nowoczesna", "PO"],
  reading: ["PO"],
};

/** By the committee as `normaliseCommittee` writes it. */
export const JOINT_LISTS: Readonly<Record<string, JointList>> = {
  "kkw trzecia droga psl-pl2050 szymona hołowni": TRZECIA_DROGA,
  "koalicyjny komitet wyborczy trzecia droga polska 2050 szymona hołowni - polskie stronnictwo ludowe":
    TRZECIA_DROGA,
  "koalicyjny kw platforma obywatelska - prawo i sprawiedliwość": {
    partners: ["PO", "PiS"],
    reading: ["PO", "PiS"],
  },
  "kww konfederacja i bezpartyjni samorządowcy": KONFEDERACJA_BS,
  "komitet wyborczy wyborców konfederacja i bezpartyjni samorządowcy":
    KONFEDERACJA_BS,
  "kkw koalicja obywatelska": KOALICJA_OBYWATELSKA,
  "koalicyjny komitet wyborczy koalicja obywatelska": KOALICJA_OBYWATELSKA,
  "koalicyjny komitet wyborczy koalicja obywatelska po .n ipl zieloni":
    KOALICJA_OBYWATELSKA,
  "koalicyjny komitet wyborczy platforma.nowoczesna koalicja obywatelska":
    KOALICJA_OBYWATELSKA,
};

/** `normalise_committee`: case and spacing settled, nothing else. */
export function normaliseCommittee(committee: string): string {
  return committee.toLowerCase().split(/\s+/).filter(Boolean).join(" ");
}

/** A stored candidacy, as much of it as the rule reads. */
export type Run = {
  committee?: unknown;
  party?: unknown;
  member_parties?: unknown;
  backing_parties?: unknown;
};

function strings(value: unknown): string[] {
  if (typeof value === "string") return value ? [value] : [];
  return asArray(value as string[] | Record<string, string> | null).filter(
    (item): item is string => typeof item === "string" && !!item,
  );
}

function jointListOf(run: Run): JointList | undefined {
  return typeof run.committee === "string"
    ? JOINT_LISTS[normaliseCommittee(run.committee)]
    : undefined;
}

/** What a page's runs give it, under the old reading of joint lists and under
 * the rule. A run's statements and a list of one party give the same either
 * way. */
export function partiesOfRuns(runs: readonly Run[]): {
  before: Set<string>;
  after: Set<string>;
} {
  const named = new Set<string>();
  const joint: { list: JointList; stated: Set<string> }[] = [];
  for (const run of runs) {
    const stated = [
      ...strings(run.member_parties),
      ...strings(run.backing_parties),
    ];
    for (const party of stated) named.add(party);
    const list = jointListOf(run);
    if (list) joint.push({ list, stated: new Set(stated) });
    else for (const party of strings(run.party)) named.add(party);
  }
  const before = new Set(named);
  const after = new Set(named);
  for (const { list, stated } of joint) {
    for (const party of list.reading) before.add(party);
    const onRun = list.partners.filter((party) => stated.has(party));
    const elsewhere = list.partners.filter((party) => named.has(party));
    const given = onRun.length ? onRun : elsewhere.length ? elsewhere : null;
    for (const party of given ?? list.reading) after.add(party);
  }
  return { before, after };
}

/** The page's parties only a joint list's old reading gives, in the page's
 * order, and whether the page holds a partner the rule gives in their place:
 * where it does not, taking them off would leave it with neither. */
export function jointListOnly(
  stored: readonly string[],
  runs: readonly Run[],
): { drop: string[]; keepsAPartner: boolean } {
  const { before, after } = partiesOfRuns(runs);
  const drop = stored.filter((party) => before.has(party) && !after.has(party));
  const kept = new Set(stored.filter((party) => !drop.includes(party)));
  const keepsAPartner = runs.every((run) => {
    const list = jointListOf(run);
    if (!list || !list.partners.some((party) => drop.includes(party))) {
      return true;
    }
    return list.partners.some((party) => kept.has(party));
  });
  return { drop, keepsAPartner };
}

/** A stored election edge, for `placeClashes`. */
type StoredRun = Run & {
  source?: unknown;
  target?: unknown;
  start_date?: unknown;
  position?: unknown;
  by_election?: unknown;
  deleted?: unknown;
};

function candidacyOf(run: StoredRun): Candidacy | undefined {
  if (typeof run.source !== "string" || typeof run.target !== "string") {
    return undefined;
  }
  return {
    personId: run.source,
    regionId: run.target,
    startDate: typeof run.start_date === "string" ? run.start_date : null,
    position: typeof run.position === "string" ? run.position : null,
    byElection: run.by_election === true,
  };
}

/** A page's runs that speak for it: those not in two places at once. */
export function countedRuns<T extends StoredRun>(runs: readonly T[]): T[] {
  const clashing = new Set(
    placeClashes(runs, candidacyOf).flatMap((clash) => clash.rows),
  );
  return runs.filter((run) => !clashing.has(run));
}

type Plan = {
  doc: DocumentSnapshot;
  stored: string[];
  drop: string[];
};

const isUp = ({ doc }: Plan) => doc.get("published") === true;

async function main() {
  const isProd = process.argv.includes("--prod");
  const commit = process.argv.includes("--commit");
  if (!isProd) {
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  const db = getFirestore(
    initializeApp({ projectId: "koryta-pl" }),
    "koryta-pl",
  );
  console.log(
    `Connecting to ${isProd ? "PRODUCTION" : "local emulator"} Firestore` +
      (commit ? "" : " (dry run - pass --commit to apply)"),
  );

  const people = await db
    .collection("nodes")
    .where("type", "==", "person")
    .get();
  const skip = skippedIds(process.argv);
  // A removed or merged page is not a page, whatever its flag says.
  const live = people.docs.filter(
    (doc) =>
      doc.get("deleted") !== true &&
      !doc.get("merged_into") &&
      !skip.has(doc.id),
  );
  const ids = new Set(live.map((doc) => doc.id));

  // Every candidacy in one read of the fields the rule asks about, rather
  // than a query per page. A removed one says nothing.
  const edges = await db
    .collection("edges")
    .where("type", "==", "election")
    .select(
      "source",
      "target",
      "committee",
      "party",
      "member_parties",
      "backing_parties",
      "start_date",
      "position",
      "by_election",
      "deleted",
    )
    .get();
  const runsOf = new Map<string, StoredRun[]>();
  for (const doc of edges.docs) {
    const run = doc.data() as StoredRun;
    if (run.deleted === true || typeof run.source !== "string") continue;
    if (!ids.has(run.source)) continue;
    runsOf.set(run.source, [...(runsOf.get(run.source) ?? []), run]);
  }

  const due: Plan[] = [];
  const pinned: Plan[] = [];
  const waiting: Plan[] = [];
  for (const doc of live) {
    const stored = asArray(doc.get("parties") as string[] | null);
    const { drop, keepsAPartner } = jointListOnly(
      stored,
      countedRuns(runsOf.get(doc.id) ?? []),
    );
    if (drop.length === 0) continue;
    const plan = { doc, stored, drop };
    if (doc.get("partiesSource") === "manual") pinned.push(plan);
    else if (!keepsAPartner) waiting.push(plan);
    else due.push(plan);
  }

  const byParty = new Map<string, number>();
  for (const { drop } of due) {
    for (const party of drop) byParty.set(party, (byParty.get(party) ?? 0) + 1);
  }
  console.log(
    `${live.length} person page(s). ${due.length} hold a party only a joint ` +
      `list gives, ${due.filter(isUp).length} of them published: ` +
      `${commit ? "taking" : "would take"} off ` +
      [...byParty].map(([party, n]) => `${party} ${n}`).join(", ") +
      ".",
  );
  const show = (plans: Plan[]) => {
    for (const { doc, stored, drop } of plans.slice(0, 10)) {
      console.log(
        `  ${doc.id}  ${doc.get("name")}: ${stored.join(", ")} -> without ${drop.join(", ")}`,
      );
    }
    if (plans.length > 10) console.log(`  ... and ${plans.length - 10} more`);
  };
  show(due);
  if (pinned.length > 0) {
    console.log(
      `${pinned.length} more would lose one, but a person set their list; ` +
        `left for a person:`,
    );
    show(pinned);
  }
  if (waiting.length > 0) {
    console.log(
      `${waiting.length} do not hold the partner their record names yet; ` +
        `left until the night adds it:`,
    );
    show(waiting);
  }

  if (!commit) {
    reportRemaining({ pages: due.length });
    return;
  }

  let batch = db.batch();
  let pending = 0;
  for (const plan of due) {
    const { doc, stored, drop } = plan;
    const data = doc.data() ?? {};
    const fields = withOwnParties(
      data,
      stored.filter((party) => !drop.includes(party)),
    );
    const now = Timestamp.now();
    const revisionRef = db.collection("revisions").doc();
    const settled = isUp(plan) || !!data.revision_id;
    batch.set(revisionRef, {
      node_id: doc.id,
      collection: "nodes",
      data: { ...withoutInternalFields(data), ...fields },
      update_time: now,
      update_user: AUTHOR,
      update_automatic: true,
      ...(settled
        ? { status: "approved", review_user: AUTHOR, review_time: now }
        : { status: "pending" }),
    });
    batch.update(
      doc.ref,
      { ...fields, ...(data.revision_id ? { revision_id: revisionRef } : {}) },
      { lastUpdateTime: doc.updateTime! },
    );
    pending += 2;
    if (pending >= 400) {
      await batch.commit();
      batch = db.batch();
      pending = 0;
    }
  }
  if (pending > 0) await batch.commit();
  console.log(`Took a joint-list party off ${due.length} page(s).`);
  console.log("Re-run the dry run: it must report nothing left to change.");
}

// Importable by the tests, which check the decisions without Firestore.
if (process.argv[1]?.endsWith("narrow-joint-list-parties.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
