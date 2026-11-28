import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  Timestamp,
  type DocumentSnapshot,
} from "firebase-admin/firestore";
import { pageIsPublic } from "../../shared/model";
import {
  distinctAliases,
  nameChunksToWrite,
  searchAliases,
} from "../../shared/search";
import { withoutInternalFields } from "../../server/utils/revisions";
import { reportRemaining } from "./remaining";

/**
 * Give the companies readers search for by a short name the other names
 * (`aliases`) they search by.
 *
 * Readers type what the press calls a company, and the register calls it
 * something longer. On 11-23 „pge giek” found nothing three times, and twice
 * the reader went on to propose adding PGE GÓRNICTWO I ENERGETYKA
 * KONWENCJONALNA, which has had a page all along. „pgg”, „paih”, „pzu życie”,
 * „cpk” and „plk” found nothing since then either. A place now carries the
 * names people know it by, edited on its page like any other field and indexed
 * with its name by the trigger (`searchAliases`, `onNodeWritten` in
 * functions/src/nodes.ts; decision on 2026-11-28). This writes the first ones,
 * by KRS number, or by node id for an institution outside the register.
 *
 * A page that carries an `aliases` field already, empty included, keeps it:
 * once the field is there its names are people's to decide, and adding one
 * back that somebody took off would undo them. That is also what keeps a dry
 * run at zero after the run, so this can go to `archive/`.
 *
 * A KRS number carried by several live pages - a duplicate nobody has merged -
 * names the published one, where exactly one is; otherwise the names wait for
 * the merge. Each change is an approved revision as well as the field, as
 * `apply-company-categories.ts` files them, so the page's history shows it.
 *
 * The index is the trigger's to write, and the run writes it too where the
 * stored one lacks the names: a deployed trigger agrees and writes nothing
 * more, and one from before this change puts back the index of the name
 * alone, which the next dry run reports. So: roll out the site, deploy the
 * function (firebase deploy --only functions:onNodeWritten), then run this.
 *
 * Usage, against the running dev:prod-data emulator:
 *   npx tsx scripts/migrate/set-company-aliases.ts            # dry run
 *   npx tsx scripts/migrate/set-company-aliases.ts --commit
 * Against production:
 *   npx tsx scripts/migrate/set-company-aliases.ts --prod
 *   npx tsx scripts/migrate/set-company-aliases.ts --prod --commit
 */

/** Other names for one company, written as they are usually written. */
export type AliasTarget = { aliases: string[] } & (
  { krs: string } | { nodeId: string }
);

export const TARGETS: AliasTarget[] = [
  { krs: "0000009831", aliases: ["PZU"] },
  { krs: "0000030211", aliases: ["PZU Życie"] },
  { krs: "0000019193", aliases: ["PKP"] },
  { krs: "0000037568", aliases: ["PLK", "PKP PLK"] },
  { krs: "0000026438", aliases: ["PKO", "PKO BP", "PKO Bank Polski"] },
  { krs: "0000197596", aliases: ["PSE"] },
  { krs: "0000014843", aliases: ["Pekao"] },
  { krs: "0000466256", aliases: ["PFR"] },
  { krs: "0000489456", aliases: ["PGZ"] },
  { krs: "0000709363", aliases: ["PGG"] },
  { krs: "0000759991", aliases: ["CPK"] },
  { krs: "0000072093", aliases: ["JSW"] },
  { krs: "0000032334", aliases: ["PGE GiEK", "GiEK"] },
  { krs: "0000100679", aliases: ["TVP"] },
  { krs: "0001025154", aliases: ["PPL"] },
  { krs: "0000037957", aliases: ["ARP"] },
  { krs: "0000374001", aliases: ["PSG"] },
  { krs: "0000062594", aliases: ["PWPW"] },
  { krs: "0000028860", aliases: ["PKN Orlen"] },
  // Polska Agencja Inwestycji i Handlu.
  { krs: "0000109815", aliases: ["PAIH"] },
  // Krajowy Ośrodek Wsparcia Rolnictwa, which has no KRS number.
  { nodeId: "etKUYxK5UkYlmPrysKX6", aliases: ["KOWR"] },
];

const AUTHOR = "migration:set-company-aliases";

/** A node document as read. */
export type Candidate = { id: string; data: Record<string, unknown> };

/** What the run does about one target. */
export type Step = {
  target: AliasTarget;
  /** The page the names go on; absent where none could be told. */
  node?: { id: string; name: string; hasRevision: boolean };
  /** Why there is no page, which of several it is, or that it has a list. */
  note?: string;
  /** The list to write, where the page carries none yet. */
  aliases?: string[];
  /** The index to write, where the stored one is not the one its name and
   * other names give. */
  chunks?: string[];
};

/** How a target is named in the report. */
export function targetLabel(target: AliasTarget): string {
  return "krs" in target ? `KRS ${target.krs}` : `node ${target.nodeId}`;
}

/** The page `target` names among the documents read for it - every node
 * carrying its KRS number, or the node of its id - and what to write there. */
