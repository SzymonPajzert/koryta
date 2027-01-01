import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  type Firestore,
  type Query,
  type QueryDocumentSnapshot,
} from "firebase-admin/firestore";
import { z } from "zod";
import {
  applyNodeMerge,
  edgesTouching,
  mergeRefusal,
  planNodeMerge,
} from "../../server/utils/merge";
import { chunksOf } from "../../server/utils/parallel";
import { sameStoredValue } from "../../server/utils/revisions";
import {
  commitSchema,
  recording,
  undoing,
  type CommitReceipt,
} from "./receipt";
import { reportRemaining } from "./remaining";

/**
 * Move the seats the register disagrees with to the region it names.
 *
 * Some companies on the site are seated in the wrong place. Until 2026-12-24
 * the pipelines took rejestr.io's code of a place over the register's words,
 * which put Bank Pekao in Olsztyn (`take_from_odpis` in
 * data/pipelines/src/scrapers/krs/list.py), and other companies have moved. The
 * company ingest resolves them correctly and deliberately will not act: a
 * second seat from a different region is a disagreement, not a second fact, so
 * it leaves the stored edge alone (see `findSeatFromAnotherRegion` in
 * `server/api/ingest/company.post.ts`). This is the hand that resolves it.
 *
 * THE LIST has a line of JSON for each company, `{"krs", "teryt"}`, its code as
 * the ingest would get it: a dump of `CompaniesPayloads` will do. A list made
 * from an export also says where the seat was then (`"from": "teryt2862"`), and
 * one moved since is left alone. READ THE DRY RUN FIRST: the register can be
 * the one that is wrong, and `--skip` leaves such a company where it is.
 *
 * A line `{"half": "teryt1406114"}` names a region that is only the town (4) or
 * the villages (5) of a gmina miejsko-wiejska. It is merged into the gmina, as
 * an administrator merges two pages (`applyNodeMerge`), but for its link from
 * the region above, as the gmina has its own.
 *
 * IT MOVES THE EDGE, it does not delete and recreate. The edge is the same
 * fact - this company sits somewhere - stated about the wrong region, so what
 * it needs is a correction, not a removal and a replacement. Keeping the
 * document keeps its revision history, its `published` flag and its
 * `references`, and the site never sees the company with two seats or none.
 *
 * TWO SHAPES OF EDGE, exactly as `split-seat-edges.ts` found:
 *
 *   a random id, from before ids were derived -> `update` the `source`.
 *     Nothing reads an edge's id; `findEdge` queries on (source, target, type).
 *
 *   `edge_<source>_<target>_seat` -> the document must MOVE. Leaving it at an
 *     id naming the old region is not untidiness, it is a live hazard: if that
 *     region ever legitimately becomes an owner or seat of this company,
 *     `createEdge` computes that same id, `findEdge` misses because the source
 *     no longer matches, and `createRevisionTransaction` does `batch.set` -
 *     silently overwriting the seat this script just corrected.
 *
 * THE REVISIONS ARE NOT OPTIONAL, and for the reason `split-seat-edges.ts`
 * gives about `data.type`: each says what the edge said, and the edge's
 * approved one has to agree with it. Every revision pointing at the edge has
 * its `data.source` corrected, and a moved edge has its revisions repointed by
 * `node_id` in the same batch.
 *
 * Revisions are corrected, never deleted. Deleting the last revision for an id
 * is what mints a phantom node: `functions/src/revisions.ts` reacts to an empty
 * revision list with `nodes/<node_id>.set({revisions: null}, {merge: true})`,
 * and `set` with merge creates the document - so a typeless, nameless node
 * appears under the edge's id. Repointing is an update, and it resolves to the
 * new id, which has revisions.
 *
 * WHAT IT WILL NOT DO:
 *   - move a seat to a wider region than the one it has. Where the payload
 *     carries only a województwo, that is all it knows, and the powiat the
 *     seat names would be lost.
 *   - touch a company with more than one seat. 65 arrive with a duplicate pair
 *     from before ids were derived; that is a different repair and collapsing
 *     them here would hide it.
 *   - move onto an id that is already taken.
 *   - invent a region. A register TERYT with no node is reported and skipped.
 *
 * A seat is a commit of its own, read again just before it. Its receipt is
 * saved beside the list before the commit, and `--undo` puts back what the
 * receipt names (`undoing` in receipt.ts).
 *
 * Usage, from frontend/ after `npx nuxt prepare`, with the list and the receipt
 * kept out of the repository:
 *   run() { npx tsx --tsconfig .nuxt/tsconfig.server.json scripts/migrate/fix-stale-seats.ts "$@"; }
 *   run list.jsonl                         # dry run, emulator
 *   run list.jsonl --prod                  # dry run, PRODUCTION
 *   run list.jsonl --prod --commit
 *   run --undo list-receipt-<time>.json --prod --commit
 *   ... --skip <krs>[,<krs>...]            # leaves those companies' seats
 *
 * The regions' own counters follow within minutes (`sweepEdgeStats`), the home
 * map and every employee's `targetNodeIds` with the night's recount
 * (/api/stats/computeNodes).
 */

