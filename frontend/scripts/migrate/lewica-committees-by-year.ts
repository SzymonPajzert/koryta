import { readFileSync } from "node:fs";
import { initializeApp } from "firebase-admin/app";
import {
  FieldValue,
  getFirestore,
  Timestamp,
  type DocumentSnapshot,
  type Firestore,
  type WriteBatch,
} from "firebase-admin/firestore";
import { sortParties } from "../../shared/misc";
import { approvedRevisionId, asArray, pageIsPublic } from "../../shared/model";
import { withoutInternalFields } from "../../server/utils/revisions";
import { reportRemaining } from "./remaining";

/**
 * Read the two Lewica committees by election year on what is stored, as the
 * pipeline now does (decision on 2026-11-18, `committee_by_year` in
 * data/pipelines/src/scrapers/pkw/elections.py).
 *
 * The pipeline read „KKW Lewica”, the name of Nowa Lewica's 2024 local lists,
 * as SLD, and „Koalicyjny Komitet Wyborczy Lewica” as Nowa Lewica in every
 * year. That is its 2024 European list, but in 2010 a local list of that name
 * was not SLD's, and Nowa Lewica did not exist yet. On the 2026-12-09 export
 * 157 stored 2024 runs said SLD (38 live, 4 removed) and 9 of 2010 said Nowa
 * Lewica (none live).
 *
 * The candidacies: each such run takes the party its year gives, Nowa Lewica
 * in 2024 and none in 2010. A candidacy's party is part of what says which run
 * it is (`edgeIdentity` in server/utils/edges.ts), so a night that reads a
 * 2024 run one way while the stored copy says the other takes it for another
 * run and writes it again beside the copy. Run it the day the pipeline change
 * reaches main, before that night: not earlier, as the old reading does the
 * same.
 *
 * The pages: the ingest only ever adds a party, so a page that took SLD or
 * Nowa Lewica from such a run alone keeps it. Which pages did is read off the
 * night's payloads and the export outside this repository, as the list names
 * people; `--pages <csv>` takes that list once reviewed, one page a row,
 * `group,id,...`:
 *
 * - `sld-2024`: SLD comes off, and Nowa Lewica goes on where a 2024 KKW Lewica
 *   run is still on the page;
 * - `nowa-lewica-2010`: Nowa Lewica comes off.
 *
 * Each page is checked again first, and left alone where it holds the party no
 * more, where another of its runs says the party, where a person set its list
 * (`partiesSource`), or where a published page would name no party.
 *
 * Every change is a revision by `AUTHOR`, approved where the document is
 * shown by an approved revision or is live, and the document is updated in
 * place, as long as nothing wrote to it since it was read.
 *
 * Usage, against the running dev:prod-data emulator:
 *   npx tsx scripts/migrate/lewica-committees-by-year.ts                 # dry run
 *   npx tsx scripts/migrate/lewica-committees-by-year.ts --pages <csv>   # pages too
 *   npx tsx scripts/migrate/lewica-committees-by-year.ts --pages <csv> --commit
 * Against production:
 *   npx tsx scripts/migrate/lewica-committees-by-year.ts --prod --pages <csv>
 *   npx tsx scripts/migrate/lewica-committees-by-year.ts --prod --pages <csv> --commit
 */

const AUTHOR = "migration:lewica-committees-by-year";

const SLD = "SLD";
const NOWA_LEWICA = "Nowa Lewica";

export type Group = "sld-2024" | "nowa-lewica-2010";

type Data = Record<string, unknown>;

/** A committee as the ingest compares it: case and spacing folded. */
function folded(value: unknown): string {
  return String(value ?? "")
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .join(" ");
}

function runOf(edge: Data, committee: string, year: string): boolean {
  return (
    edge.type === "election" &&
    folded(edge.committee) === committee &&
    String(edge.start_date ?? "").slice(0, 4) === year
  );
}

/** Whether a stored candidacy is a run of the 2024 KKW Lewica lists. */
export function isKkwLewica2024(edge: Data): boolean {
  return runOf(edge, "kkw lewica", "2024");
}

/** The party a stored candidacy takes, null for none, or undefined where it
 * keeps its own: only the old reading of the two committees changes. */
