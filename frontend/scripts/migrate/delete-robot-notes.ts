import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  Timestamp,
  type DocumentData,
  type Firestore,
} from "firebase-admin/firestore";
import { DECLARATION_ACTOR } from "../../shared/declarations";
import { reportRemaining } from "./remaining";

/**
 * Delete the notes the declarations' automation filed on people's pages.
 *
 * Until the decision on 2026-12-23 the site filed an entry on a page for each
 * BIP declaration that gave another birth date than the page's: 2,607 of them
 * in 1,084 notes on that day's export. The crop says the same
 * (`pageOutcomes`), and /admin/oswiadczenia lists those pages by it. In the
 * notes they were 2,607 of the 2,684 entries waiting on /admin, and made 984
 * drafts count as ones somebody had looked at. server/utils/declarationPublish.ts
 * files and reads none of them any more.
 *
 * WHAT GOES: an entry as the automation wrote it, and its document once
 * nothing else is on it. WHAT STAYS: an entry an admin has given a status or a
 * type, anything else somebody put in the same document, and every person's
 * own note, which is a document of its own.
 *
 * Run it once the release that files none is live on koryta.pl and on
 * autopush: the one before files an entry again where a comparison finds it
 * gone. `onNoteWritten` counts each page's notes again as they go.
 *
 * Every document it changes is saved first, whole, to the receipt, and
 * `--undo` puts back what is missing. The receipt names drafts' pages, so it
 * is kept outside the repository.
 *
 * Usage, from frontend/:
 *   npx tsx scripts/migrate/delete-robot-notes.ts                  # dry run, emulator
 *   npx tsx scripts/migrate/delete-robot-notes.ts --prod           # dry run, PRODUCTION
 *   npx tsx scripts/migrate/delete-robot-notes.ts --prod --commit  # apply, prints the receipt
 *   ... delete-robot-notes.ts --undo <receipt> --prod [--commit]   # put them back
 */

type Entry = Record<string, unknown>;

/** The fields the automation wrote on an entry, and how it began each. */
const FIELDS = ["kind", "url", "note", "declarationExtractId"];
const OPENING = "Automatyczne porównanie z oświadczeniem majątkowym:";

/** Whether an entry is as the automation wrote it: nobody has given it a
 * status or a type since. */
export function asFiled(entry: Entry): boolean {
  return (
    entry.kind === "change_request" &&
    typeof entry.declarationExtractId === "string" &&
    String(entry.note).startsWith(OPENING) &&
    Object.keys(entry).every((field) => FIELDS.includes(field))
  );
}

const entriesOf = (note: DocumentData | undefined): Entry[] =>
  Array.isArray(note?.sources) ? note.sources : [];

/** What goes from one of the automation's notes, and what stays on it. */
export function planNote(note: DocumentData): {
  goes: Entry[];
  stays: Entry[];
} {
  const entries = entriesOf(note);
  return {
    goes: entries.filter(asFiled),
    stays: entries.filter((entry) => !asFiled(entry)),
  };
}

/** A document the run changed, as it was, and the entries it took off. */
export type ReceiptNote = { id: string; was: DocumentData; goes: Entry[] };

type Receipt = {
  target: "PRODUCTION" | "emulator";
  at: string;
  notes: ReceiptNote[];
};

/** The note with what the run took off it: whole where it is gone, or null
 * where nothing is missing. */
export function putBack(
  now: DocumentData | undefined,
  { was, goes }: ReceiptNote,
): DocumentData | null {
  if (!now) return was;
  const here = new Set(
    entriesOf(now).map((entry) => entry.declarationExtractId),
  );
  const missing = goes.filter((entry) => !here.has(entry.declarationExtractId));
  return missing.length > 0
    ? { ...now, sources: [...entriesOf(now), ...missing] }
    : null;
}

/** A stored value as the receipt keeps it, and back: JSON has no timestamps. */
export function encode(value: unknown): unknown {
  if (value instanceof Timestamp) {
    return { timestamp: [value.seconds, value.nanoseconds] };
  }
  if (Array.isArray(value)) return value.map(encode);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, each]) => [key, encode(each)]),
    );
  }
  return value;
}

export function decode(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(decode);
  if (!value || typeof value !== "object") return value;
  const { timestamp, ...others } = value as Record<string, unknown>;
  if (Array.isArray(timestamp) && Object.keys(others).length === 0) {
    return new Timestamp(Number(timestamp[0]), Number(timestamp[1]));
  }
  return Object.fromEntries(
    Object.entries(value).map(([key, each]) => [key, decode(each)]),
  );
}

const BATCH = 400;

