import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { initializeApp } from "firebase-admin/app";
import {
  getFirestore,
  Timestamp,
  type DocumentData,
  type Firestore,
  type QuerySnapshot,
} from "firebase-admin/firestore";
import { warsawDate } from "../../shared/dates";
import { withDeclarationLink } from "../../shared/declarations";
import type { NoteSource } from "../../shared/model";
import { reportRemaining } from "./remaining";

/**
 * Empty the two collections the site no longer reads (decision on 2026-12-23).
 *
 * `declarationLinks` held the links to a declaration readers gave on a draft's
 * page. The field writes the reader's own note there now
 * (`withDeclarationLink`), so each stored link goes into the note its reader
 * has on that page, or into a new one, dated when they gave it. The note is
 * theirs like any other: signed in readers can tell whose it is.
 *
 * `comments` held „Dyskusja”, which has left the pages. The run prints every
 * comment, for the owner to read before they go; none becomes a note.
 *
 * Run it once koryta.pl has the release without the two: until then the page
 * there still stores a link the old way.
 *
 * All of it is one transaction. What it deletes, and each note before and
 * after, is saved first, outside the repository. `--undo` puts that back, but
 * for a note that says something else by then. `onNoteWritten` counts the
 * notes on each page.
 *
 * Usage, from frontend/:
 *   npx tsx scripts/migrate/retire-links-and-comments.ts          # dry run, emulator
 *   ... retire-links-and-comments.ts --commit                     # apply, emulator
 *   ... retire-links-and-comments.ts --prod                       # dry run, PRODUCTION
 *   ... retire-links-and-comments.ts --prod --commit              # apply, PRODUCTION
 *   ... retire-links-and-comments.ts --prod --undo <receipt> [--commit]
 */

type Stored = { path: string; data: DocumentData };

/** A note as it was, null where there was none, and as the run leaves it. */
type NoteChange = {
  path: string;
  before: DocumentData | null;
  after: DocumentData;
};

export type Work = {
  notes: NoteChange[];
  links: Stored[];
  comments: Stored[];
};

const notePathOf = ({ data }: Stored) => `notes/${data.personId}_${data.uid}`;

/** When a link, which has a `Timestamp`, or a comment, which has it as a
 * string, was written. */
const writtenAt = ({ createdAt }: DocumentData): Date =>
  createdAt instanceof Timestamp ? createdAt.toDate() : new Date(createdAt);

/** A collection, the oldest first. */
const stored = (snapshot: QuerySnapshot): Stored[] =>
  snapshot.docs
    .map((doc) => ({ path: doc.ref.path, data: doc.data() }))
    .sort((a, b) => +writtenAt(a.data) - +writtenAt(b.data));

/** The notes the links go into, given those that are stored. One that is there
 * already keeps the day its author last saved it. */
function planNotes(
  links: readonly Stored[],
  notes: ReadonlyMap<string, DocumentData | undefined>,
): NoteChange[] {
  const byNote = new Map<string, DocumentData[]>();
  for (const link of links) {
    const path = notePathOf(link);
    byNote.set(path, [...(byNote.get(path) ?? []), link.data]);
  }
  return [...byNote].map(([path, given]) => {
    const before = notes.get(path) ?? null;
    const [first] = given;
    const start = before ?? {
      nodeId: first!.personId,
      userUid: first!.uid,
      createdAt: first!.createdAt,
      updatedAt: given.at(-1)!.createdAt,
    };
    const sources = given.reduce<NoteSource[]>(
      (entries, link) =>
        withDeclarationLink(entries, link.url, writtenAt(link).toISOString()),
      start.sources ?? [],
    );
    return { path, before, after: { ...start, sources } };
  });
}

/** What there is to do, done once `save` has it. Without one, a dry run. */
export async function retire(
  db: Firestore,
  save?: (work: Work) => void,
): Promise<Work> {
  return db.runTransaction(
    async (tx) => {
      const links = stored(await tx.get(db.collection("declarationLinks")));
      const comments = stored(await tx.get(db.collection("comments")));
      const paths = [...new Set(links.map(notePathOf))];
      const there =
        paths.length > 0
          ? await tx.getAll(...paths.map((path) => db.doc(path)))
          : [];
      const notes = planNotes(
        links,
        new Map(there.map((note) => [note.ref.path, note.data()])),
      );
      const work = { notes, links, comments };
      if (save) {
        save(work);
        for (const { path, after } of notes) tx.set(db.doc(path), after);
        for (const { path } of [...links, ...comments]) tx.delete(db.doc(path));
      }
      return work;
    },
    save ? undefined : { readOnly: true },
  );
}

/** Puts a run back, and says which documents it left, as they are not what the
 * run made them any more. */