const AUTHOR = { uid: "migration:fix-stale-seats" };

/** Values one `in` filter takes. */
const IN_LIMIT = 30;

/** What the register says about one company's seat, and where the list found
 * it. */
export type Row = { krs: string; teryt: string; from?: string };

/** A list, a receipt or a command line this cannot act on. */
class UsageError extends Error {}

/** The objects among the lines of a dump.
 *
 * Splits on `\r` as well as `\n`, and skips anything that is not JSON:
 * `koryta --output stderr` writes its rows to the stream tqdm draws progress
 * bars on, so a real dump carries hundreds of "Downloading files: 4it [...]"
 * lines between the payloads. Same parser shape as `create-region-nodes.ts`.
 */
function* objects(text: string): Generator<Record<string, unknown>> {
  for (const line of text.split(/[\r\n]+/)) {
    const trimmed = line.trim();
    if (!trimmed.startsWith("{")) continue;
    try {
      const row = JSON.parse(trimmed);
      yield typeof row?.payload === "string" ? JSON.parse(row.payload) : row;
    } catch {
      continue;
    }
  }
}

/** The payload rows in a `CompaniesPayloads` dump, or a list.
 *
 * Takes the text rather than a path so it can be tested without a file, the
 * way `seed-public-institutions.ts` exposes its name list.
 */
export function parseRows(text: string): Row[] {
  const rows: Row[] = [];
  const seen = new Set<string>();
  for (const row of objects(text)) {
    // `teryt_code` is what the pipeline emits; the uploader renames it to
    // `teryt` before posting, so accept whichever reached the file.
    const teryt = row.teryt_code ?? row.teryt;
    if (!row.krs || typeof teryt !== "string" || !teryt.trim()) continue;
    const krs = String(row.krs).padStart(10, "0");
    // First wins. A dump re-run into the same file states each company twice,
    // and the two agree - taking one is what stops the edge being "moved" to
    // where it already is.
    if (seen.has(krs)) continue;
    seen.add(krs);
    const from = typeof row.from === "string" ? { from: row.from } : {};
    rows.push({ krs, teryt: teryt.trim(), ...from });
  }
  return rows;
}

/** The halves of gminy a list names, each by its region's id. */
export function parseHalves(text: string): string[] {
  const halves = [...objects(text)].flatMap(({ half }) => half ?? []);
  const wrong = halves.find((id) => !/^teryt\d{6}[45]$/.test(String(id)));
  if (wrong !== undefined) throw new UsageError(`${wrong} is no half`);
  return halves.map(String);
}

