import { readFileSync, renameSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import {
  FieldValue,
  getFirestore,
  type Firestore,
  type Timestamp,
} from "firebase-admin/firestore";
import { z } from "zod";
import type { Feedback } from "../../shared/model";
import { reportRemaining } from "../migrate/remaining";

/**
 * Closes the reports on /admin/opinie that a list somebody has read says are
 * answered: their status, and the note where the list has one. The page does
 * the same one at a time (/api/feedback/admin). Nobody is written to.
 *
 * A report closed already, or gone, is left alone and named. What was there is
 * saved beside the list before anything is written, and `--undo` puts it back,
 * but not on a report somebody has changed since. The list and the receipt say
 * who wrote what: they stay outside the repository.
 *
 * Usage, from frontend/:
 *   run() { npx tsx scripts/ops/close-reports.ts "$@"; }
 *   run --input <list>                     # dry run, emulator
 *   run --input <list> --prod              # dry run, PRODUCTION
 *   run --input <list> --prod --commit
 *   ... --drop 3,17                        # leave these numbers open
 *   run --undo <receipt> --prod --commit
 */

const CLOSED = ["resolved", "wont_fix"] as const;
const status = z.enum(["new", "in_progress", ...CLOSED]);

const rowSchema = z
  .object({
    n: z.number().int().positive(),
    id: z.string().min(1),
    status: z.enum(CLOSED),
    /** Goes over the note that is there, if any. */
    note: z.string().max(2000).optional(),
  })
  .strict();
const receiptSchema = z.object({
  target: z.string(),
  at: z.string(),
  reports: z.array(
    z.object({
      n: z.number(),
      id: z.string(),
      before: z.object({ status, note: z.string().optional() }),
      after: z.object({ status, note: z.string().optional() }),
    }),
  ),
});

export type Row = z.infer<typeof rowSchema>;
type Receipt = z.infer<typeof receiptSchema>;
type Said = Receipt["reports"][number]["before"];
type Stored = Pick<Feedback, "adminStatus" | "adminNote">;

const said = ({ adminStatus, adminNote }: Stored): Said => ({
  status: adminStatus,
  ...(adminNote === undefined ? {} : { note: adminNote }),
});
const same = (a: Said, b: Said) =>
  a.status === b.status && (a.note ?? "") === (b.note ?? "");

/** What a row does to the report as it is stored, or why it does nothing. */
export function planRow(
  row: Row,
  stored: Stored | undefined,
): { before: Said; after: Said } | { left: string } {
  if (!stored) return { left: "no such report" };
  const before = said(stored);
  if (CLOSED.some((closed) => closed === before.status)) {
    return { left: "closed already" };
  }
  const { status, note = before.note } = row;
  return { before, after: { status, ...(note ? { note } : {}) } };
}

/** The rows without the numbers struck out. A number that is on no row is a
 * slip, and stops the run, and so is a number or a report that is on two. */
export function without(rows: readonly Row[], drop: string): Row[] {
  for (const key of ["n", "id"] as const) {
    const twice = rows
      .map((row) => row[key])
      .filter((value, i, all) => all.indexOf(value) !== i);
    if (twice.length > 0) {
      throw new Error(`Twice on the list: ${twice.join(", ")}`);
    }
  }
  const struck = drop
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean)
    .map(Number);
  const unknown = struck.filter((n) => !rows.some((row) => row.n === n));
  if (unknown.length > 0) {
    throw new Error(`Not on the list: ${unknown.join(", ")}`);
  }
  return rows.filter(({ n }) => !struck.includes(n));
}

async function read(db: Firestore, id: string) {
  const doc = await db.collection("feedback").doc(id).get();
  return { ref: doc.ref, stored: doc.data() as Stored | undefined, doc };
}

/** Only on the report as it was read: one changed in between is refused by the
 * database, and stops the run. */
async function write(
  { ref, doc }: Awaited<ReturnType<typeof read>>,
  { status, note }: Said,
): Promise<void> {
  await ref.update(
    { adminStatus: status, adminNote: note ?? FieldValue.delete() },
    { lastUpdateTime: doc.updateTime as Timestamp },
  );
}

async function close(
  db: Firestore,
  rows: readonly Row[],
  save: ((receipt: Receipt["reports"]) => void) | undefined,
): Promise<number> {
  const done: Receipt["reports"] = [];
  let closed = 0;
  for (const row of rows) {
    const report = await read(db, row.id);
    const plan = planRow(row, report.stored);
    if ("left" in plan) {
      console.log(`${row.n}. ${row.id}: ${plan.left}`);
      continue;
    }
    const over =
      plan.before.note && row.note ? `, over „${plan.before.note}”` : "";
    console.log(`${row.n}. ${row.id}: ${row.status}${over}`);
    closed++;
    if (!save) continue;
    done.push({ n: row.n, id: row.id, ...plan });
    save(done);
    await write(report, plan.after);
  }
  return closed;
}

async function undo(
  db: Firestore,
  { reports }: Receipt,
  commit: boolean,
): Promise<number> {
  let back = 0;
  for (const { n, id, before, after } of reports.toReversed()) {
    const report = await read(db, id);
    if (!report.stored || !same(said(report.stored), after)) {
      console.log(`${n}. ${id}: says something else now, left alone`);
      continue;
    }
    back++;
    if (commit) await write(report, before);
  }
  return back;
}

async function main() {
  const { values } = parseArgs({
    options: {
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
      input: { type: "string" },
      drop: { type: "string", default: "" },
      undo: { type: "string" },
    },
  });
  const { prod, commit, input, drop } = values;
  // Set to nothing it is no emulator: that run would reach production.
  if (!prod) process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
  const target = prod ? "PRODUCTION" : "emulator";
  const db = getFirestore(
    initializeApp({ projectId: "koryta-pl" }),
    "koryta-pl",
  );
  console.log(`${target}, ${commit ? "writing" : "dry run"}`);
  if (values.undo) {
    const receipt = receiptSchema.parse(
      JSON.parse(readFileSync(values.undo, "utf8")),
    );
    if (receipt.target !== target) {
      throw new Error(`That receipt is from ${receipt.target}`);
    }
    const back = await undo(db, receipt, commit);
    console.log(`\n${commit ? "Opened" : "Would open"} again: ${back}`);
    return;
  }
  if (!input) throw new Error("Say which list: --input <file>");
  const rows = without(
    z.array(rowSchema).parse(JSON.parse(readFileSync(input, "utf8"))),
    drop,
  );
  const at = new Date().toISOString();
  const file = `${input.replace(/\.json$/, "")}-receipt-${at.replace(/\D/g, "").slice(0, 14)}.json`;
  const save = (reports: Receipt["reports"]) => {
    writeFileSync(`${file}.part`, JSON.stringify({ target, at, reports }));
    renameSync(`${file}.part`, file);
  };
  const closed = await close(db, rows, commit ? save : undefined);
  console.log(`\n${commit ? "Closed" : "Would close"}: ${closed}`);
  if (!commit) reportRemaining({ reports: closed });
  else if (closed > 0) console.log(`Receipt: ${file}`);
}

// Importable by the tests, which check the planning without Firestore.
if (process.argv[1]?.endsWith("close-reports.ts")) {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      console.error(error);
      process.exit(1);
    });
}
