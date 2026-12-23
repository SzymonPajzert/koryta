import { describe, it, expect, vi } from "vitest";
// The class `firebase-admin/firestore` re-exports, from its source: under the
// Nuxt test environment firebase-admin's lazy exports read as undefined.
import { Timestamp } from "@google-cloud/firestore";
import {
  decode,
  encode,
  planNote,
  putBack,
} from "../../scripts/migrate/delete-robot-notes";

vi.mock("firebase-admin/firestore", () =>
  vi.importActual("@google-cloud/firestore"),
);

/** An entry as the declarations' automation filed it. */
const filed = (crop: string, more: Record<string, unknown> = {}) => ({
  kind: "change_request",
  url: `https://bip.example.pl/${crop}.pdf`,
  note:
    "Automatyczne porównanie z oświadczeniem majątkowym: data urodzenia " +
    "odczytana z oświadczenia (Strzelin) nie zgadza się z datą zapisaną na tej stronie.",
  declarationExtractId: crop,
  ...more,
});

const note = (...sources: unknown[]) => ({
  userUid: "pipeline-declarations",
  nodeId: "kowalska",
  createdAt: new Timestamp(1_761_739_200, 123_000_000),
  sources,
});

describe("planNote", () => {
  it("takes every entry the automation filed, with or without a link", () => {
    const { url: _url, ...unlinked } = filed("b");

    expect(planNote(note(filed("a"), unlinked))).toEqual({
      goes: [filed("a"), unlinked],
      stays: [],
    });
  });

  it.each([
    ["resolved", filed("a", { adminStatus: "resolved" })],
    ["flagged by an admin", filed("a", { adminStatus: "unresolved" })],
    ["given a type", filed("a", { adminType: "Dane osobowe" })],
    ["handed back to the table", filed("a", { adminTypeDeferred: true })],
    ["written by a person", { kind: "change_request", note: "Zła data" }],
    ["a source somebody added", { url: "https://example.pl", note: "" }],
    ["reworded", filed("a", { note: "To inna osoba." })],
  ])("keeps an entry that is %s", (_what, kept) => {
    expect(planNote(note(filed("b"), kept, filed("c")))).toEqual({
      goes: [filed("b"), filed("c")],
      stays: [kept],
    });
  });

  it("leaves nothing of a note without entries", () => {
    expect(planNote(note()).stays).toEqual([]);
    expect(planNote({ userUid: "pipeline-declarations" })).toEqual({
      goes: [],
      stays: [],
    });
  });
});

describe("putBack", () => {
  const answered = filed("a", { adminStatus: "resolved" });
  const was = note(answered, filed("b"), filed("c"));
  const receipt = { id: "x", was, goes: [filed("b"), filed("c")] };

  it("restores a deleted note whole", () => {
    expect(putBack(undefined, receipt)).toBe(was);
  });

  it("adds the entries taken off a note that stayed, beside what is on it now", () => {
    const now = note(answered, { note: "Dopisane potem" });

    expect(putBack(now, receipt)).toEqual({
      ...now,
      sources: [answered, { note: "Dopisane potem" }, filed("b"), filed("c")],
    });
  });

  it("does nothing where they are back, or never went", () => {
    expect(putBack(was, receipt)).toBeNull();
    expect(putBack(putBack(undefined, receipt)!, receipt)).toBeNull();
  });
});

describe("the receipt", () => {
  it("keeps a note exactly, its timestamps too", () => {
    const stored = note(filed("a"), { note: "x", nested: [{ y: null }] });

    const read = decode(JSON.parse(JSON.stringify(encode(stored))));

    expect(read).toEqual(stored);
    expect((read as typeof stored).createdAt).toBeInstanceOf(Timestamp);
  });
});