/** The region a seat TERYT resolves to, exactly as the ingest resolves it.
 *
 * Reimplemented rather than imported: `findRegionByTeryt` is not exported and
 * queries Firestore per call. The rule has to be the same one, or this script
 * would "correct" a seat to a region the next ingest disagrees with - so it is
 * the same two candidates in the same order. Exact code first, then the powiat
 * above it: a seat TERYT is six digits, a gmina's without its kind, which
 * matches no gmina node (`Regions` mints those as WOJ+POW+GMI+RODZ) and falls
 * through to the powiat, which is where the site records a seat anyway.
 */
export function resolveRegionId(
  teryt: string,
  hasNode: (id: string) => boolean,
  regionIdByTeryt: (teryt: string) => string | undefined,
): string | null {
  const candidates = teryt.length > 4 ? [teryt, teryt.slice(0, 4)] : [teryt];
  for (const code of candidates) {
    if (hasNode(`teryt${code}`)) return `teryt${code}`;
    const byField = regionIdByTeryt(code);
    if (byField) return byField;
  }
  return null;
}

export type SeatPlan =
  | { action: "agrees" }
  /** A random id, from before ids were derived. Nothing reads an edge's id -
   * `findEdge` queries on (source, target, type) - so the document stays where
   * it is and keeps its revision pointer, `published` flag and `references`. */
  | { action: "update"; to: string }
  /** `edge_<source>_<target>_seat`. Leaving it at an id naming the old region
   * is not untidiness, it is a live hazard: if that region ever legitimately
   * becomes an owner or seat of this company, `createEdge` computes that same
   * id, `findEdge` misses because the source no longer matches, and
   * `createRevisionTransaction` does `batch.set` - silently overwriting the
   * seat this script just corrected. */
  | { action: "move"; to: string; newId: string };

/** What to do with one seat, given where the register puts the company. */
export function seatPlan(
  edge: { id: string; source: string; target: string },
  registerRegionId: string,
): SeatPlan {
  if (edge.source === registerRegionId) return { action: "agrees" };
  const derivedId = `edge_${edge.source}_${edge.target}_seat`;
  if (edge.id !== derivedId) return { action: "update", to: registerRegionId };
  return {
    action: "move",
    to: registerRegionId,
    newId: `edge_${registerRegionId}_${edge.target}_seat`,
  };
}

/** Whether the register's region is wider than the seat's: a TERYT is longer
 * the smaller the place it names, two digits for a województwo. */
export function isWider(registerTeryt: string, seatTeryt: string): boolean {
  return registerTeryt.length < seatTeryt.length;
}

/** The list or the receipt to read, and the KRS numbers to leave alone. A
 * `--skip` of anything but numbers is refused: read as none, it would move the
 * seat it was meant to keep. */
export function parseArguments(args: string[]) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      undo: { type: "string" },
      skip: { type: "string" },
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
    },
  });
  const [list, ...more] = positionals;
  const { undo, skip, prod, commit } = values;
  if (more.length > 0 || Boolean(list) === Boolean(undo)) {
    throw new UsageError("Name one list, or --undo <receipt>");
  }
  const kept = skip?.split(",").map((krs) => krs.trim()) ?? [];
  if (!kept.every((krs) => /^\d{1,10}$/.test(krs))) {
    throw new UsageError("--skip takes KRS numbers: --skip <krs>[,<krs>...]");
  }
  return {
    list,
    undo,
    skip: new Set(kept.map((krs) => krs.padStart(10, "0"))),
    prod,
    commit,
  };
}

type Region = { id: string; teryt: string; name: string };

/** Whether a page is out of use: removed, or merged into another. */
const isRetiredPage = ({ deleted, merged_into }: Record<string, unknown>) =>
  deleted === true || (typeof merged_into === "string" && merged_into !== "");

/** The regions of the site by id, less those taken down. */
async function readRegions(db: Firestore): Promise<Map<string, Region>> {
  const { docs } = await db
    .collection("nodes")
    .where("type", "==", "region")
    .get();
  return new Map(
    docs
      .filter((doc) => doc.data().deleted !== true)
      .map((doc) => {
        const { teryt = "", name = doc.id } = doc.data();
        return [
          doc.id,
          { id: doc.id, teryt: String(teryt), name: String(name) },
        ];
      }),
  );
}

