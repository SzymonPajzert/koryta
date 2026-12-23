import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DocumentData, Firestore } from "firebase-admin/firestore";
import { Timestamp } from "@google-cloud/firestore";
import {
  retire,
  revived,
  undo,
  type Work,
} from "../../scripts/migrate/retire-links-and-comments";

// What `firebase-admin/firestore` re-exports, from its source: under the Nuxt
// test environment firebase-admin's lazy exports read as undefined.
vi.mock("firebase-admin/firestore", () =>
  vi.importActual("@google-cloud/firestore"),
);

const FILE = "https://bip.strzelin.pl/rada/kowalska.pdf";
const LISTING = "https://bip.strzelin.pl/oswiadczenia";
const day = (n: number) => `2026-11-${n}T10:00:00.000Z`;
const stamp = (n: number) => Timestamp.fromDate(new Date(day(n)));

let documents: Map<string, DocumentData>;

type Ref = { path: string };
const snapshot = (ref: Ref) => ({ ref, data: () => documents.get(ref.path) });

/** What the script asks of Firestore, over `documents`. */
const db = {
  collection: (name: string) => name,
  doc: (path: string) => ({ path }),
  runTransaction: (
    run: (tx: unknown) => Promise<unknown>,
    options?: { readOnly: true },
  ) => {
    const write =
      <Rest extends unknown[]>(change: (ref: Ref, ...rest: Rest) => void) =>
      (ref: Ref, ...rest: Rest) => {
        if (options?.readOnly) throw new Error(`read only: ${ref.path}`);
        change(ref, ...rest);
      };
    return run({
      get: async (name: string) => ({
        docs: [...documents.keys()]
          .filter((path) => path.startsWith(`${name}/`))
          .map((path) => snapshot({ path })),
      }),
      getAll: async (...refs: Ref[]) => refs.map(snapshot),
      set: write((ref, data: DocumentData) => documents.set(ref.path, data)),
      delete: write((ref) => documents.delete(ref.path)),
    });
  },
} as unknown as Firestore;

const link = (personId: string, uid: string, url: string, n: number) => ({
  personId,
  uid,
  url,
  host: "bip.strzelin.pl",
  day: day(n).slice(0, 10),
  status: "new",
  createdAt: stamp(n),
});
const entry = (url: string, n: number) => ({
  kind: "source",
  url,
  note: "Oświadczenie majątkowe",
  declarationGivenAt: day(n),
});
const written = { kind: "missing", note: "Brakuje kadencji 2010-2014" };
const oldNote = {
  nodeId: "kowalska",
  userUid: "writer",
  createdAt: stamp(11),
  updatedAt: stamp(12),
};

/** A page with two links of one reader and one of another, who has a note
 * there already, and two comments. */
beforeEach(() => {
  documents = new Map<string, DocumentData>([
    ["declarationLinks/later", link("kowalska", "reader", LISTING, 21)],
    ["declarationLinks/first", link("kowalska", "reader", FILE, 20)],
    ["declarationLinks/other", link("kowalska", "writer", FILE, 22)],
    ["notes/kowalska_writer", { ...oldNote, sources: [written] }],
    [
      "comments/on-a-page",
      { content: "Test", nodeId: "n", createdAt: day(20) },
    ],
    ["comments/on-none", { content: "?", nodeId: null, createdAt: day(19) }],
  ]);
});

/** Runs it, and hands back the receipt as `--undo` reads it. */
async function commit(): Promise<Work> {
  let receipt = "";
  await retire(db, (work) => {
    receipt = JSON.stringify(work);
  });
  return JSON.parse(receipt, revived) as Work;
}

describe("retire-links-and-comments", () => {
  it("moves each link into its reader's note on the page, and deletes the comments", async () => {
    await commit();

    expect(Object.fromEntries(documents)).toEqual({
      "notes/kowalska_reader": {
        nodeId: "kowalska",
        userUid: "reader",
        createdAt: stamp(20),
        updatedAt: stamp(21),
        sources: [entry(FILE, 20), entry(LISTING, 21)],
      },
      "notes/kowalska_writer": {
        ...oldNote,
        sources: [written, entry(FILE, 22)],
      },
    });
    // A second run finds nothing.
    expect(await retire(db)).toEqual({ notes: [], links: [], comments: [] });
  });

  it("only reads on a dry run, and says all it would do", async () => {
    const { notes, links, comments } = await retire(db);
    expect([notes.length, links.length, comments.length]).toEqual([2, 3, 2]);
    expect(documents.size).toBe(6);
  });

  it("is put back whole from its receipt, times included", async () => {
    const before = Object.fromEntries(documents);
    const receipt = await commit();

    expect(await undo(db, receipt, false)).toEqual({ restored: 7, left: [] });
    expect(documents.size).toBe(2);
    await undo(db, receipt, true);
    expect(Object.fromEntries(documents)).toEqual(before);
  });

  it("leaves a note its reader has changed since", async () => {
    const receipt = await commit();
    const changed = { ...oldNote, sources: [] };
    documents.set("notes/kowalska_writer", changed);

    const { left } = await undo(db, receipt, true);
    expect(left).toEqual(["notes/kowalska_writer"]);
    expect(documents.get("notes/kowalska_writer")).toEqual(changed);
    expect(documents.has("notes/kowalska_reader")).toBe(false);
    expect(documents.has("declarationLinks/other")).toBe(true);
  });
});
