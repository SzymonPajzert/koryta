import { describe, it, expect } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import {
  carryLeftovers,
  joinedNote,
  type Leftovers,
} from "../../../server/utils/mergeLeftovers";
import type { Note } from "../../../shared/model";

const note = (fields: Partial<Note> = {}): Note => ({
  userUid: "ala",
  nodeId: "odeszla",
  createdAt: "2026-08-02T10:00:00.000Z",
  sources: [{ url: "https://a.pl/1", note: "Prezes od maja" }],
  ...fields,
});

describe("joinedNote", () => {
  it("moves a note whole where its author wrote nothing on the page that stays", () => {
    expect(joinedNote(note(), undefined, "zostaje")).toEqual(
      note({ nodeId: "zostaje" }),
    );
  });

  it("adds its entries after the author's own there, each once", () => {
    const there = note({
      nodeId: "zostaje",
      createdAt: "2026-09-01T10:00:00.000Z",
      updatedAt: "2026-09-03T10:00:00.000Z",
      sources: [
        { url: "https://b.pl/2", note: "Radny" },
        // The same entry, reviewed on this page.
        {
          url: "https://a.pl/1",
          note: "Prezes od maja",
          kind: "source",
          adminStatus: "resolved",
        },
      ],
    });
    const moved = note({
      sources: [
        { url: "https://a.pl/1", note: "Prezes od maja" },
        { note: "Zła data", kind: "change_request" },
      ],
    });
    expect(joinedNote(moved, there, "zostaje")).toEqual({
      ...there,
      createdAt: "2026-08-02T10:00:00.000Z",
      sources: [
        ...there.sources!,
        { note: "Zła data", kind: "change_request" },
      ],
    });
  });

  it("keeps the review and the article page of an entry on both pages, whichever has them", () => {
    const entry = { url: "https://a.pl/1", note: "Prezes od maja" };
    const moved = note({
      sources: [{ ...entry, adminStatus: "resolved", articleNodeId: "art" }],
    });
    const there = note({ sources: [{ ...entry, adminType: "context" }] });
    expect(joinedNote(moved, there, "zostaje").sources).toEqual([
      {
        ...entry,
        adminStatus: "resolved",
        articleNodeId: "art",
        adminType: "context",
      },
    ]);
  });

  it("keeps the date there when that is the older one, or the only one", () => {
    const there = note({ createdAt: "2026-07-01T10:00:00.000Z" });
    expect(joinedNote(note(), there, "zostaje").createdAt).toBe(
      "2026-07-01T10:00:00.000Z",
    );
    expect(
      joinedNote(note({ createdAt: undefined }), there, "zostaje").createdAt,
    ).toBe("2026-07-01T10:00:00.000Z");
  });
});

describe("carryLeftovers", () => {
  const carried = async (
    left: Leftovers,
    stored: Record<string, Note> = {},
  ) => {
    const db = {
      collection: (name: string) => ({
        doc: (id: string) => ({
          id,
          path: `${name}/${id}`,
          get: async () => ({ data: () => stored[`${name}/${id}`] }),
        }),
      }),
    } as unknown as Firestore;
    const commits: unknown[][][] = [];
    await carryLeftovers(db, left, { id: "zostaje", name: "Jan Nowy" }, () => {
      const writes: unknown[][] = [];
      const write =
        (kind: string) => (ref: { path: string }, data?: unknown) => {
          writes.push(
            data === undefined ? [kind, ref.path] : [kind, ref.path, data],
          );
        };
      return {
        batch: {
          set: write("set"),
          update: write("update"),
          delete: write("delete"),
        } as never,
        commit: async () => commits.push(writes),
      };
    });
    return commits;
  };

  it("moves the notes and the facts, under the name of the page that stays", async () => {
    const left = {
      notes: [{ id: "odeszla_ala", data: note() }],
      facts: [{ id: "fakt", data: { personNodeId: "odeszla" } }],
    };
    expect(await carried(left)).toEqual([
      [
        ["set", "notes/zostaje_ala", note({ nodeId: "zostaje" })],
        ["delete", "notes/odeszla_ala"],
        [
          "update",
          "extractions/fakt",
          { personNodeId: "zostaje", personNodeName: "Jan Nowy" },
        ],
      ],
    ]);
  });

  it("joins two notes of one author into one", async () => {
    const left = {
      notes: [
        { id: "stary-zapis", data: note({ sources: [{ note: "raz" }] }) },
        { id: "odeszla_ala", data: note({ sources: [{ note: "dwa" }] }) },
      ],
      facts: [],
    };
    const [writes] = await carried(left, {
      "notes/zostaje_ala": note({
        nodeId: "zostaje",
        sources: [{ note: "zero" }],
      }),
    });
    expect(writes!.filter(([kind]) => kind === "set").at(-1)![2]).toMatchObject(
      { sources: [{ note: "zero" }, { note: "raz" }, { note: "dwa" }] },
    );
  });

  it("does not delete a note that stands at the id it moves to", async () => {
    const left = { notes: [{ id: "zostaje_ala", data: note() }], facts: [] };
    expect(await carried(left, { "notes/zostaje_ala": note() })).toEqual([
      [["set", "notes/zostaje_ala", note({ nodeId: "zostaje" })]],
    ]);
  });

  it("splits what one commit cannot take, and commits nothing for nothing", async () => {
    const facts = Array.from({ length: 450 }, (_, i) => ({
      id: `f${i}`,
      data: { personNodeId: "odeszla" },
    }));
    const commits = await carried({ notes: [], facts });
    expect(commits.map((writes) => writes.length)).toEqual([200, 200, 50]);
    expect(await carried({ notes: [], facts: [] })).toEqual([]);
  });
});
