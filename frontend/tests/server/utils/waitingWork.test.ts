import { describe, it, expect, vi } from "vitest";
import { tallyWaiting } from "../../../server/utils/waitingWork";
import { TRUSTED_REVIEWERS } from "../../../shared/reviewers";

// Hoisted above the import: waitingWork.ts defines its memos at load.
vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (globalThis as any).defineCachedFunction = (fn: unknown) => fn;
});

describe("tallyWaiting", () => {
  it("puts the longest wait first and counts each pile", () => {
    const people = tallyWaiting(
      [
        { uid: "a", at: "2026-11-01T00:00:00.000Z" },
        { uid: "a", at: "2026-11-20T00:00:00.000Z" },
        { uid: "b", at: "2026-07-22T00:00:00.000Z" },
      ],
      [
        { uid: "b", at: "2026-12-01T00:00:00.000Z" },
        { uid: null, at: "2026-08-26T00:00:00.000Z" },
      ],
    );

    expect(
      people.map(({ uid, proposals, reports, since }) => [
        uid,
        proposals,
        reports,
        since,
      ]),
    ).toEqual([
      ["b", 1, 1, "2026-07-22T00:00:00.000Z"],
      [null, 0, 1, "2026-08-26T00:00:00.000Z"],
      ["a", 2, 0, "2026-11-01T00:00:00.000Z"],
    ]);
  });

  it("marks the trusted reviewer and nobody else", () => {
    const [trusted] = [...TRUSTED_REVIEWERS];
    const people = tallyWaiting(
      [],
      [
        { uid: trusted!, at: "2026-08-30T00:00:00.000Z" },
        { uid: "c", at: "2026-09-01T00:00:00.000Z" },
        { uid: null, at: "2026-09-02T00:00:00.000Z" },
      ],
    );

    expect(people.map((person) => person.trusted)).toEqual([
      true,
      false,
      false,
    ]);
  });

  it("puts a row with no date last, and more waiting first on a tie", () => {
    const people = tallyWaiting(
      [
        { uid: "undated", at: null },
        { uid: "one", at: "2026-10-01T00:00:00.000Z" },
        { uid: "two", at: "2026-10-01T00:00:00.000Z" },
        { uid: "two", at: "2026-10-02T00:00:00.000Z" },
      ],
      [],
    );

    expect(people.map((person) => person.uid)).toEqual([
      "two",
      "one",
      "undated",
    ]);
  });
});