/** The documents of `query` with one of these values in a field. */
async function having(
  query: Query,
  field: string,
  values: string[],
): Promise<QueryDocumentSnapshot[]> {
  const found: QueryDocumentSnapshot[] = [];
  for (const chunk of chunksOf(values, IN_LIMIT)) {
    found.push(...(await query.where(field, "in", chunk).get()).docs);
  }
  return found;
}

/** Why a company's seat stays where it is, or null where it goes to `to`. */
function refusal(
  { from }: Row,
  seats: QueryDocumentSnapshot[],
  to: Region | undefined,
  regions: ReadonlyMap<string, Region>,
): string | null {
  if (seats.length !== 1) {
    return seats.length === 0 ? "no seat" : "more than one seat";
  }
  if (!to) return "no region of that code";
  const source = String(seats[0]!.data().source);
  if (source === to.id) return "seated there already";
  if (isWider(to.teryt, regions.get(source)?.teryt ?? "")) {
    return "the list names only a wider region";
  }
  return from === undefined || from === source
    ? null
    : "seated elsewhere since the list was made";
}

type Step = {
  krs: string;
  page: string;
  name: string;
  seat: QueryDocumentSnapshot;
  to: string;
};
type Left = { name: string; why: string };

/** The seats to move, and why every other row's stays. */
async function planSeats(
  db: Firestore,
  rows: Row[],
  regions: ReadonlyMap<string, Region>,
): Promise<{ steps: Step[]; left: Left[] }> {
  const pages = new Map<string, QueryDocumentSnapshot>();
  const krss = rows.map(({ krs }) => krs);
  for (const doc of await having(db.collection("nodes"), "krsNumber", krss)) {
    const { krsNumber } = doc.data();
    // The first in use of a number's pages, as the ingest takes it.
    if (!isRetiredPage(doc.data()) && !pages.has(krsNumber)) {
      pages.set(krsNumber, doc);
    }
  }
  const seats = new Map<string, QueryDocumentSnapshot[]>();
  const stored = db.collection("edges").where("type", "==", "seat");
  const ids = [...pages.values()].map(({ id }) => id);
  for (const doc of await having(stored, "target", ids)) {
    const { target, deleted } = doc.data();
    // A seat somebody has already removed is not one this script has to move.
    if (deleted === true) continue;
    seats.set(target, [...(seats.get(target) ?? []), doc]);
  }

  const byTeryt = new Map([...regions.values()].map((r) => [r.teryt, r.id]));
  const steps: Step[] = [];
  const left: Left[] = [];
  for (const row of rows) {
    const { krs, teryt } = row;
    const page = pages.get(krs);
    if (!page) {
      left.push({ name: krs, why: "no page" });
      continue;
    }
    const name = String(page.data().name ?? krs);
    const own = seats.get(page.id) ?? [];
    const to = resolveRegionId(
      teryt,
      (id) => regions.has(id),
      (code) => byTeryt.get(code),
    );
    const why = refusal(row, own, regions.get(to ?? ""), regions);
    if (why) left.push({ name, why });
    else steps.push({ krs, page: page.id, name, seat: own[0]!, to: to! });
  }
  return { steps, left };
}

type Save = (receipt: CommitReceipt) => void;

