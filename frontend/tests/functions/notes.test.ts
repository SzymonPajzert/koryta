import { describe, it, expect, vi, beforeEach } from "vitest";
import { onNoteWritten } from "../../functions/src/notes";

vi.mock("firebase-functions/v2/firestore", () => ({
  // The handler itself, so a test can hand it an event.
  onDocumentWritten: (_options: unknown, handler: unknown) => handler,
}));
vi.mock("firebase-functions/logger", () => ({
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
}));
vi.mock("firebase-admin/app", () => ({
  getApps: () => [{}],
  initializeApp: vi.fn(),
}));

type Note = { nodeId: string; userUid: string };

/** The notes left once the write the trigger runs after is in. */
let notes: Note[];
const update = vi.fn();

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({
    collection: (name: string) =>
      name === "notes"
        ? {
            where: (field: "nodeId", _op: string, value: string) => ({
              get: async () => ({
                docs: notes
                  .filter((note) => note[field] === value)
                  .map((note) => ({ get: (key: keyof Note) => note[key] })),
              }),
            }),
          }
        : {
            doc: (id: string) => ({
              update: (data: unknown) => update(id, data),
            }),
          },
  }),
}));

/** The trigger after a note on the page is written, or deleted. */
const written = (before: Note | null, after: Note | null) => {
  const snapshot = (data: Note | null) => ({
    exists: data !== null,
    data: () => data,
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return (onNoteWritten as any)({
    data: { before: snapshot(before), after: snapshot(after) },
    params: { noteId: "n1" },
  });
};

describe("onNoteWritten", () => {
  const robots = { nodeId: "p1", userUid: "pipeline-declarations" };
  const reader = { nodeId: "p1", userUid: "reader" };

  beforeEach(() => vi.clearAllMocks());

  it("counts the notes people left on the page, not a robot's", async () => {
    notes = [robots, reader, { nodeId: "p2", userUid: "reader" }];

    await written(null, reader);

    expect(update).toHaveBeenCalledWith("p1", { "stats.notesCount": 1 });
  });

  it("puts the count right when a note is deleted", async () => {
    notes = [];

    await written(robots, null);

    expect(update).toHaveBeenCalledWith("p1", { "stats.notesCount": 0 });
  });
});