export function planTarget(target: AliasTarget, candidates: Candidate[]): Step {
  const live = candidates.filter(
    ({ data }) => data.type === "place" && data.deleted !== true,
  );
  let chosen: Candidate | undefined = live.length === 1 ? live[0] : undefined;
  let note: string | undefined;
  if (live.length === 0) {
    return { target, note: "no live company page" };
  }
  if (live.length > 1) {
    const published = live.filter(({ data }) => pageIsPublic(data));
    if (published.length !== 1) {
      return {
        target,
        note: `${live.length} live pages and no one published page among them`,
      };
    }
    chosen = published[0];
    note =
      `${live.length} live pages, the published one; the others: ` +
      live
        .filter((candidate) => candidate !== chosen)
        .map(({ id }) => id)
        .join(", ");
  }

  const { id, data } = chosen!;
  if (typeof data.name !== "string" || !data.name) {
    return { target, note: `page ${id} has no name` };
  }
  const node = { id, name: data.name, hasRevision: !!data.revision_id };

  // Once the field is there, its names are people's to decide.
  const own = data.aliases !== undefined;
  const aliases = own ? searchAliases(data) : distinctAliases(target.aliases);
  const chunks = nameChunksToWrite(
    data.name,
    data.nameChunksLower,
    "place",
    aliases,
  );
  if (own) {
    note = [note, `carries its own list: ${aliases.join(", ") || "-"}`]
      .filter(Boolean)
      .join("; ");
  }
  return {
    target,
    node,
    ...(note ? { note } : {}),
    ...(own ? {} : { aliases }),
    ...(chunks ? { chunks } : {}),
  };
}

/** The report's line for one step. */
export function describeStep(step: Step): string {
  const wanted = step.target.aliases.join(", ");
  if (!step.node) {
    return `  MISS ${targetLabel(step.target)}  ${wanted}: ${step.note}`;
  }
  const doing = [
    step.aliases ? `writes ${step.aliases.join(", ")}` : undefined,
    step.chunks ? "re-indexes" : undefined,
  ].filter(Boolean);
  return (
    `  ${targetLabel(step.target)}  ${wanted}  ->  ${step.node.id}  ` +
    `${JSON.stringify(step.node.name)}: ` +
    (doing.length > 0 ? doing.join(", ") : "nothing to do") +
    (step.note ? ` (${step.note})` : "")
  );
}

/** What a dry run reports as left to write. */
export function remaining(steps: Step[]): { aliases: number; index: number } {
  return {
    aliases: steps.filter((step) => step.aliases).length,
    index: steps.filter((step) => step.chunks).length,
  };
}

/** The documents each target names, read one query each rather than by a
 * scan of every place. */
async function read(
  db: FirebaseFirestore.Firestore,
): Promise<Map<AliasTarget, DocumentSnapshot[]>> {
  const found = new Map<AliasTarget, DocumentSnapshot[]>();
  for (const target of TARGETS) {
    if ("krs" in target) {
      const snapshot = await db
        .collection("nodes")
        .where("krsNumber", "==", target.krs)
        .get();
      found.set(target, snapshot.docs);
    } else {
      const doc = await db.collection("nodes").doc(target.nodeId).get();
      found.set(target, doc.exists ? [doc] : []);
    }
  }
  return found;
}

async function main() {
  const isProd = process.argv.includes("--prod");
  const commit = process.argv.includes("--commit");

  if (!isProd) {
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }

  const app = initializeApp({ projectId: "koryta-pl" });
  const db = getFirestore(app, "koryta-pl");
  console.log(
    `Connecting to ${isProd ? "PRODUCTION" : "local emulator"} Firestore` +
      (commit ? "" : " (dry run - pass --commit to apply)"),
  );

  const found = await read(db);
  const snapshots = new Map<string, DocumentSnapshot>();
  const steps = TARGETS.map((target) => {
    const docs = found.get(target) ?? [];
    for (const doc of docs) snapshots.set(doc.id, doc);
    return planTarget(
      target,
      docs.map((doc) => ({ id: doc.id, data: doc.data() ?? {} })),
    );
  });
  for (const step of steps) console.log(describeStep(step));
  const left = remaining(steps);
  console.log(
    `${left.aliases} page(s) to give other names, ${left.index} index(es) to rewrite, ` +
      `${steps.filter((step) => !step.node).length} miss(es).`,
  );

  if (!commit) {
    console.log("Dry run - nothing written.");
    reportRemaining(left);
    return;
  }

  const batch = db.batch();
  let writes = 0;
  for (const step of steps) {
    if (!step.node || (!step.aliases && !step.chunks)) continue;
    const snapshot = snapshots.get(step.node.id)!;
    const update: Record<string, unknown> = {};
    if (step.chunks) update.nameChunksLower = step.chunks;
    if (step.aliases) {
      update.aliases = step.aliases;
      // A revision is the whole page, so it starts from what is stored.
      const revisionRef = db.collection("revisions").doc();
      batch.set(revisionRef, {
        node_id: step.node.id,
        collection: "nodes",
        data: {
          ...withoutInternalFields(snapshot.data() ?? {}),
          aliases: step.aliases,
        },
        update_time: Timestamp.now(),
        update_user: AUTHOR,
        update_automatic: true,
        status: "approved",
        review_user: AUTHOR,
        review_time: Timestamp.now(),
      });
      // A draft stays one: only a page with an approved revision is pointed
      // at this one.
      if (step.node.hasRevision) update.revision_id = revisionRef;
    }
    // The fields alone, and only on the page as it was read: a rename in
    // between fails the run rather than being indexed under the old name.
    batch.update(snapshot.ref, update, {
      lastUpdateTime: snapshot.updateTime!,
    });
    writes++;
  }
  if (writes > 0) await batch.commit();
  console.log(`Wrote ${writes} page(s).`);
  console.log("Re-run the dry run: it must report nothing left to do.");
}

// Importable by the tests, which check the decision without Firestore.
if (process.argv[1]?.endsWith("set-company-aliases.ts")) {
  main()
    .then(() => process.exit(process.exitCode ?? 0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