/** Moves one seat, or says why not. Without `save` it only looks. */
async function moveSeat(
  db: Firestore,
  { page, name, seat, to }: Step,
  save?: Save,
): Promise<string | null> {
  const { source } = seat.data();
  const plan = seatPlan({ id: seat.id, source, target: page }, to);
  const moved =
    plan.action === "move" ? db.collection("edges").doc(plan.newId) : seat.ref;
  if (!sameStoredValue((await seat.ref.get()).data(), seat.data())) {
    return "written meanwhile";
  }
  if (moved.id !== seat.id && (await moved.get()).exists) {
    return `another relation has the id ${moved.id}`;
  }
  if (!save) return null;

  const { batch, commit } = recording(db);
  if (moved.id === seat.id) {
    batch.update(seat.ref, { source: to });
  } else {
    batch.set(moved, { ...seat.data(), source: to });
    batch.delete(seat.ref);
  }
  const revisions = db.collection("revisions").where("node_id", "==", seat.id);
  for (const { ref } of (await revisions.get()).docs) {
    batch.update(ref, { node_id: moved.id, "data.source": to });
  }
  await commit({ page, name }, save);
  return null;
}

/** Merges the page of a town or of the villages into their gmina's, or says why
 * not. Without `save` it only looks. */
async function foldHalf(
  db: Firestore,
  half: string,
  save?: Save,
): Promise<{ name: string; why: string | null }> {
  const whole = `${half.slice(0, -1)}3`;
  const nodes = db.collection("nodes");
  const [page, gmina] = await db.getAll(nodes.doc(half), nodes.doc(whole));
  const held = page!.data() ?? {};
  const name = String(held.name ?? half);
  if (held.merged_into === whole) return { name, why: "merged already" };
  const plan = await planNodeMerge(db, half, whole);
  const why =
    mergeRefusal(plan, page, gmina) ??
    ([held, gmina!.data()!].some(isRetiredPage) ? "taken down" : null);
  if (why) return { name, why };

  // The region above links to both, and the gmina's own link stays.
  const isAbove = ({ type, target }: Record<string, unknown>, id: string) =>
    type === "owns" && target === id;
  const stored = new Map(
    (await edgesTouching(db, half)).map((doc) => [doc.id, doc.data()]),
  );
  const above = (await edgesTouching(db, whole)).find(
    (doc) => isAbove(doc.data(), whole) && doc.data().deleted !== true,
  );
  for (const edge of plan.edges) {
    if (!above || !isAbove(stored.get(edge.edge_id)!, half)) continue;
    edge.disposition = "collapsed";
    edge.duplicate_of = above.id;
  }
  // What a region's page says is TERYT's, and the gmina has it.
  plan.carried = {};
  if (!save) return { name, why: null };

  const { batch, commit } = recording(db);
  const reason = `To część gminy, która ma swoją stronę: ${plan.survivor_name}.`;
  applyNodeMerge(db, batch, AUTHOR, plan, reason, stored);
  await commit({ page: half, name }, save);
  return { name, why: null };
}

function linkTo(page: string): string {
  const kind = page.startsWith("teryt") ? "region" : "instytucja";
  return `https://autopush.koryta.pl/${kind}/${page}`;
}

/** Moves the listed seats and folds the halves; without `save`, only says which
 * it would. Returns how many of each. */
async function settle(
  db: Firestore,
  text: string,
  skip: ReadonlySet<string>,
  save?: Save,
): Promise<{ seats: number; halves: number }> {
  const rows = parseRows(text).filter(({ krs }) => !skip.has(krs));
  const regions = await readRegions(db);
  const { steps, left } = await planSeats(db, rows, regions);
  const done = { seats: 0, halves: 0 };
  for (const step of steps) {
    const why = await moveSeat(db, step, save);
    const { krs, name, seat, to, page } = step;
    if (why) {
      left.push({ name, why });
      continue;
    }
    done.seats++;
    const nameOf = (id: string) => regions.get(id)?.name ?? id;
    const where = `${nameOf(seat.data().source)} -> ${nameOf(to)}`;
    console.log(`${krs}  ${name}: ${where}  ${linkTo(page)}`);
  }
  for (const half of parseHalves(text)) {
    const { name, why } = await foldHalf(db, half, save);
    if (why) {
      left.push({ name, why });
      continue;
    }
    done.halves++;
    console.log(`${name}: into its gmina  ${linkTo(half)}`);
  }

  if (skip.size > 0) console.log(`\nSkipped: ${[...skip].join(", ")}`);
  if (left.length > 0) console.log("\nLeft alone:");
  for (const reason of new Set(left.map(({ why }) => why))) {
    const names = left
      .filter(({ why }) => why === reason)
      .map(({ name }) => name);
    // Of a whole dump, thousands are where they should be.
    const which = names.length > 20 ? "" : `: ${names.join(", ")}`;
    console.log(`  ${names.length} ${reason}${which}`);
  }
  return done;
}