export function relabelled(edge: Data): { party: string | null } | undefined {
  if (isKkwLewica2024(edge) && edge.party === SLD) {
    return { party: NOWA_LEWICA };
  }
  if (
    runOf(edge, "koalicyjny komitet wyborczy lewica", "2010") &&
    edge.party === NOWA_LEWICA
  ) {
    return { party: null };
  }
  return undefined;
}

/** The pages of the reviewed list, by id. Strict: a line it cannot read is an
 * error rather than a page silently left out. Only the first two columns are
 * read; the rest are the reviewer's. */
export function parseReviewedList(text: string): Map<string, Group> {
  const lines = text.split(/\r?\n/).filter((line) => line.trim() !== "");
  const cells = (line: string) =>
    line
      .split(",")
      .slice(0, 2)
      .map((cell) => cell.trim().replace(/^"(.*)"$/, "$1"));
  const [header = "", ...rows] = lines;
  const [first, second] = cells(header);
  if (first !== "group" || second !== "id") {
    throw new Error('The list has to start with the columns "group,id"');
  }
  const pages = new Map<string, Group>();
  for (const [index, line] of rows.entries()) {
    const [group, id] = cells(line);
    const where = `list line ${index + 2}`;
    if (group !== "sld-2024" && group !== "nowa-lewica-2010") {
      throw new Error(`${where}: "${group}" is no group`);
    }
    if (!id || !/^[A-Za-z0-9_-]+$/.test(id)) {
      throw new Error(`${where}: "${id}" is not a node id`);
    }
    pages.set(id, group);
  }
  return pages;
}

/** A listed page's new parties, or why it is left alone. */
export type PagePlan = { parties: string[] } | { leftAlone: string };

function partiesOf(value: unknown): string[] {
  return asArray(value as string[] | Record<string, string> | undefined);
}

/** What a listed page should name, read against its candidacies as they stand
 * once relabelled. Undefined where it holds the party no more. */
export function planPage(
  group: Group,
  node: Data,
  candidacies: readonly Data[],
): PagePlan | undefined {
  const party = group === "sld-2024" ? SLD : NOWA_LEWICA;
  const parties = partiesOf(node.parties);
  if (!parties.includes(party)) return undefined;
  if (node.partiesSource === "manual") {
    return { leftAlone: "a person set its parties" };
  }
  const live = candidacies.filter((edge) => edge.deleted !== true);
  const says = live.some(
    (edge) =>
      edge.party === party ||
      partiesOf(edge.member_parties).includes(party) ||
      partiesOf(edge.backing_parties).includes(party),
  );
  if (says) return { leftAlone: `another run says ${party}` };

  const next = new Set(parties.filter((held) => held !== party));
  if (group === "sld-2024" && live.some(isKkwLewica2024)) {
    next.add(NOWA_LEWICA);
  }
  if (next.size === 0 && pageIsPublic(node)) {
    return { leftAlone: "a published page would name no party" };
  }
  return { parties: sortParties(next) };
}

function argValue(flag: string): string | undefined {
  const index = process.argv.indexOf(flag);
  return index === -1 ? undefined : process.argv[index + 1];
}

/** A revision of `data` by `AUTHOR`, approved where the document is shown by
 * an approved revision or is live, as clear-unticked-elected.ts files its own,
 * and `update` written to the document if nothing wrote to it since. */
function revise(
  db: Firestore,
  batch: WriteBatch,
  snapshot: DocumentSnapshot,
  collection: "nodes" | "edges",
  data: Data,
  update: Data,
) {
  const stored = snapshot.data() ?? {};
  const approve =
    approvedRevisionId(stored.revision_id) !== undefined ||
    pageIsPublic(stored);
  const revisionRef = db.collection("revisions").doc();
  const now = Timestamp.now();
  batch.set(revisionRef, {
    node_id: snapshot.id,
    collection,
    data,
    update_time: now,
    update_user: AUTHOR,
    update_automatic: true,
    status: approve ? "approved" : "pending",
    ...(approve ? { review_user: AUTHOR, review_time: now } : {}),
  });
  batch.update(
    snapshot.ref,
    { ...update, ...(approve ? { revision_id: revisionRef } : {}) },
    { lastUpdateTime: snapshot.updateTime },
  );
}