export async function undo(
  db: Firestore,
  { notes, links, comments }: Work,
  commit: boolean,
): Promise<{ restored: number; left: string[] }> {
  const changes = [
    ...notes,
    ...[...links, ...comments].map(({ path, data }) => ({
      path,
      before: data,
      after: undefined,
    })),
  ];
  return db.runTransaction(
    async (tx) => {
      const now = await tx.getAll(...changes.map(({ path }) => db.doc(path)));
      const left: string[] = [];
      changes.forEach(({ path, before, after }, i) => {
        const doc = now[i]!;
        if (!isDeepStrictEqual(doc.data(), after)) left.push(path);
        else if (!commit) return;
        else if (before) tx.set(doc.ref, before);
        else tx.delete(doc.ref);
      });
      return { restored: changes.length - left.length, left };
    },
    commit ? undefined : { readOnly: true },
  );
}

/** A receipt's `Timestamp`s, which JSON keeps as their two numbers. */
export function revived(_key: string, value: unknown): unknown {
  const { _seconds: s, _nanoseconds: ns } = (value ?? {}) as Partial<
    Record<string, unknown>
  >;
  return typeof s === "number" && typeof ns === "number"
    ? new Timestamp(s, ns)
    : value;
}

/** How a page is named in the report, with what an owner should know of it. */
async function pageNames(
  db: Firestore,
  ids: readonly string[],
): Promise<(id: string) => string> {
  const unique = [...new Set(ids)];
  const pages = new Map<string, DocumentData | undefined>();
  if (unique.length > 0) {
    for (const doc of await db.getAll(
      ...unique.map((id) => db.doc(`nodes/${id}`)),
    )) {
      pages.set(doc.id, doc.data());
    }
  }
  return (id) => {
    const page = pages.get(id);
    if (!page) return `${id}, no page`;
    const state =
      page.deleted || page.merged_into
        ? "removed"
        : page.published
          ? "public"
          : "draft";
    return `${page.name} (${id}, ${state})`;
  };
}

async function report(db: Firestore, { notes, links, comments }: Work) {
  const nameOf = await pageNames(
    db,
    [
      ...notes.map(({ after }) => after.nodeId),
      ...comments.map(({ data }) => data.nodeId),
    ].filter((id) => typeof id === "string"),
  );

  console.log(`\n${links.length} links, into ${notes.length} notes:`);
  for (const { path, before, after } of notes) {
    console.log(
      `  ${nameOf(after.nodeId)}, by ${after.userUid}: ` +
        (before
          ? `their note, of ${before.sources?.length ?? 0}`
          : "a new note"),
    );
    for (const link of links.filter((link) => notePathOf(link) === path)) {
      console.log(`    ${warsawDate(writtenAt(link.data))} ${link.data.url}`);
    }
  }

  console.log(`\n${comments.length} comments:`);
  for (const { data } of comments) {
    const page = data.nodeId
      ? nameOf(data.nodeId)
      : data.parentId
        ? `on no page, an answer to ${data.parentId}`
        : "on no page (/leads)";
    const day = warsawDate(writtenAt(data));
    console.log(`  ${day}, ${data.authorName || data.authorId}, ${page}:`);
    console.log(String(data.content).replace(/^/gm, "    "));
  }
}

async function main() {
  const { values } = parseArgs({
    options: {
      prod: { type: "boolean", default: false },
      commit: { type: "boolean", default: false },
      undo: { type: "string" },
    },
  });
  const { prod, commit } = values;
  if (!prod) {
    process.env.FIRESTORE_EMULATOR_HOST =
      process.env.FIRESTORE_EMULATOR_HOST ?? "127.0.0.1:8080";
    process.env.GCLOUD_PROJECT = "koryta-pl";
  }
  const db = getFirestore(
    initializeApp({ projectId: "koryta-pl" }),
    "koryta-pl",
  );
  const target = prod ? "PRODUCTION" : "emulator";
  console.log(`${target}, ${commit ? "writing" : "dry run"}`);

  if (values.undo) {
    const receipt = JSON.parse(readFileSync(values.undo, "utf8"), revived);
    if (receipt.target !== target) {
      throw new Error(`That receipt is of a run on ${receipt.target}`);
    }
    const { restored, left } = await undo(db, receipt, commit);
    console.log(
      `${commit ? "Put back" : "Would put back"} ${restored} documents.`,
    );
    for (const path of left) console.log(`  left, changed since: ${path}`);
    return;
  }

  const at = new Date().toISOString();
  const file = join(
    homedir(),
    ".cache/koryta/receipts",
    `retire-links-and-comments-${at.replace(/\D/g, "").slice(0, 14)}.json`,
  );
  const save = (work: Work) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify({ target, at, ...work }, null, 1));
  };
  const work = await retire(db, commit ? save : undefined);
  await report(db, work);
  if (commit) {
    console.log(`\nDone. Receipt, for --undo: ${file}`);
  } else {
    console.log();
    reportRemaining({
      links: work.links.length,
      comments: work.comments.length,
    });
  }
}

// Importable by the test, which runs it on a database of its own.
if (process.argv[1]?.endsWith("retire-links-and-comments.ts")) {
  main().catch((error) => {
    console.error(error);
    process.exit(1);
  });
}
