import { initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  where,
  type Firestore,
} from "firebase/firestore";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { PLANTED, plantedDocuments } from "./access/planted";
import {
  CLAIMS,
  READERS,
  from,
  signEverybodyIn,
  uidOf,
  type Reader,
  type ReaderHeaders,
} from "./access/readers";
import { forgetAnswers, openSite, type Ask } from "./access/site";
import {
  COLLECTIONS,
  OPS_COLLECTIONS,
  ROUTES,
  type Row,
  type Shelf,
} from "./access/table";
import { clearDatabase, closeApps, firestoreAs, loadRules } from "./helpers";

/** Who reads what, from the outside: every route of the API and every
 * collection, asked as each of the six readers (./access/table.ts), against a
 * database that holds one of everything (./access/planted.ts).
 *
 * Readers ask from the owner down, so an answer the site kept for one of them
 * and hands to the next is caught as theirs.
 *
 *   devns npm run test:rules
 */

// The build's post files, and the two libraries that render a post.
vi.mock("@nuxt/content/server", () => ({
  queryCollection: () => {
    const none = {
      all: async () => [],
      first: async () => null,
      path: () => none,
    };
    return none;
  },
}));
vi.mock("../../server/utils/blogMarkdown", () => ({
  parseBlogMarkdown: async (content: string) => ({ content }),
  blogContentProblems: async () => ({ problems: [], readingMinutes: 1 }),
}));

const FROM_THE_OWNER_DOWN = [...READERS].reverse();

let ask: Ask;
let headers: ReaderHeaders;

async function plant() {
  for (const [database, documents] of Object.entries(plantedDocuments())) {
    await clearDatabase(database);
    const db = getFirestore(database);
    const batch = db.batch();
    for (const [path, data] of Object.entries(documents)) {
      batch.set(db.doc(path), data);
    }
    await batch.commit();
  }
}

beforeAll(async () => {
  // So that nothing here can reach the project, whatever a route would write.
  delete process.env.GOOGLE_APPLICATION_CREDENTIALS;
  initializeApp({ projectId: "demo-koryta-rules" });
  headers = await signEverybodyIn();
  ask = await openSite();
  await plant();
}, 120_000);

const REFUSED = "refused";

/** What a reader makes of a row: „refused”, or the planted words told. */
async function toldTo(reader: Reader, row: Row): Promise<string[]> {
  const signedIn = reader !== "logged out";
  const addresses = row.ask.flatMap((address) => {
    // What the app adds for whoever is signed in, and a stranger may type.
    const latest = `${address}${address.includes("?") ? "&" : "?"}latest=true`;
    return signedIn ? [latest] : [address, latest];
  });
  const answers: { address: string; status: number; text: string }[] = [];
  for (const address of row.body ? row.ask : addresses) {
    answers.push({
      address,
      ...(await ask(address, {
        method: row.body ? "POST" : "GET",
        headers: headers[reader],
        body: row.body,
      })),
    });
  }

  const refusals = answers.filter(({ status }) => [401, 403].includes(status));
  const refused = refusals.length === answers.length;
  const told = new Set<string>(
    refused ? [REFUSED] : refusals.map((a) => `${REFUSED} ${a.address}`),
  );
  for (const { address, status, text } of answers) {
    if (status >= 500) told.add(`${status} for ${address}`);
    // A word of the question proves nothing about the answer.
    const asked = (address + JSON.stringify(row.body ?? "")).toLowerCase();
    for (const [what, word] of Object.entries(PLANTED)) {
      if (asked.includes(word.toLowerCase())) continue;
      if (text.toLowerCase().includes(word.toLowerCase())) told.add(what);
    }
  }
  // A write may turn down what it is asked with, once it knows who is asking.
  if (!row.body && !refused && answers.every((a) => a.status >= 400)) {
    told.add(`only ${answers.map((answer) => answer.status).join(", ")}`);
  }
  return [...told].sort();
}

const expected = (reader: Reader, { from: first, says }: Row): string[] =>
  from(first, reader)
    ? READERS.filter((told) => from(told, reader))
        .flatMap((told) => says[told] ?? [])
        .sort()
    : [REFUSED];

const rows = Object.entries(ROUTES).flatMap(([route, asked]) =>
  [asked].flat().map((row) => [route, row.ask[0]!, row] as const),
);

describe("the API", () => {
  describe("read", () => {
    it.each(rows.filter(([, , row]) => !row.body))(
      "%s (%s)",
      async (_route, _address, row) => {
        forgetAnswers();
        const told: Partial<Record<Reader, string[]>> = {};
        for (const reader of FROM_THE_OWNER_DOWN) {
          told[reader] = await toldTo(reader, row);
        }
        expect(told).toEqual(
          Object.fromEntries(READERS.map((r) => [r, expected(r, row)])),
        );
      },
      60_000,
    );
  });

  describe("written to", () => {
    it.each(rows.filter(([, , row]) => row.body))(
      "%s (%s)",
      async (_route, _address, row) => {
        const told: Partial<Record<Reader, string[]>> = {};
        for (const reader of FROM_THE_OWNER_DOWN) {
          await plant();
          forgetAnswers();
          told[reader] = await toldTo(reader, row);
        }
        expect(told).toEqual(
          Object.fromEntries(READERS.map((r) => [r, expected(r, row)])),
        );
      },
      60_000,
    );
  });
});

/** „yes”, or the code the rules turned a request down with. */
const outcome = (request: Promise<unknown>) =>
  request.then(
    () => "yes",
    (error: { code?: string }) => error.code ?? String(error),
  );

async function doors(db: Firestore, name: string, shelf: Shelf) {
  // The app asks for the notes of a page; the rule for them reads that page.
  const page = shelf.document.split("/")[1]!.split("_")[0]!;
  const all = collection(db, name);
  return {
    read: await outcome(getDoc(doc(db, shelf.document))),
    list: await outcome(
      getDocs(name === "notes" ? query(all, where("nodeId", "==", page)) : all),
    ),
    write: await outcome(setDoc(doc(db, shelf.document), { taken: true })),
  };
}

describe.each([
  ["koryta-pl", "firestore.rules", COLLECTIONS],
  ["agent-tasks", "firestore.ops.rules", OPS_COLLECTIONS],
])("the database %s, from a browser", (database, rules, table) => {
  beforeAll(() => loadRules(rules, database));
  beforeEach(plant);
  afterEach(closeApps);

  const shelves = Object.entries(table).flatMap(([name, each]) =>
    [each].flat().map((shelf) => [shelf.document, name, shelf] as const),
  );
  it.each(shelves)("%s", async (document, name, shelf) => {
    const stored = await getFirestore(database).doc(document).get();
    expect(stored.exists).toBe(true);

    for (const reader of READERS) {
      const claims = CLAIMS[reader];
      const db = firestoreAs(
        claims ? { uid: uidOf(reader), claims } : "anonymous",
        database,
      );
      const read =
        shelf.read && from(shelf.read, reader) ? "yes" : "permission-denied";
      expect(await doors(db, name, shelf), reader).toEqual({
        read,
        list: read,
        write: "permission-denied",
      });

      if (!shelf.own) continue;
      const own = shelf.own(uidOf(reader));
      const mine = doc(db, own.document);
      const may = claims ? "yes" : "permission-denied";
      expect(await outcome(setDoc(mine, own.data)), reader).toBe(may);
      expect(await outcome(getDoc(mine)), reader).toBe(may);
    }
  });
});