async function main() {
  const isProd = process.argv.includes("--prod");
  const commit = process.argv.includes("--commit");
  const listPath = argValue("--pages");
  if (!isProd) {
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  const db = getFirestore(
    initializeApp({ projectId: "koryta-pl" }),
    "koryta-pl",
  );
  console.info(
    `${isProd ? "PRODUCTION" : `emulator ${process.env.FIRESTORE_EMULATOR_HOST}`}, ` +
      `${commit ? "writing" : "dry run"}`,
  );

  const edges = await db
    .collection("edges")
    .where("type", "==", "election")
    .get();
  const changes: { doc: DocumentSnapshot; party: string | null }[] = [];
  // The candidacies as they will stand, for the pages to be read against.
  const bySource = new Map<string, Data[]>();
  for (const doc of edges.docs) {
    const data = doc.data();
    const change = relabelled(data);
    if (change) changes.push({ doc, party: change.party });
    const source = String(data.source);
    const runs = bySource.get(source) ?? [];
    runs.push(change ? { ...data, party: change.party } : data);
    bySource.set(source, runs);
  }
  const toNowaLewica = changes.filter(({ party }) => party !== null).length;
  console.info(
    `${edges.size} candidacies: ${toNowaLewica} 2024 KKW Lewica runs saying ` +
      `SLD take Nowa Lewica, ${changes.length - toNowaLewica} 2010 runs of ` +
      `„Koalicyjny Komitet Wyborczy Lewica” lose Nowa Lewica.`,
  );

  const plans: { snapshot: DocumentSnapshot; parties: string[] }[] = [];
  if (listPath) {
    const listed = parseReviewedList(readFileSync(listPath, "utf8"));
    const refs = [...listed.keys()].map((id) => db.collection("nodes").doc(id));
    const snapshots: DocumentSnapshot[] = [];
    for (let i = 0; i < refs.length; i += 100) {
      snapshots.push(...(await db.getAll(...refs.slice(i, i + 100))));
    }
    let done = 0;
    for (const snapshot of snapshots) {
      const node = snapshot.data();
      const name = `${node?.name ?? "?"} (${snapshot.id})`;
      if (!node || node.deleted === true || node.merged_into) {
        console.info(`  left alone, no longer a page: ${name}`);
        continue;
      }
      const plan = planPage(
        listed.get(snapshot.id)!,
        node,
        bySource.get(snapshot.id) ?? [],
      );
      if (!plan) {
        done++;
      } else if ("leftAlone" in plan) {
        console.info(`  left alone, ${plan.leftAlone}: ${name}`);
      } else {
        plans.push({ snapshot, parties: plan.parties });
        console.info(
          `  ${partiesOf(node.parties).join(", ")} -> ` +
            `${plan.parties.join(", ") || "(none)"}: ${name}`,
        );
      }
    }
    console.info(
      `${listed.size} listed pages: ${plans.length} to change, ${done} ` +
        `hold the party no more.`,
    );
  }

  if (!commit) {
    reportRemaining({ candidacies: changes.length, pages: plans.length });
    console.info("Dry run. Re-run with --commit to apply.");
    return;
  }

  let batch = db.batch();
  let pending = 0;
  const written = async () => {
    pending += 2;
    if (pending < 400) return;
    await batch.commit();
    batch = db.batch();
    pending = 0;
  };
  for (const { doc, party } of changes) {
    const data = withoutInternalFields(doc.data() ?? {});
    if (party === null) delete data.party;
    else data.party = party;
    revise(db, batch, doc, "edges", data, {
      party: party ?? FieldValue.delete(),
    });
    await written();
  }
  for (const { snapshot, parties } of plans) {
    const data = { ...withoutInternalFields(snapshot.data() ?? {}), parties };
    revise(db, batch, snapshot, "nodes", data, { parties });
    await written();
  }
  if (pending > 0) await batch.commit();
  console.info(
    `Relabelled ${changes.length} candidacies and changed ${plans.length} ` +
      `pages, each with a revision by ${AUTHOR}. Re-run the dry run: it must ` +
      `report nothing left to change.`,
  );
}

// Importable by the tests, which check the decisions without Firestore.
if (process.argv[1]?.endsWith("lewica-committees-by-year.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
