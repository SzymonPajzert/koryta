import { describe, it, expect, vi, beforeEach } from "vitest";
import { ref, type Ref } from "vue";
import { useNotes } from "../../app/composables/notes";
import type { NoteSource } from "../../shared/model";

/** The query `useNotes` hands to vuefire, as the reader would have it run, and
 * the note a transaction reads and what it leaves. */
const { subscribed, stored } = vi.hoisted(() => ({
  subscribed: { query: undefined as unknown },
  stored: {
    note: undefined as Record<string, unknown> | undefined,
    writes: [] as unknown[][],
  },
}));
const user: Ref<{ uid: string } | null> = ref(null);

vi.mock("vuefire", () => ({
  useFirebaseApp: () => ({}),
  useCollection: (source: { value: unknown }) => {
    subscribed.query = source;
    return ref([]);
  },
}));
vi.mock("firebase/firestore", () => ({
  getFirestore: () => ({}),
  collection: (_db: unknown, name: string) => ({ name }),
  where: (field: string, op: string, value: unknown) => ({ field, op, value }),
  query: (from: unknown, ...clauses: unknown[]) => ({ from, clauses }),
  doc: (_db: unknown, ...path: string[]) => path.join("/"),
  setDoc: vi.fn(),
  runTransaction: async (
    _db: unknown,
    run: (transaction: unknown) => Promise<void>,
  ) =>
    run({
      get: async () => ({ data: () => stored.note }),
      set: (...write: unknown[]) => stored.writes.push(write),
    }),
  serverTimestamp: () => "now",
}));
vi.mock("../../app/composables/auth", () => ({
  useAuthState: () => ({ user }),
}));

/** What the subscription currently asks Firestore for. */
const asked = () => (subscribed.query as { value: unknown }).value;

beforeEach(() => {
  user.value = null;
  subscribed.query = undefined;
  stored.note = undefined;
  stored.writes = [];
});

describe("useNotes", () => {
  it("does not ask for a person's notes for a logged out reader", () => {
    // firestore.rules keeps them to signed in readers, so the query would only
    // be refused - a console error on every person's page.
    useNotes("person-1", "person");
    expect(asked()).toBeNull();
  });

  it("asks once the reader signs in", () => {
    useNotes("person-1", "person");
    user.value = { uid: "reader" };
    expect(asked()).toMatchObject({
      clauses: [{ field: "nodeId", op: "==", value: "person-1" }],
    });
  });

  it("asks for a company's notes whoever is reading", () => {
    useNotes("company-1", "place");
    expect(asked()).toMatchObject({
      clauses: [{ field: "nodeId", op: "==", value: "company-1" }],
    });
  });
});

describe("editSources", () => {
  const link: NoteSource = { url: "https://example.pl/b", note: "Drugie" };
  const add = (sources: NoteSource[]) => [...sources, link];

  it("starts the reader's note where there is none", async () => {
    user.value = { uid: "reader" };
    await useNotes("person-1", "person").editSources(add);

    expect(stored.writes).toEqual([
      [
        "notes/person-1_reader",
        {
          userUid: "reader",
          nodeId: "person-1",
          sources: [link],
          updatedAt: "now",
          createdAt: "now",
        },
        { merge: true },
      ],
    ]);
  });

  it("works on the entries as they are stored, not as the page last saw them", async () => {
    user.value = { uid: "reader" };
    const first = { url: "https://example.pl/a", note: "Pierwsze" };
    stored.note = { userUid: "reader", nodeId: "person-1", sources: [first] };
    const { userNote, editSources } = useNotes("person-1", "person");
    expect(userNote.value).toBeNull();
    await editSources(add);

    expect(stored.writes[0]![1]).toEqual({
      userUid: "reader",
      nodeId: "person-1",
      sources: [first, link],
      updatedAt: "now",
    });
  });

  it("writes nothing for somebody who is not signed in", async () => {
    await expect(
      useNotes("person-1", "person").editSources(add),
    ).rejects.toThrow();
    expect(stored.writes).toEqual([]);
  });
});
