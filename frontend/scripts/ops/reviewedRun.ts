import { readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { initializeApp } from "firebase-admin/app";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import type { z } from "zod";
import { peopleImportRunning } from "../../server/utils/jobs";
import type { AuditEntry } from "../../shared/audit";
import { isAutomatedUid } from "../../shared/stats";

/**
 * What the scripts share that carry out a list somebody has read, row by row:
 * publish-people.ts and publish-runs.ts here, and
 * scripts/migrate/remove-namesake-jobs.ts.
 */

/** A command line, a list or a receipt this cannot act on. */
export class UsageError extends Error {}

/** The hours, Warsaw time, the night's import may be writing people in. */
const NIGHT = { from: "01:45", to: "06:45" };

/** Why nothing may be written now, or null. The people import files what it
 * teaches a page it read as a draft for review, so one put up meanwhile would
 * show it unreviewed. */
export async function whyNotNow(now = new Date()): Promise<string | null> {
  const clock = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Warsaw",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(now);
  if (clock >= NIGHT.from && clock < NIGHT.to) {
    return `it is ${clock} in Warsaw, and the night may write people until ${NIGHT.to}`;
  }
  return (await peopleImportRunning(now)) ? "a people import is running" : null;
}

/** The list or the receipt a run is about: one of the two, kept out of the
 * repository. */
export function openFile({ input, undo }: { input?: string; undo?: string }): {
  path: string;
  text: string;
} {
  const file = input ?? undo;
  if (!file || (input && undo)) {
    throw new UsageError("Name --input <list> or --undo <receipt>");
  }
  const path = resolve(file);
  if (path.startsWith(resolve(import.meta.dirname, "../../..") + sep)) {
    throw new UsageError("Keep the list out of the repository, it is public");
  }
  return { path, text: readFileSync(path, "utf8") };
}

export function parseAs<T>(schema: z.ZodType<T>, text: string): T {
  const { data, error } = schema.safeParse(JSON.parse(text));
  if (!error) return data;
  const { path, message } = error.issues[0]!;
  throw new UsageError(`${path.join(".")}: ${message}`);
}

/** The first `limit` rows, or all of them where it is not named. */
export function firstOf<T>(rows: readonly T[], limit?: string): T[] {
  const most = limit === undefined ? rows.length : Number(limit);
  if (limit !== undefined && (!Number.isInteger(most) || most < 1)) {
    throw new UsageError("--limit takes a number of rows");
  }
  return rows.slice(0, most);
}

/** The database a run is about, once nothing keeps it from being written. */
export async function connect({
  prod,
  commit,
}: {
  prod: boolean;
  commit: boolean;
}): Promise<{ db: Firestore; target: string }> {
  if (!prod) {
    // Set to nothing it is no emulator: that run would reach production.
    process.env.FIRESTORE_EMULATOR_HOST ||= "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  // What the shared server code logs of each write would bury the report.
  console.info = () => {};
  const app = initializeApp({ projectId: "koryta-pl" });
  const target = prod ? "PRODUCTION" : "emulator";
  const later = await whyNotNow();
  if (commit && later) throw new UsageError(`Not now: ${later}`);
  console.log(`${target}${commit ? "" : ", dry run"}`);
  if (later) console.log(`--commit would refuse now: ${later}`);
  return { db: getFirestore(app, "koryta-pl"), target };
}

/** Runs a script to its exit code: 2 for a command it cannot act on. */
export function runScript(main: () => Promise<void>): void {
  main()
    .then(() => process.exit(0))
    .catch((error) => {
      const usage =
        error instanceof UsageError ||
        error instanceof SyntaxError ||
        String(error?.code).startsWith("ERR_PARSE_ARGS");
      console.error(usage ? error.message : error);
      process.exit(usage ? 2 : 1);
    });
}

/** The last word of the audit log on who may see each of these pages or
 * relations, by its id. */
export async function lastWords(
  db: Firestore,
  ids: readonly string[],
): Promise<Map<string, AuditEntry>> {
  const last = new Map<string, AuditEntry>();
  for (let i = 0; i < ids.length; i += 30) {
    const rows = await db
      .collection("audit")
      .where("target_id", "in", ids.slice(i, i + 30))
      .get();
    for (const row of rows.docs.map((doc) => doc.data() as AuditEntry)) {
      if (row.action !== "publish" && row.action !== "unpublish") continue;
      const before = last.get(row.target_id);
      if (!before || before.at <= row.at) last.set(row.target_id, row);
    }
  }
  return last;
}

/** Whether the last word on who may see a page or a relation is a person's,
 * and this one. */
export function saidByPerson(
  last: AuditEntry | undefined,
  action: "publish" | "unpublish",
): boolean {
  return last?.action === action && !isAutomatedUid(last.user);
}

export function partyNames(parties: readonly string[]): string {
  return parties.join(", ") || "none";
}

export function linkTo(page: string): string {
  return `https://autopush.koryta.pl/osoba/${page}`;
}