const receiptSchema = z.object({
  target: z.string(),
  at: z.string(),
  pages: z.array(commitSchema),
});

/** Puts back the commits of a receipt; without `commit`, only says which. One
 * goes back whole or not at all: the edge a move removed, put back beside the
 * one somebody has written to since, would be a second seat. */
async function putBack(
  db: Firestore,
  commits: readonly CommitReceipt[],
  commit: boolean,
): Promise<number> {
  let pages = 0;
  for (const receipt of commits) {
    const { page, name } = receipt;
    const { work, back, kept } = await undoing(db, receipt);
    for (const { path, why } of kept) {
      console.log(`${name}: left alone, ${path} ${why}  ${linkTo(page)}`);
    }
    if (back === 0 || kept.length > 0) continue;
    if (commit) await work.commit({ page, name }, () => {});
    pages++;
    console.log(`${name}  ${linkTo(page)}`);
  }
  return pages;
}

/** Saves a receipt beside the list at `path`, whole after every commit. */
function savingBeside(path: string, target: string): Save {
  const at = new Date().toISOString();
  const stamp = at.replace(/\D/g, "").slice(0, 14);
  const file = `${path.replace(/\.jsonl?$/, "")}-receipt-${stamp}.json`;
  const pages: CommitReceipt[] = [];
  return (receipt) => {
    if (pages.length === 0) console.log(`Receipt: ${file}\n`);
    pages.push(receipt);
    writeFileSync(`${file}.part`, JSON.stringify({ target, at, pages }));
    renameSync(`${file}.part`, file);
  };
}

export async function main(argv: string[]): Promise<void> {
  const { list, undo, skip, prod, commit } = parseArguments(argv);
  const text = readFileSync(list ?? undo!, "utf8");

  if (!prod) {
    process.env.FIRESTORE_EMULATOR_HOST ??= "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  // The shared server code logs every write, which would bury the report.
  console.info = () => {};
  const db = getFirestore(
    initializeApp({ projectId: "koryta-pl" }),
    "koryta-pl",
  );
  const target = prod ? "PRODUCTION" : "emulator";
  console.log(`${target}${commit ? "" : ", dry run"}\n`);

  let left: Record<string, number>;
  if (undo) {
    const receipt = receiptSchema.parse(JSON.parse(text));
    if (receipt.target !== target) {
      throw new UsageError(`That receipt is from ${receipt.target}`);
    }
    left = { pages: await putBack(db, receipt.pages, commit) };
    console.log(`\n${commit ? "Put back" : "Would put back"}: ${left.pages}.`);
  } else {
    const save = commit ? savingBeside(list!, target) : undefined;
    const done = await settle(db, text, skip, save);
    left = done;
    console.log(
      `\n${commit ? "Moved" : "Would move"}: ${done.seats} seats, ` +
        `and ${done.halves} halves of gminy merged.`,
    );
  }
  if (commit) {
    console.log("Readers may see the old pages for up to six hours.");
  } else {
    reportRemaining(left);
    console.log("\nDry run. Re-run with --commit to apply.");
  }
}

// Importable by the tests, which run it over a database in memory.
if (process.argv[1]?.endsWith("fix-stale-seats.ts")) {
  main(process.argv.slice(2))
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error instanceof UsageError ? error.message : error);
      process.exit(1);
    });
}