/** Commits the writes `BATCH` at a time. Each is conditional on the document
 * being as it was read, so an entry an admin answers meanwhile is not lost:
 * that batch fails whole, and a second run does what is left. */
async function commitAll<T>(
  db: Firestore,
  items: readonly T[],
  write: (batch: FirebaseFirestore.WriteBatch, item: T) => void,
): Promise<void> {
  for (let i = 0; i < items.length; i += BATCH) {
    const batch = db.batch();
    for (const item of items.slice(i, i + BATCH)) write(batch, item);
    await batch.commit();
  }
}

async function remove(
  db: Firestore,
  target: Receipt["target"],
  commit: boolean,
): Promise<void> {
  const stored = await db
    .collection("notes")
    .where("userUid", "==", DECLARATION_ACTOR)
    .get();
  const plans = stored.docs.map((doc) => ({ doc, ...planNote(doc.data()) }));
  const whole = plans.filter(({ stays }) => stays.length === 0);
  const partly = plans.filter(
    ({ goes, stays }) => goes.length > 0 && stays.length > 0,
  );
  const entries = [...whole, ...partly].reduce(
    (sum, { goes }) => sum + goes.length,
    0,
  );
  console.info(
    `${stored.size} notes of ${DECLARATION_ACTOR}: ${entries} entries to ` +
      `delete, ${whole.length} notes with them, ${partly.length} notes kept ` +
      "with what is left",
  );
  for (const { doc, stays } of plans) {
    if (stays.length === 0) continue;
    console.info(`  stays on ${doc.id}: ${JSON.stringify(stays)}`);
  }

  if (!commit) {
    reportRemaining({ notes: whole.length + partly.length, entries });
    console.info("\nDry run. Re-run with --commit to apply.");
    return;
  }
  if (whole.length + partly.length === 0) return;

  const at = new Date().toISOString();
  const receipt: Receipt = {
    target,
    at,
    notes: [...whole, ...partly].map(({ doc, goes }) => ({
      id: doc.id,
      was: encode(doc.data()) as DocumentData,
      goes,
    })),
  };
  const path = join(
    homedir(),
    ".cache/koryta/robot-notes",
    `${target}-${at.replaceAll(":", "")}.json`,
  );
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(receipt), { flag: "wx" });
  console.info(`Receipt: ${path}`);

  await commitAll(db, [...whole, ...partly], (batch, { doc, stays }) => {
    const unchanged = { lastUpdateTime: doc.updateTime };
    if (stays.length === 0) batch.delete(doc.ref, unchanged);
    else batch.update(doc.ref, { sources: stays }, unchanged);
  });
  console.info(
    `Deleted ${entries} entries, ${whole.length} notes with them. ` +
      "Re-run the dry run: it must report 0.",
  );
}

async function undo(
  db: Firestore,
  target: Receipt["target"],
  commit: boolean,
  file: string,
): Promise<void> {
  const receipt = JSON.parse(readFileSync(file, "utf8")) as Receipt;
  if (receipt.target !== target) {
    throw new Error(`That receipt is from ${receipt.target}, not ${target}`);
  }
  const refs = receipt.notes.map(({ id }) => db.collection("notes").doc(id));
  const now = refs.length > 0 ? await db.getAll(...refs) : [];
  const missing = receipt.notes.flatMap((note, i) => {
    const doc = now[i]!;
    const data = putBack(doc.data(), {
      ...note,
      was: decode(note.was) as DocumentData,
    });
    return data ? [{ doc, data }] : [];
  });
  console.info(
    `${receipt.notes.length} notes on the receipt of ${receipt.at}, ` +
      `${missing.length} to put back`,
  );
  if (!commit) {
    reportRemaining({ notes: missing.length });
    console.info("\nDry run. Re-run with --commit to apply.");
    return;
  }
  await commitAll(db, missing, (batch, { doc, data }) => {
    if (doc.exists) {
      batch.update(
        doc.ref,
        { sources: data.sources },
        { lastUpdateTime: doc.updateTime },
      );
    } else {
      batch.create(doc.ref, data);
    }
  });
  console.info(`Put back ${missing.length} notes.`);
}

async function main() {
  const { values } = parseArgs({
    options: {
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
      undo: { type: "string" },
    },
  });
  if (!values.prod) {
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  const app = initializeApp({ projectId: "koryta-pl" });
  const db = getFirestore(app, "koryta-pl");
  const target = values.prod ? "PRODUCTION" : "emulator";
  console.info(`${target}, ${values.commit ? "writing" : "dry run"}`);
  if (values.undo) await undo(db, target, values.commit, values.undo);
  else await remove(db, target, values.commit);
}

// Importable by the tests, which check the planning without Firestore.
if (process.argv[1]?.endsWith("delete-robot-notes.ts")) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
