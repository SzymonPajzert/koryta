import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  confirmedDeclarations,
  creditFinds,
  drainPublications,
  inPeopleImportWindow,
  matchAndDrain,
  matchPages,
  namesakeRunsOnPage,
  publishPage,
  readingsOfAnotherDay,
  recheckPublication,
  sweepDeclarations,
  takeNamesakePlaceRunsOff,
  STUCK_PUBLISHING_MS,
} from "../../../server/utils/declarationPublish";
import {
  closeHoldOnPublication,
  decideExtract,
  declinePublication,
  reopenHoldOnUnpublication,
  linkedOnAPage,
  restorePublication,
  waitsForAdmin,
} from "../../../server/utils/declarationDecisions";
import {
  requeueCropPeople,
  requeueCrops,
} from "../../../server/utils/readingQueue";
import {
  DECLARATION_ACTOR,
  publishLimitOf,
} from "../../../shared/declarations";

/**
 * A Firestore double that runs everything the publication touches for real
 * over an in-memory map: the revision approval, the edge publication and the
 * audit rows come from the site's own helpers, not from mocks of them.
 * Queries filter (==, in, ranges, nested fields), order and limit the way
 * Firestore does - a document without an ordered field is left out - and a
 * batch or a transaction applies all of its writes or none.
 */
const { FakeTimestamp, DELETE, importRunning } = vi.hoisted(() => {
  class FakeTimestamp {
    constructor(readonly millis: number) {}
    static now() {
      return new FakeTimestamp(Date.now());
    }
    static fromDate(date: Date) {
      return new FakeTimestamp(date.getTime());
    }
    toMillis() {
      return this.millis;
    }
    toDate() {
      return new Date(this.millis);
    }
    isEqual(other: unknown) {
      return other instanceof FakeTimestamp && other.millis === this.millis;
    }
  }
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.createError = (err: any) =>
    Object.assign(new Error(err.message), err);
  return {
    FakeTimestamp,
    DELETE: Symbol("delete"),
    importRunning: vi.fn(async (_now: Date) => false),
  };
});

vi.mock("firebase-admin/firestore", () => ({
  Timestamp: FakeTimestamp,
  FieldValue: { delete: () => DELETE },
}));

// Whether a people import is running is read off the ops database's runs;
// each test says.
vi.mock("../../../server/utils/jobs", () => ({
  peopleImportRunning: importRunning,
}));

type Data = Record<string, unknown>;
let stored: Map<string, Data>;
let writes: number;
let autoId: number;

function isPlain(value: unknown): value is Data {
  return (
    !!value &&
    typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function clone<T>(value: T): T {
  if (Array.isArray(value)) return value.map(clone) as T;
  if (isPlain(value)) {
    return Object.fromEntries(
      Object.entries(value).map(([key, each]) => [key, clone(each)]),
    ) as T;
  }
  return value;
}

function at(data: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (value, key) => (isPlain(value) ? value[key] : undefined),
      data,
    );
}

function order(a: unknown, b: unknown): number {
  const key = (v: unknown) => (v instanceof FakeTimestamp ? v.millis : v);
  const [x, y] = [key(a), key(b)] as [number, number];
  if (x === y) return 0;
  return x < y ? -1 : 1;
}

function passes(value: unknown, op: string, wanted: unknown): boolean {
  if (op === "==") {
    return value instanceof FakeTimestamp
      ? value.isEqual(wanted)
      : value === wanted;
  }
  if (op === "in") return (wanted as unknown[]).includes(value);
  if (op === "array-contains") {
    return Array.isArray(value) && value.includes(wanted);
  }
  // Firestore leaves out a document without the field.
  if (value === undefined || value === null) return false;
  const c = order(value, wanted);
  if (op === "<") return c < 0;
  if (op === "<=") return c <= 0;
  if (op === ">") return c > 0;
  if (op === ">=") return c >= 0;
  throw new Error(`operator ${op}`);
}

class FakeDocRef {
  constructor(
    readonly collection: string,
    readonly id: string,
  ) {}
  get path() {
    return `${this.collection}/${this.id}`;
  }
  get parent() {
    return { id: this.collection };
  }
  async get() {
    return snapshot(this.path);
  }
  async set(data: Data, options?: { merge?: boolean }) {
    commit([[this.path, options?.merge ? "merge" : "set", data]]);
  }
  async update(data: Data) {
    commit([[this.path, "update", data]]);
  }
}

function snapshot(path: string) {
  const data = stored.get(path);
  const slash = path.indexOf("/");
  const id = path.slice(slash + 1);
  return {
    id,
    ref: new FakeDocRef(path.slice(0, slash), id),
    exists: data !== undefined,
    data: () => (data === undefined ? undefined : clone(data)),
    get: (field: string) => clone(at(data, field)),
  };
}

type Write = [string, "set" | "merge" | "update" | "create", Data];

function merged(before: unknown, after: unknown): unknown {
  if (after === DELETE) return undefined;
  if (isPlain(before) && isPlain(after)) {
    const out: Data = { ...before };
    for (const [key, value] of Object.entries(after)) {
      const next = merged(before[key], value);
      if (next === undefined) Reflect.deleteProperty(out, key);
      else out[key] = next;
    }
    return out;
  }
  return after;
}

/** Applies writes all together, or none if one of them fails. */
function commit(batch: readonly Write[]) {
  const next = new Map(stored);
  for (const [path, kind, data] of batch) {
    const current = next.get(path);
    if (kind === "update" && !current) throw new Error(`NOT_FOUND ${path}`);
    if (kind === "create" && current) throw new Error(`EXISTS ${path}`);
    let doc: Data;
    if (kind === "merge") {
      doc = merged(clone(current ?? {}), data) as Data;
    } else if (kind === "update") {
      doc = clone(current!);
      for (const [key, value] of Object.entries(data)) {
        const keys = key.split(".");
        let target = doc;
        for (const part of keys.slice(0, -1)) {
          if (!isPlain(target[part])) target[part] = {};
          target = target[part] as Data;
        }
        if (value === DELETE) Reflect.deleteProperty(target, keys.at(-1)!);
        else target[keys.at(-1)!] = value;
      }
    } else {
      doc = merged({}, data) as Data;
    }
    next.set(path, doc);
    writes += 1;
  }
  stored = next;
}

type QueryState = {
  collection: string;
  filters: [string, string, unknown][];
  orders: [string, "asc" | "desc"][];
  max?: number;
};

function run(query: QueryState) {
  let docs = [...stored.keys()]
    .filter((path) => path.startsWith(`${query.collection}/`))
    .map(snapshot)
    .filter((doc) =>
      query.filters.every(([field, op, value]) =>
        passes(at(doc.data(), field), op, value),
      ),
    )
    .filter((doc) =>
      query.orders.every(([field]) => at(doc.data(), field) !== undefined),
    );
  docs.sort((a, b) => {
    for (const [field, dir] of query.orders) {
      const c = order(at(a.data(), field), at(b.data(), field));
      if (c !== 0) return dir === "asc" ? c : -c;
    }
    return a.id.localeCompare(b.id);
  });
  if (query.max !== undefined) docs = docs.slice(0, query.max);
  return { docs, size: docs.length, empty: docs.length === 0 };
}

class FakeQuery {
  constructor(readonly state: QueryState) {}
  where(field: string, op: string, value: unknown) {
    return new FakeQuery({
      ...this.state,
      filters: [...this.state.filters, [field, op, value]],
    });
  }
  orderBy(field: string, dir: "asc" | "desc" = "asc") {
    return new FakeQuery({
      ...this.state,
      orders: [...this.state.orders, [field, dir]],
    });
  }
  limit(max: number) {
    return new FakeQuery({ ...this.state, max });
  }
  /** Every field comes back. */
  select() {
    return this;
  }
  async get() {
    return run(this.state);
  }
  /** An aggregation, as the press counts what still waits. */
  count() {
    return {
      get: async () => {
        const { size } = run(this.state);
        return { data: () => ({ count: size }) };
      },
    };
  }
}

class FakeCollection extends FakeQuery {
  constructor(name: string) {
    super({ collection: name, filters: [], orders: [] });
  }
  doc(id?: string) {
    return new FakeDocRef(this.state.collection, id ?? `auto-${++autoId}`);
  }
}

function writer() {
  const pending: Write[] = [];
  return {
    pending,
    set: (ref: FakeDocRef, data: Data, options?: { merge?: boolean }) => {
      pending.push([ref.path, options?.merge ? "merge" : "set", data]);
    },
    update: (ref: FakeDocRef, data: Data) => {
      pending.push([ref.path, "update", data]);
    },
    create: (ref: FakeDocRef, data: Data) => {
      pending.push([ref.path, "create", data]);
    },
  };
}

const db = {
  collection: (name: string) => new FakeCollection(name),
  // A field mask, last, is read as every field.
  getAll: async (...refs: unknown[]) =>
    refs
      .filter((ref): ref is FakeDocRef => ref instanceof FakeDocRef)
      .map((ref) => snapshot(ref.path)),
  batch: () => {
    const batch = writer();
    return { ...batch, commit: async () => commit(batch.pending) };
  },
  runTransaction: async <T>(fn: (tx: unknown) => Promise<T>): Promise<T> => {
    const tx = writer();
    const result = await fn({
      ...tx,
      get: async (target: FakeDocRef | FakeQuery) =>
        target instanceof FakeQuery ? run(target.state) : snapshot(target.path),
    });
    commit(tx.pending);
    return result;
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const firestore = db as any;

function put(path: string, data: Data) {
  stored.set(path, data);
}

function read(path: string): Data | undefined {
  return stored.get(path);
}

/** Every write, as text: what a second run must leave exactly as it was. */
function state(): string {
  return JSON.stringify([...stored.entries()]);
}

// ---------------------------------------------------------------------------
// The world: Anna Kowalska, a draft councillor of gmina Strzelin since 2024,
// whose 2023 declaration readers have read.
// ---------------------------------------------------------------------------

/** 13:00 in Warsaw: outside the people import's window. */
const NOON = new Date("2026-10-29T12:00:00Z");
/** Ten minutes later, when the next pass comes. */
const LATER = new Date("2026-10-29T12:10:00Z");
/** Long enough before NOON for a claim to count as a pass that died. */
const LONG_AGO = new Date(NOON.getTime() - 16 * 60_000);
const DAY = "2026-10-29";
const BORN = "1979-07-15";
const UNIT = {
  teryt: "021704",
  unitName: "Strzelin (gmina miejsko-wiejska)",
  level: "gmina",
  office: "Rada gminy",
  year: 2024,
};

function revision(nodeId: string, collection: string, data: Data) {
  return {
    node_id: nodeId,
    collection,
    data,
    status: "pending",
    update_user: "pipeline-people-import",
    update_automatic: true,
    update_time: "2026-10-01T02:00:00.000Z",
  };
}

/** A draft written by the people import: the page holds its revision. */
function person(id: string, page: Data = {}, content: Data = {}) {
  const data = {
    type: "person",
    name: "Anna Kowalska",
    birthDate: BORN,
    ...content,
  };
  put(`nodes/${id}`, { ...data, published: false, ...page });
  put(`revisions/rev-${id}`, revision(id, "nodes", data));
}

/** An edge the import wrote and nobody reviewed, holding its revision. */
function edge(id: string, data: Data, own: Data = {}) {
  put(`edges/${id}`, { ...data, published: false });
  put(`revisions/rev-${id}`, { ...revision(id, "edges", data), ...own });
}

function candidacy(id: string, source: string, fields: Data = {}) {
  edge(id, {
    type: "election",
    name: "kandydatura",
    source,
    target: "teryt0217",
    position: "Rada gminy",
    start_date: "2024-01-01",
    elected: true,
    ...fields,
  });
}

/** A proposal of the import's on a candidacy, which it withdrew as it filed
 * another there (`proposeRevisionTransaction`). */
function withdrawn(edgeId: string) {
  put(`revisions/proposal_${edgeId}_older`, {
    ...revision(edgeId, "edges", {
      ...read(`edges/${edgeId}`)!,
      position: "Samorząd",
    }),
    status: "rejected",
    reject_reason: "zastąpiona nowszą propozycją",
    review_user: "pipeline-people-import",
  });
}

function job(id: string, source: string, company: string, fields: Data = {}) {
  edge(id, {
    type: "employed",
    name: "Rada Nadzorcza",
    source,
    target: company,
    start_date: "2020-03-01",
    ...fields,
  });
}

function extract(id: string, fields: Data = {}) {
  put(`declarationExtracts/${id}`, {
    status: "agreed",
    agreed: { value: BORN, kind: "date", by: "readers", readers: 2 },
    agreedName: null,
    personIds: ["kowalska"],
    units: [UNIT],
    url: `https://bip.strzelin.pl/download/${id}`,
    declarationYear: 2023,
    page: 1,
    pageMatch: null,
    ...fields,
  });
}

/** Her page, her 2024 run in Strzelin, a job at a public company, and her
 * crop - settled, not yet compared. */
function kowalska(id = "kowalska") {
  person(id);
  candidacy(`${id}-run`, id);
  job(`${id}-job`, id, "wodociagi");
  extract(`${id}-crop`, { personIds: [id] });
}

/** The same, queued for publication. */
async function queued(id = "kowalska") {
  kowalska(id);
  await matchPages(firestore, `${id}-crop`, NOON);
  expect(read(`declarationPublications/${id}`)).toMatchObject({
    status: "queued",
  });
}

const drain = (limit = 3, now = NOON) =>
  drainPublications(firestore, now, limit);

/** Who presses „Opublikuj z kolejki” on /admin/oswiadczenia. */
const ADMIN = "admin-uid";

/** Her press, as /api/declarations/publish-queued sends it: under whatever
 * limit is set, 0 as it ships. */
const press = (limit = 0, now = NOON, options: { maxPages?: number } = {}) =>
  drainPublications(firestore, now, limit, { pressedBy: ADMIN, ...options });

/** A reader's request, through /api/revisions/create, to take her page down:
 * the page's data with `deleted`, waiting for a reviewer. */
function removalRequest() {
  put("revisions/removal-by-reader", {
    ...revision("kowalska", "nodes", {
      type: "person",
      name: "Anna Kowalska",
      birthDate: BORN,
      deleted: true,
      delete_reason: "osoba prywatna",
    }),
    update_user: "reader-uid",
    update_automatic: false,
    update_time: "2026-10-20T10:00:00.000Z",
  });
}

/** Her page put up by a pass of this automation, as the audit log says. */
function upHere() {
  put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
  put("audit/ours", {
    action: "publish",
    collection: "nodes",
    target_id: "kowalska",
    user: DECLARATION_ACTOR,
    at: "2026-10-29T11:40:00.000Z",
  });
}

/** Every publication of her page in the audit log, in the order filed: who
 * filed it, and whose press it went up at. */
function pagePublications(id = "kowalska") {
  return [...stored.entries()]
    .filter(
      ([path, row]) =>
        path.startsWith("audit/") &&
        row.action === "publish" &&
        row.collection === "nodes" &&
        row.target_id === id,
    )
    .map(([, row]) => ({ user: row.user, pressedBy: row.pressed_by }));
}

beforeEach(() => {
  stored = new Map();
  writes = 0;
  autoId = 0;
  importRunning.mockReset();
  importRunning.mockResolvedValue(false);
  for (const [id, name] of [
    ["teryt0217", "powiat strzeliński"],
    ["teryt0401", "powiat aleksandrowski"],
    ["teryt1465", "Warszawa"],
  ]) {
    put(`nodes/${id}`, { type: "region", name, published: true });
  }
  // The gmina's own water company: the register names the gmina as its
  // shareholder, so a seat on its board is the paid public post every page
  // the automation publishes has to have (`no_public_post`).
  put("nodes/wodociagi", {
    type: "place",
    name: "Wodociągi Strzelin",
    published: true,
    isPublic: true,
  });
  put("nodes/draftco", {
    type: "place",
    name: "Spółka X",
    published: false,
    isPublic: true,
  });
});

// Every approval and publication says so in the log.
vi.spyOn(console, "info").mockImplementation(() => {});

describe("matchPages", () => {
  it("queues a draft born on the day readers agreed on", async () => {
    kowalska();

    const result = await matchPages(firestore, "kowalska-crop", NOON);

    expect(result).toMatchObject({
      pageMatch: "same",
      outcomes: { kowalska: "queued" },
      changed: true,
    });
    expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
      pageMatch: "same",
      pageOutcomes: { kowalska: "queued" },
      // Nothing left for a later comparison to find.
      pageRecheck: false,
    });
    expect(read("declarationPublications/kowalska")).toMatchObject({
      personId: "kowalska",
      status: "queued",
      reason: null,
      extractIds: ["kowalska-crop"],
      declarations: [
        {
          url: "https://bip.strzelin.pl/download/kowalska-crop",
          year: 2023,
          unit: "Strzelin (gmina miejsko-wiejska)",
          office: "Rada gminy",
        },
      ],
    });
    // The page is not touched until a pass publishes it.
    expect(read("nodes/kowalska")!.published).toBe(false);
  });

  it("changes nothing when it runs again", async () => {
    kowalska();
    await matchPages(firestore, "kowalska-crop", NOON);
    const before = state();
    const counted = writes;

    const again = await matchPages(
      firestore,
      "kowalska-crop",
      new Date("2026-10-30T12:00:00Z"),
    );

    expect(again.changed).toBe(false);
    expect(writes).toBe(counted);
    expect(state()).toBe(before);
  });

  it("records a page without a birth date and does nothing else", async () => {
    kowalska();
    put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: "" });

    const result = await matchPages(firestore, "kowalska-crop", NOON);

    expect(result).toMatchObject({
      pageMatch: "no_date",
      outcomes: { kowalska: "no_date" },
    });
    expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
      pageRecheck: true,
    });
    expect(read("declarationPublications/kowalska")).toBeUndefined();
  });

  it("says another birth date on the crop alone, and changes nothing on the page", async () => {
    kowalska();
    put("nodes/kowalska", {
      ...read("nodes/kowalska")!,
      birthDate: "1980-01-02",
    });
    const others = () =>
      JSON.stringify(
        [...stored].filter(
          ([path]) => path !== "declarationExtracts/kowalska-crop",
        ),
      );
    const before = others();

    const result = await matchPages(firestore, "kowalska-crop", NOON);

    expect(result.pageMatch).toBe("different");
    expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
      pageMatch: "different",
      pageOutcomes: { kowalska: "different" },
      // Her date may be corrected.
      pageRecheck: true,
    });
    // No note, no record, nothing detached.
    expect(others()).toBe(before);

    const counted = writes;
    await matchPages(firestore, "kowalska-crop", LATER);
    expect(writes).toBe(counted);
  });

  it("links the declaration on a page that is public already", async () => {
    kowalska();
    put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });

    const result = await matchPages(firestore, "kowalska-crop", NOON);

    expect(result.outcomes).toEqual({ kowalska: "confirmed" });
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "confirmed",
      declarations: [{ year: 2023, office: "Rada gminy" }],
    });
  });

  it("holds both pages when two of them are born that day", async () => {
    kowalska();
    person("kowalska-2");
    extract("kowalska-crop", { personIds: ["kowalska", "kowalska-2"] });

    const result = await matchPages(firestore, "kowalska-crop", NOON);

    expect(result.outcomes).toEqual({
      kowalska: "held",
      "kowalska-2": "held",
    });
    for (const id of ["kowalska", "kowalska-2"]) {
      expect(read(`declarationPublications/${id}`)).toMatchObject({
        status: "held",
        reason: "two_pages",
        // Stamped as waiting, or the admin list of held pages, ordered by
        // it, would leave them out.
        queuedAt: FakeTimestamp.fromDate(NOON),
        heldAt: FakeTimestamp.fromDate(NOON),
      });
    }
    expect((await drain()).published).toEqual([]);
  });

  it("compares a merged page as the page it went into", async () => {
    kowalska();
    put("nodes/old", {
      type: "person",
      deleted: true,
      merged_into: "kowalska",
    });
    extract("kowalska-crop", { personIds: ["old"] });

    const result = await matchPages(firestore, "kowalska-crop", NOON);

    expect(result.outcomes).toEqual({ kowalska: "queued" });
  });

  it("compares nothing for a reading that is a year alone", async () => {
    kowalska();
    extract("kowalska-crop", {
      agreed: { value: "1979", kind: "year", by: "readers" },
    });

    const result = await matchPages(firestore, "kowalska-crop", NOON);

    expect(result).toEqual({
      extractId: "kowalska-crop",
      pageMatch: null,
      outcomes: {},
      changed: false,
    });
    expect(writes).toBe(0);
  });

  it("never writes the page's birth date onto the publication record", async () => {
    await queued();
    await drain();
    expect(
      JSON.stringify(read("declarationPublications/kowalska")),
    ).not.toMatch(/1979/);
  });
});

const finds = () =>
  [...stored.keys()]
    .filter((path) => path.startsWith("declarationReaderFinds/"))
    .sort();

/** Reader `uid` saves `value` off Kowalska's crop, linked to `personIds`. */
const typed = (uid: string, value: string, personIds = ["kowalska"]) =>
  creditFinds(
    firestore,
    { uid, extractId: "kowalska-crop", personIds, value },
    NOON,
  );

// The tally's „Znaleziono”: a reader finds a person with a date the birth
// date on the person's page does not contradict, as the answer is saved.
describe("creditFinds", () => {
  it("credits a date the page was born on, or its year, and not another one", async () => {
    kowalska();

    expect(await typed("a", BORN)).toBe(1);
    expect(await typed("b", "1979")).toBe(1);
    expect(await typed("c", "1979-07-16")).toBe(0);
    expect(await typed("d", "1980")).toBe(0);

    expect(finds()).toEqual([
      "declarationReaderFinds/a_kowalska",
      "declarationReaderFinds/b_kowalska",
    ]);
    expect(read("declarationReaderFinds/a_kowalska")).toMatchObject({
      uid: "a",
      personId: "kowalska",
      extractId: "kowalska-crop",
    });
  });

  it("credits any date for a page without a birth date, which has nothing to contradict", async () => {
    person("kowalska", {}, { birthDate: undefined });

    expect(await typed("a", "1984-02-29")).toBe(1);
    expect(await typed("anon:x", "1961")).toBe(1);

    expect(finds()).toEqual([
      "declarationReaderFinds/a_kowalska",
      "declarationReaderFinds/anon:x_kowalska",
    ]);
  });

  it("credits a published person the same as a draft", async () => {
    person("kowalska", { published: true });

    expect(await typed("a", BORN)).toBe(1);
  });

  it("keeps one record a reader and a person", async () => {
    kowalska();

    await typed("a", BORN);
    await typed("a", "1979");

    expect(finds()).toEqual(["declarationReaderFinds/a_kowalska"]);
  });

  it("credits the page a merged one went into", async () => {
    kowalska();
    put("nodes/old", {
      type: "person",
      deleted: true,
      merged_into: "kowalska",
    });

    expect(await typed("a", BORN, ["old"])).toBe(1);
    expect(finds()).toEqual(["declarationReaderFinds/a_kowalska"]);
  });

  it("credits each of a crop's people the date does not contradict, and no page that is gone", async () => {
    kowalska();
    person("namesake", {}, { birthDate: "1981-01-01" });
    person("undated", {}, { birthDate: undefined });
    put("nodes/gone", { type: "person", deleted: true });

    expect(
      await typed("a", BORN, ["kowalska", "namesake", "undated", "gone"]),
    ).toBe(2);
    expect(finds()).toEqual([
      "declarationReaderFinds/a_kowalska",
      "declarationReaderFinds/a_undated",
    ]);
  });

  it("is not what comparing a settled crop does: readers were credited as they answered", async () => {
    kowalska();
    put("declarationAnswers/kowalska-crop_a", {
      extractId: "kowalska-crop",
      uid: "a",
      verdict: "date",
      value: BORN,
      votes: true,
    });

    await matchPages(firestore, "kowalska-crop", NOON);

    expect(finds()).toEqual([]);
  });
});

// The admin chose the date on /admin/oswiadczenia with the pages' dates a
// click away, so it confirms nothing: until decided otherwise, it holds the
// page and publishes nobody.
describe("a date an admin settled", () => {
  /** A crop of hers readers could not agree on, settled by an admin on
   * `BORN`, the way /admin/oswiadczenia settles it. */
  async function settledByAdmin(id: string) {
    extract(id, { status: "disputed", agreed: null });
    await decideExtract(firestore, {
      extractId: id,
      uid: "admin-uid",
      decision: { verdict: "date", value: BORN },
      now: NOON,
    });
  }

  it("holds a draft born that day for somebody to publish by hand", async () => {
    kowalska();
    await settledByAdmin("kowalska-crop");

    const { matched, drain: pass } = await matchAndDrain(
      firestore,
      ["kowalska-crop"],
      NOON,
      3,
    );

    expect(matched).toMatchObject([
      { pageMatch: "same", outcomes: { kowalska: "held" } },
    ]);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "held",
      reason: "admin_decision",
      extractIds: ["kowalska-crop"],
      // On the admin list of held pages, which is ordered by it.
      queuedAt: FakeTimestamp.fromDate(NOON),
      heldAt: FakeTimestamp.fromDate(NOON),
    });
    expect(pass.published).toEqual([]);
    expect(read("nodes/kowalska")!.published).toBe(false);
  });

  it("never confirms a page that is public already, nor holds it", async () => {
    kowalska();
    put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
    await settledByAdmin("kowalska-crop");

    const result = await matchPages(firestore, "kowalska-crop", NOON);

    expect(result.outcomes).toEqual({ kowalska: "held" });
    expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
      pageMatch: "same",
      pageOutcomes: { kowalska: "held" },
      pageRecheck: false,
    });
    // No record: no note on her page, and no row on the admin's list of
    // held pages, where „Opublikuj ręcznie” would ask to publish a page that
    // is up already.
    expect(read("declarationPublications/kowalska")).toBeUndefined();
    // A second run writes nothing either.
    const before = state();
    await matchPages(firestore, "kowalska-crop", LATER);
    expect(state()).toBe(before);
  });

  it("still holds a draft that a public page shares the date with", async () => {
    kowalska();
    put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
    person("kowalska-2");
    await settledByAdmin("kowalska-crop");
    put("declarationExtracts/kowalska-crop", {
      ...read("declarationExtracts/kowalska-crop")!,
      personIds: ["kowalska", "kowalska-2"],
    });

    const result = await matchPages(firestore, "kowalska-crop", NOON);

    expect(result.outcomes).toEqual({
      kowalska: "held",
      "kowalska-2": "held",
    });
    expect(read("declarationPublications/kowalska")).toBeUndefined();
    expect(read("declarationPublications/kowalska-2")).toMatchObject({
      status: "held",
      reason: "admin_decision",
    });
  });

  it("joins no record that readers made, and the pass publishes her on theirs alone", async () => {
    await queued();
    const before = read("declarationPublications/kowalska");
    await settledByAdmin("kowalska-2022");

    const result = await matchPages(firestore, "kowalska-2022", NOON);

    expect(result.outcomes).toEqual({ kowalska: "held" });
    expect(read("declarationPublications/kowalska")).toEqual(before);
    expect((await drain()).published).toEqual(["kowalska"]);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      extractIds: ["kowalska-crop"],
      declarations: [{ url: "https://bip.strzelin.pl/download/kowalska-crop" }],
    });
  });

  it("gives way to readers who match the page later, without the admin's crop", async () => {
    kowalska();
    await settledByAdmin("kowalska-crop");
    await matchPages(firestore, "kowalska-crop", NOON);
    extract("kowalska-2024", { declarationYear: 2024 });

    const result = await matchPages(firestore, "kowalska-2024", LATER);

    expect(result.outcomes).toEqual({ kowalska: "queued" });
    const record = read("declarationPublications/kowalska")!;
    expect(record).toMatchObject({
      status: "queued",
      reason: null,
      extractIds: ["kowalska-2024"],
      declarations: [
        { url: "https://bip.strzelin.pl/download/kowalska-2024", year: 2024 },
      ],
      // In line from when readers matched her, not from the admin's hold.
      queuedAt: FakeTimestamp.fromDate(LATER),
    });
    expect((record.declarations as unknown[]).length).toBe(1);
    expect((await drain(3, LATER)).published).toEqual(["kowalska"]);
  });

  it("publishes nobody on a crop an admin corrected to the page's new date", async () => {
    // Readers queued her; then the import changed her date, the comparison
    // found the crop contradicted, and an admin settled it on the new date.
    await queued();
    const moved = {
      type: "person",
      name: "Anna Kowalska",
      birthDate: "1980-01-02",
    };
    put("nodes/kowalska", { ...moved, published: false });
    put("revisions/rev-kowalska-2", {
      ...revision("kowalska", "nodes", moved),
      update_time: "2026-10-20T02:00:00.000Z",
    });
    await matchPages(firestore, "kowalska-crop", NOON);
    await decideExtract(firestore, {
      extractId: "kowalska-crop",
      uid: "admin-uid",
      decision: { verdict: "date", value: "1980-01-02" },
      now: NOON,
    });
    await matchPages(firestore, "kowalska-crop", NOON);

    const pass = await drain();

    expect(pass.published).toEqual([]);
    expect(pass.held).toEqual([
      { personId: "kowalska", reason: "no_longer_matches" },
    ]);
    expect(read("nodes/kowalska")!.published).toBe(false);
  });

  it("lists a page born on another day as any reading does", async () => {
    kowalska();
    put("nodes/kowalska", {
      ...read("nodes/kowalska")!,
      birthDate: "1980-01-02",
    });
    await settledByAdmin("kowalska-crop");

    const result = await matchPages(firestore, "kowalska-crop", NOON);

    expect(result.pageMatch).toBe("different");
    expect(read("declarationPublications/kowalska")).toBeUndefined();
    // Back on the overview's „Inna data niż na stronie” for an admin.
    expect(waitsForAdmin(read("declarationExtracts/kowalska-crop"))).toBe(true);
  });
});

// What /api/nodes/<id>/declarations lists on a public page: the record keeps
// what matched when it was written, and the crops are read again for it.
describe("confirmedDeclarations", () => {
  const LINK = "https://bip.strzelin.pl/download/kowalska-crop";
  const shown = () =>
    confirmedDeclarations(
      firestore,
      read("declarationPublications/kowalska"),
      read("nodes/kowalska")!,
    );

  /** Her page public, confirmed by her crop; the crop also names a
   * namesake's page with no date, so it is compared again later. */
  async function confirmedWithNamesake() {
    kowalska();
    put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
    put("nodes/namesake", {
      type: "person",
      name: "Anna Kowalska",
      published: false,
    });
    extract("kowalska-crop", { personIds: ["kowalska", "namesake"] });
    await matchPages(firestore, "kowalska-crop", NOON);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "confirmed",
      extractIds: ["kowalska-crop"],
    });
  }

  /** A reviewer corrects her date; the next comparison finds the crop
   * contradicted, and it waits for an admin. */
  async function dateCorrected() {
    put("nodes/kowalska", {
      ...read("nodes/kowalska")!,
      birthDate: "1980-01-02",
    });
    await matchPages(firestore, "kowalska-crop", LATER);
    expect(waitsForAdmin(read("declarationExtracts/kowalska-crop"))).toBe(true);
  }

  it("lists each declaration whose crop confirms the page's date, a file once", async () => {
    await confirmedWithNamesake();
    // A second page of the same file, and her declaration of another year.
    extract("kowalska-crop-p2", { url: LINK, page: 2 });
    extract("kowalska-2024", { declarationYear: 2024 });
    await matchPages(firestore, "kowalska-crop-p2", NOON);
    await matchPages(firestore, "kowalska-2024", NOON);

    expect(await shown()).toEqual([
      {
        url: LINK,
        year: 2023,
        unit: "Strzelin (gmina miejsko-wiejska)",
        office: "Rada gminy",
      },
      {
        url: "https://bip.strzelin.pl/download/kowalska-2024",
        year: 2024,
        unit: "Strzelin (gmina miejsko-wiejska)",
        office: "Rada gminy",
      },
    ]);
  });

  it("lists nothing once the page's date is corrected, and lists it again with the date", async () => {
    await confirmedWithNamesake();

    await dateCorrected();
    expect(await shown()).toEqual([]);

    put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: BORN });
    expect(await shown()).toMatchObject([{ url: LINK }]);
  });

  it("lists nothing for a crop an admin withdrew, though the record still names it", async () => {
    await confirmedWithNamesake();
    await dateCorrected();
    // The correction is undone before the admin takes the crop back, so the
    // dates agree again and only the withdrawal can keep the crop off.
    put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: BORN });

    await decideExtract(firestore, {
      extractId: "kowalska-crop",
      uid: "admin-uid",
      decision: { verdict: "withdraw" },
      now: LATER,
    });

    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "confirmed",
      extractIds: ["kowalska-crop"],
    });
    expect(await shown()).toEqual([]);
    // So the endpoints drop the page's cached answer after the decision.
    expect(await linkedOnAPage(firestore, "kowalska-crop")).toBe(true);
  });

  it("lists a crop an admin settled again on the page's new date", async () => {
    await confirmedWithNamesake();
    await dateCorrected();

    await decideExtract(firestore, {
      extractId: "kowalska-crop",
      uid: "admin-uid",
      decision: { verdict: "date", value: "1980-01-02" },
      now: LATER,
    });
    await matchPages(firestore, "kowalska-crop", LATER);

    // The crop and the page agree now, on the admin's date: the page shows
    // the declaration (decision on 2026-11-18), and the record readers made
    // is left as it was.
    expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
      agreed: { value: "1980-01-02", by: "admin" },
      pageMatch: "same",
    });
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "confirmed",
    });
    expect(await shown()).toMatchObject([{ url: LINK }]);
  });

  it("lists nothing on a page without a birth date", async () => {
    await confirmedWithNamesake();
    put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: "" });

    expect(await shown()).toEqual([]);
  });
});

describe("linkedOnAPage", () => {
  it("is whether a published or confirmed record lists the crop", async () => {
    put("declarationPublications/up", {
      status: "published",
      extractIds: ["a", "b"],
    });
    put("declarationPublications/linked", {
      status: "confirmed",
      extractIds: ["c"],
    });
    put("declarationPublications/waiting", {
      status: "queued",
      extractIds: ["d"],
    });
    put("declarationPublications/held", {
      status: "held",
      reason: "admin_decision",
      extractIds: ["e"],
    });

    expect(await linkedOnAPage(firestore, "b")).toBe(true);
    expect(await linkedOnAPage(firestore, "c")).toBe(true);
    for (const id of ["d", "e", "nowhere"]) {
      expect(await linkedOnAPage(firestore, id), id).toBe(false);
    }
  });

  it("says yes when it cannot tell", async () => {
    const quiet = vi.spyOn(console, "error").mockImplementation(() => {});
    const broken = {
      collection: () => {
        throw new Error("unavailable");
      },
    };

    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    expect(await linkedOnAPage(broken as any, "a")).toBe(true);
    expect(quiet).toHaveBeenCalled();
    quiet.mockRestore();
  });
});

describe("publishing a queued page", () => {
  it("publishes the page, its candidacy and its KRS jobs, and nothing else", async () => {
    await queued();
    // A namesake's run in Warsaw, and a job at a company still in draft.
    put("nodes/teryt1465", {
      type: "region",
      name: "Warszawa",
      published: true,
    });
    candidacy("kowalska-warsaw", "kowalska", {
      target: "teryt1465",
      position: "Rada miasta",
      start_date: "2018-01-01",
    });
    job("kowalska-draft-job", "kowalska", "draftco");

    const result = await drain();

    expect(result).toMatchObject({
      skipped: null,
      published: ["kowalska"],
      held: [],
      capReached: false,
    });
    const page = read("nodes/kowalska")!;
    expect(page.published).toBe(true);
    expect(typeof page.content_changed_at).toBe("string");
    // The import's revision, approved by the automation on the way up.
    expect(read("revisions/rev-kowalska")).toMatchObject({
      status: "approved",
      review_user: DECLARATION_ACTOR,
    });
    // Then „Inne”, as her KWW run named no party: in a revision of its own,
    // which the page now shows.
    expect(page.parties).toEqual(["Inne"]);
    const shownBy = (page.revision_id as { path: string }).path;
    expect(shownBy).not.toBe("revisions/rev-kowalska");
    expect(read(shownBy)).toMatchObject({
      node_id: "kowalska",
      data: {
        type: "person",
        name: "Anna Kowalska",
        birthDate: BORN,
        parties: ["Inne"],
      },
      status: "approved",
      update_user: DECLARATION_ACTOR,
      update_automatic: true,
      review_user: DECLARATION_ACTOR,
    });
    const audit = [...stored.entries()]
      .filter(([path]) => path.startsWith("audit/"))
      .map(([, row]) => row);
    expect(audit).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: "approve",
          target_id: "kowalska",
          user: DECLARATION_ACTOR,
        }),
        expect.objectContaining({
          action: "publish",
          collection: "nodes",
          target_id: "kowalska",
          user: DECLARATION_ACTOR,
        }),
      ]),
    );
    // Nobody pressed for her: the publication is the automation's alone.
    expect(pagePublications()).toEqual([
      { user: DECLARATION_ACTOR, pressedBy: undefined },
    ]);

    expect(read("edges/kowalska-run")).toMatchObject({ published: true });
    expect(read("revisions/rev-kowalska-run")).toMatchObject({
      status: "approved",
      review_user: DECLARATION_ACTOR,
    });
    expect(read("edges/kowalska-job")).toMatchObject({ published: true });
    expect(read("edges/kowalska-warsaw")!.published).toBe(false);
    expect(read("edges/kowalska-draft-job")!.published).toBe(false);

    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "published",
      autoPublished: true,
      day: DAY,
      approvedRevision: "rev-kowalska",
      edges: {
        published: ["kowalska-run", "kowalska-job"],
        held: [{ id: "kowalska-draft-job", reason: "company_draft" }],
      },
    });
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 1,
    });
  });

  it("publishes the candidacy that names its office, not a bare copy of it", async () => {
    await queued();
    // Of an upload that named no office, with nothing else to say.
    candidacy("kowalska-copy", "kowalska", {
      position: "Samorząd",
      elected: undefined,
    });

    await drain();

    expect(read("nodes/kowalska")!.published).toBe(true);
    expect(read("edges/kowalska-run")!.published).toBe(true);
    expect(read("edges/kowalska-copy")!.published).toBe(false);
  });

  it("leaves a job the import's rule would leave, and says why", async () => {
    await queued();
    job("kowalska-hand-job", "kowalska", "wodociagi", {
      start_date: "2021-01-01",
    });
    put("revisions/rev-kowalska-hand-job", {
      ...read("revisions/rev-kowalska-hand-job")!,
      update_automatic: false,
      update_user: "reader-uid",
    });

    await drain();

    expect(read("edges/kowalska-hand-job")!.published).toBe(false);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      edges: { held: [{ id: "kowalska-hand-job", reason: "by_hand" }] },
    });
  });

  describe("the party she goes up with", () => {
    /** Her page, run, job and crop, with `content` on the page, queued. */
    async function queuedWith(content: Data) {
      person("kowalska", {}, content);
      candidacy("kowalska-run", "kowalska");
      job("kowalska-job", "kowalska", "wodociagi");
      extract("kowalska-crop", { personIds: ["kowalska"] });
      await matchPages(firestore, "kowalska-crop", NOON);
    }

    const revisionsOfHers = () =>
      [...stored.entries()].filter(
        ([path, row]) =>
          path.startsWith("revisions/") && row.node_id === "kowalska",
      );

    it("keeps a party the page names", async () => {
      await queuedWith({ parties: ["PSL"] });

      expect((await drain()).published).toEqual(["kowalska"]);

      const page = read("nodes/kowalska")!;
      expect(page.parties).toEqual(["PSL"]);
      expect((page.revision_id as { path: string }).path).toBe(
        "revisions/rev-kowalska",
      );
      expect(revisionsOfHers()).toHaveLength(1);
    });

    it("adds the party of the candidacy that goes up with her", async () => {
      person("kowalska", {}, { parties: ["PSL"] });
      candidacy("kowalska-run", "kowalska", { party: "PO" });
      job("kowalska-job", "kowalska", "wodociagi");
      extract("kowalska-crop", { personIds: ["kowalska"] });
      await matchPages(firestore, "kowalska-crop", NOON);

      expect((await drain()).published).toEqual(["kowalska"]);

      expect(read("nodes/kowalska")!.parties).toEqual(["PO", "PSL"]);
      expect(revisionsOfHers()).toHaveLength(2);
    });

    it("leaves a list a person set, an empty one too", async () => {
      await queuedWith({ parties: [], partiesSource: "manual" });

      expect((await drain()).published).toEqual(["kowalska"]);

      expect(read("nodes/kowalska")!.parties).toEqual([]);
      expect(revisionsOfHers()).toHaveLength(1);
    });

    it("names no party where no paid post goes up with her", async () => {
      await queuedWith({});
      // Her one job is a person's to settle, so the page goes up without it.
      put("revisions/rev-kowalska-job", {
        ...read("revisions/rev-kowalska-job")!,
        update_automatic: false,
        update_user: "reader-uid",
      });

      expect((await drain()).published).toEqual(["kowalska"]);

      expect(read("edges/kowalska-job")!.published).toBe(false);
      expect(read("nodes/kowalska")!.parties).toBeUndefined();
      expect(revisionsOfHers()).toHaveLength(1);
    });

    it("counts a paid post that is up already", async () => {
      await queuedWith({});
      put("edges/kowalska-job", {
        ...read("edges/kowalska-job")!,
        published: true,
      });

      await drain();

      expect(read("nodes/kowalska")!.parties).toEqual(["Inne"]);
    });

    it("files it once, however often a pass comes", async () => {
      await queuedWith({});
      await drain();
      const before = state();

      await drain(3, LATER);

      expect(state()).toBe(before);
    });
  });

  it("leaves the pipeline's committee proposal on the candidacy pending", async () => {
    await queued();
    put("revisions/proposal_kowalska-run_x", {
      ...revision("kowalska-run", "edges", {
        ...(read("revisions/rev-kowalska-run")!.data as Data),
        committee: "KWW Razem dla Strzelina",
      }),
      update_time: "2026-10-02T02:00:00.000Z",
    });

    const result = await drain();

    expect(result.published).toEqual(["kowalska"]);
    expect(read("edges/kowalska-run")).toMatchObject({ published: true });
    expect(read("revisions/proposal_kowalska-run_x")!.status).toBe("pending");
  });

  describe("holds the page", () => {
    async function holds(reason: string) {
      const result = await drain();
      expect(result.held).toEqual([{ personId: "kowalska", reason }]);
      expect(result.published).toEqual([]);
      expect(read("nodes/kowalska")!.published).toBe(false);
      expect(read("edges/kowalska-run")!.published).toBe(false);
      expect(read("edges/kowalska-job")!.published).toBe(false);
      expect(read("declarationPublications/kowalska")).toMatchObject({
        status: "held",
        reason,
      });
      // The slot is given back.
      expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
        count: 0,
      });
    }

    function edit(path: string, fields: Data) {
      put(path, { ...read(path)!, ...fields });
    }

    it("marked as two people", async () => {
      await queued();
      edit("nodes/kowalska", {
        needs_split: { reason: "dwie osoby", at: "", user: "admin" },
      });
      await holds("needs_split");
    });

    it("merged into another page since it was queued", async () => {
      await queued();
      edit("nodes/kowalska", { merged_into: "other", deleted: true });
      await holds("needs_split");
    });

    it("approved and kept hidden by an admin", async () => {
      await queued();
      edit("revisions/rev-kowalska", {
        status: "approved",
        review_user: "admin-uid",
      });
      edit("nodes/kowalska", {
        revision_id: new FakeDocRef("revisions", "rev-kowalska"),
      });
      await holds("kept_hidden");
    });

    it("taken off the site before", async () => {
      await queued();
      put("audit/earlier", {
        action: "unpublish",
        collection: "nodes",
        target_id: "kowalska",
        user: "admin-uid",
        at: "2026-10-01T10:00:00.000Z",
      });
      await holds("kept_hidden");
    });

    it("whose newest revision is a person's proposal", async () => {
      await queued();
      put("revisions/proposal-by-reader", {
        ...revision("kowalska", "nodes", {
          type: "person",
          name: "Anna Kowalska-Nowak",
          birthDate: BORN,
        }),
        update_user: "reader-uid",
        update_automatic: false,
        update_time: "2026-10-20T10:00:00.000Z",
      });
      await holds("pending_proposal");
    });

    it("with a person's proposal filed after this automation approved it", async () => {
      await queued();
      // A pass approved the import's revision and stopped before publishing.
      edit("revisions/rev-kowalska", {
        status: "approved",
        review_user: DECLARATION_ACTOR,
      });
      edit("nodes/kowalska", {
        revision_id: new FakeDocRef("revisions", "rev-kowalska"),
      });
      put("revisions/proposal-by-reader", {
        ...revision("kowalska", "nodes", {
          type: "person",
          name: "Anna Kowalska-Nowak",
          birthDate: BORN,
        }),
        update_user: "reader-uid",
        update_automatic: false,
        update_time: "2026-10-20T10:00:00.000Z",
      });
      await holds("pending_proposal");
    });

    it("with a reader's request to remove it waiting", async () => {
      await queued();
      // Never a revision the page would go up with, so never the newest one
      // `latestPublishableRevision` names.
      removalRequest();
      await holds("pending_proposal");
      expect(read("revisions/removal-by-reader")!.status).toBe("pending");
    });

    it("with a person's correction older than the import's newest revision", async () => {
      await queued();
      put("revisions/proposal-by-reader", {
        ...revision("kowalska", "nodes", {
          type: "person",
          name: "Anna Kowalska-Nowak",
          birthDate: BORN,
        }),
        update_user: "reader-uid",
        update_automatic: false,
        update_time: "2026-10-05T10:00:00.000Z",
      });
      // The import wrote over the page since, knowing nothing of it.
      edit("revisions/rev-kowalska", {
        update_time: "2026-10-10T02:00:00.000Z",
      });
      await holds("pending_proposal");
    });

    it("whose newest revision a reviewer turned down", async () => {
      await queued();
      // The page holds the import's newest revision, which an admin rejected;
      // an older one of the import's says the same birth date.
      edit("nodes/kowalska", { parties: ["PiS"] });
      edit("revisions/rev-kowalska", {
        data: {
          type: "person",
          name: "Anna Kowalska",
          birthDate: BORN,
          parties: ["PiS"],
        },
        update_time: "2026-10-10T02:00:00.000Z",
        status: "rejected",
        review_user: "admin-uid",
        reject_reason: "to nie ta osoba",
      });
      put(
        "revisions/rev-kowalska-old",
        revision("kowalska", "nodes", {
          type: "person",
          name: "Anna Kowalska",
          birthDate: BORN,
        }),
      );
      await holds("revision_rejected");
      expect(read("revisions/rev-kowalska-old")!.status).toBe("pending");
      expect(read("nodes/kowalska")!.parties).toEqual(["PiS"]);
    });

    it("that no longer shows its newest revision", async () => {
      await queued();
      // Written over outside a revision: approving the revision would take
      // this off the page on its way up.
      edit("nodes/kowalska", {
        wikipedia: "https://pl.wikipedia.org/wiki/Anna_Kowalska",
      });
      await holds("no_revision");
    });

    it("with no revision to approve", async () => {
      await queued();
      stored.delete("revisions/rev-kowalska");
      await holds("no_revision");
    });

    it("whose revision says another birth date", async () => {
      await queued();
      edit("revisions/rev-kowalska", {
        data: {
          type: "person",
          name: "Anna Kowalska",
          birthDate: "1980-01-02",
        },
      });
      await holds("no_revision");
    });

    it("whose birth date changed while it waited", async () => {
      await queued();
      edit("nodes/kowalska", { birthDate: "1980-01-02" });
      await holds("no_longer_matches");
    });

    it("where readers agreed on another name", async () => {
      kowalska();
      edit("declarationExtracts/kowalska-crop", { agreedName: "Jan Nowak" });
      await matchPages(firestore, "kowalska-crop", NOON);
      await holds("name_differs");
    });

    it("with nobody paying for a public post on it", async () => {
      await queued();
      // Her only employer is a place nobody could show the public sector
      // owns, which `isPublic: false` says rather than denies.
      edit("nodes/wodociagi", { isPublic: false });
      await holds("no_public_post");
    });

    it("whose only public post somebody took off the graph", async () => {
      await queued();
      edit("edges/kowalska-job", { deleted: true });
      await holds("no_public_post");
    });

    it("whose only public seat is one nobody is paid to sit on", async () => {
      await queued();
      // As an SPZOZ hospital's rada społeczna is: its members are the
      // founding authority's delegates, and the seat is stored under the
      // "Rada Nadzorcza" every supervisory edge carries.
      edit("nodes/wodociagi", { supervisoryBody: "rada-spoleczna" });
      await holds("no_public_post");
    });

    it("holds it ahead of asking about the candidacies", async () => {
      await queued();
      edit("nodes/wodociagi", { isPublic: false });
      // Two candidacies that could be the declaration's: a page with no
      // public post would be held whichever of them was chosen.
      candidacy("kowalska-run-2", "kowalska", { position: "Samorząd" });
      await holds("no_public_post");
    });

    it("without the candidacy the declaration was filed for", async () => {
      await queued();
      edit("edges/kowalska-run", { start_date: "2018-01-01" });
      await holds("no_candidacy_on_page");
    });

    it.each([
      ["both of the office", {}],
      ["the bare one on another list", { position: "Samorząd" }],
      [
        "the bare one alone won",
        { position: "Samorząd", committee: "KWW Gmina" },
      ],
    ])("with two candidacies that could be it, %s", async (_, second) => {
      await queued();
      edit("edges/kowalska-run", {
        committee: "KWW Gmina",
        elected: undefined,
      });
      candidacy("kowalska-run-2", "kowalska", {
        committee: "KWW Powiat",
        ...second,
      });
      await holds("ambiguous_candidacy");
    });

    it("whose candidacy a reviewer rejected", async () => {
      await queued();
      put("revisions/rejected", {
        ...revision("kowalska-run", "edges", {}),
        status: "rejected",
        update_time: "2026-10-03T02:00:00.000Z",
      });
      await holds("candidacy_reviewed");
    });

    it("whose candidacy has a person's correction waiting", async () => {
      await queued();
      put("revisions/proposal-by-reader", {
        ...revision("kowalska-run", "edges", { elected: false }),
        update_user: "reader-uid",
        update_automatic: false,
        update_time: "2026-10-03T02:00:00.000Z",
      });
      await holds("candidacy_reviewed");
    });

    it("whose draft candidacies stand in two places, neither of them hers", async () => {
      await queued();
      // Two namesakes' 2018 runs, attached as every uncontradicted PKW
      // record is, and none of hers that year: her declaration says nothing
      // about which, if either, is hers.
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        start_date: "2018-01-01",
      });
      candidacy("kowalska-namesake-2", "kowalska", {
        target: "teryt1465",
        position: "Rada miasta",
        start_date: "2018-01-01",
      });
      await holds("two_places");
      expect(read("edges/kowalska-namesake")!.published).toBe(false);
      expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();
    });

    it("whose draft candidacies stand in two places, the import having withdrawn a proposal on one", async () => {
      // That says nothing about whose run it is, as a reviewer's no would.
      await queued();
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        start_date: "2018-01-01",
      });
      candidacy("kowalska-namesake-2", "kowalska", {
        target: "teryt1465",
        position: "Rada miasta",
        start_date: "2018-01-01",
      });
      withdrawn("kowalska-namesake");
      await holds("two_places");
    });

    it("whose run elsewhere somebody has reviewed", async () => {
      await queued();
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
      put("revisions/rev-kowalska-namesake", {
        ...read("revisions/rev-kowalska-namesake")!,
        status: "approved",
        review_user: "admin-uid",
      });
      await holds("two_places");
      expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();
    });

    it("whose run elsewhere has a person's correction waiting", async () => {
      await queued();
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
      put("revisions/proposal-by-reader", {
        ...revision("kowalska-namesake", "edges", { elected: false }),
        update_user: "reader-uid",
        update_automatic: false,
        update_time: "2026-10-03T02:00:00.000Z",
      });
      await holds("two_places");
      expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();
    });

    it("and takes no run off a page it holds", async () => {
      await queued();
      edit("nodes/wodociagi", { isPublic: false });
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
      await holds("no_public_post");
      expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();
    });

    it("with another declaration of hers read as another birth date", async () => {
      await queued();
      extract("kowalska-crop-2", {
        agreed: { value: "1981-02-03", kind: "date", by: "readers" },
        declarationYear: 2022,
      });
      await matchPages(firestore, "kowalska-crop-2", NOON);
      await holds("conflicting_reading");
    });

    it("once another page the crop names has the date too", async () => {
      kowalska();
      person("kowalska-2", {}, { birthDate: "" });
      edit("declarationExtracts/kowalska-crop", {
        personIds: ["kowalska", "kowalska-2"],
      });
      await matchPages(firestore, "kowalska-crop", NOON);
      expect(read("declarationPublications/kowalska")!.status).toBe("queued");
      // The import brings the second page the same date, and the crop has
      // not been compared again yet.
      edit("nodes/kowalska-2", { birthDate: BORN });
      await holds("two_pages");
    });

    it("that would stand in two places in one election", async () => {
      kowalska();
      // The same crop filed for a council in another powiat, in the same
      // local election.
      edit("declarationExtracts/kowalska-crop", {
        units: [
          UNIT,
          { ...UNIT, teryt: "040100", level: "powiat", office: "Rada powiatu" },
        ],
      });
      candidacy("kowalska-run-2", "kowalska", {
        target: "teryt0401",
        position: "Rada powiatu",
      });
      await matchPages(firestore, "kowalska-crop", NOON);
      await holds("two_places");
    });
  });

  it("publishes a page the import approved and left a draft", async () => {
    await queued();
    // `autoapprove` approves the import's revision without publishing the
    // page: nobody decided to keep it hidden.
    put("revisions/rev-kowalska", {
      ...read("revisions/rev-kowalska")!,
      status: "approved",
      review_user: "pipeline-people-import",
    });
    put("nodes/kowalska", {
      ...read("nodes/kowalska")!,
      revision_id: new FakeDocRef("revisions", "rev-kowalska"),
    });

    const result = await drain();

    expect(result.published).toEqual(["kowalska"]);
    // Approved already, so nothing is approved again.
    expect(read("declarationPublications/kowalska")).toMatchObject({
      approvedRevision: null,
    });
  });

  it("is not held for a request to remove her a reviewer turned down", async () => {
    await queued();
    removalRequest();
    put("revisions/removal-by-reader", {
      ...read("revisions/removal-by-reader")!,
      status: "rejected",
      review_user: "admin-uid",
      reject_reason: "osoba publiczna",
    });

    const result = await drain();

    expect(result.published).toEqual(["kowalska"]);
  });

  it("is not held for an old snapshot a migration rejected", async () => {
    await queued();
    put("revisions/rev-kowalska-old", {
      ...revision("kowalska", "nodes", {
        type: "person",
        name: "Anna Kowalska",
      }),
      update_time: "2026-09-01T02:00:00.000Z",
      status: "rejected",
      review_user: "migration:reject-superseded-revision-snapshots",
    });

    const result = await drain();

    expect(result.published).toEqual(["kowalska"]);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      approvedRevision: "rev-kowalska",
    });
  });

  it("is not held for a proposal the import withdrew on her candidacy", async () => {
    await queued();
    withdrawn("kowalska-run");

    const result = await drain();

    expect(result.published).toEqual(["kowalska"]);
    expect(read("edges/kowalska-run")!.published).toBe(true);
  });

  it("is not held for a namesake's run a reviewer rejected", async () => {
    await queued();
    candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
    put("revisions/rev-kowalska-namesake", {
      ...read("revisions/rev-kowalska-namesake")!,
      status: "rejected",
      review_user: "admin-uid",
    });

    const result = await drain();

    expect(result.published).toEqual(["kowalska"]);
    expect(read("edges/kowalska-run")!.published).toBe(true);
    expect(read("edges/kowalska-namesake")!.published).toBe(false);
  });

  describe("a namesake's runs beside hers", () => {
    /** The removals in the audit log. */
    const removals = () =>
      [...stored.entries()]
        .filter(
          ([path, row]) => path.startsWith("audit/") && row.action === "delete",
        )
        .map(([, row]) => row);
    /** The revision that took the edge off. */
    const removal = (id: string) =>
      [...stored.entries()].find(
        ([path, row]) =>
          path.startsWith("revisions/") &&
          row.node_id === id &&
          (row.data as Data).deleted === true,
      )?.[1];
    const REASON =
      "Imiennik. Oświadczenie majątkowe tej osoby jest z innego miejsca: " +
      "Strzelin (gmina miejsko-wiejska).";

    /** Her page with `content`, run with `run`, job and crop, queued. */
    async function queuedWith(content: Data, run: Data = {}) {
      person("kowalska", {}, content);
      candidacy("kowalska-run", "kowalska", run);
      job("kowalska-job", "kowalska", "wodociagi");
      extract("kowalska-crop", { personIds: ["kowalska"] });
      await matchPages(firestore, "kowalska-crop", NOON);
    }

    it("are taken off where her declaration was filed in the same election", async () => {
      await queued();
      // A namesake's council run in powiat aleksandrowski in 2024, attached
      // as every uncontradicted PKW record is, beside hers in Strzelin.
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });

      const result = await drain();

      expect(result.published).toEqual(["kowalska"]);
      expect(read("edges/kowalska-run")!.published).toBe(true);
      expect(read("edges/kowalska-namesake")).toMatchObject({
        published: false,
        deleted: true,
        delete_reason: REASON,
      });
      expect(removal("kowalska-namesake")).toMatchObject({
        status: "approved",
        update_user: DECLARATION_ACTOR,
        update_automatic: true,
        review_user: DECLARATION_ACTOR,
      });
      expect(removals()).toEqual([
        expect.objectContaining({
          collection: "edges",
          target_id: "kowalska-namesake",
          user: DECLARATION_ACTOR,
          reason: REASON,
        }),
      ]);
      expect(read("declarationPublications/kowalska")).toMatchObject({
        status: "published",
        edges: {
          published: ["kowalska-run", "kowalska-job"],
          removed: ["kowalska-namesake"],
        },
      });
    });

    it("are taken off in another election she stood in at home", async () => {
      await queued();
      candidacy("kowalska-2018", "kowalska", { start_date: "2018-01-01" });
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        start_date: "2018-01-01",
      });

      expect((await drain()).published).toEqual(["kowalska"]);

      expect(read("edges/kowalska-namesake")!.deleted).toBe(true);
      // Hers stays a draft: her declaration was not filed for it.
      expect(read("edges/kowalska-2018")!.published).toBe(false);
      expect(read("edges/kowalska-2018")!.deleted).toBeUndefined();
    });

    it("take the party only they named with them", async () => {
      await queuedWith({ parties: ["PO", "PiS"] }, { party: "PO" });
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        party: "PiS",
      });

      expect((await drain()).published).toEqual(["kowalska"]);

      const page = read("nodes/kowalska")!;
      expect(page.parties).toEqual(["PO"]);
      expect(read((page.revision_id as { path: string }).path)).toMatchObject({
        data: { parties: ["PO"] },
        status: "approved",
        update_user: DECLARATION_ACTOR,
        update_automatic: true,
      });
    });

    it("take the page's main party with theirs", async () => {
      await queuedWith(
        { parties: ["PO", "PiS"], mainParty: "PiS" },
        { party: "PO" },
      );
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        party: "PiS",
      });

      expect((await drain()).published).toEqual(["kowalska"]);

      expect(read("nodes/kowalska")).toMatchObject({
        parties: ["PO"],
        mainParty: "",
      });
    });

    it("take both parties of a joint list only they stood on", async () => {
      await queuedWith(
        { parties: ["PO", "PSL", "Polska 2050"] },
        { party: "PO" },
      );
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        committee: "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI",
      });

      expect((await drain()).published).toEqual(["kowalska"]);

      expect(read("nodes/kowalska")!.parties).toEqual(["PO"]);
    });

    it("leave the parties of a joint list she stood on", async () => {
      await queuedWith(
        { parties: ["PSL", "Polska 2050"] },
        { committee: "KKW TRZECIA DROGA PSL-PL2050 SZYMONA HOŁOWNI" },
      );
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        party: "PSL",
      });

      expect((await drain()).published).toEqual(["kowalska"]);

      expect(read("nodes/kowalska")!.parties).toEqual(["PSL", "Polska 2050"]);
    });

    it("leave „Inne” where their party was the page's only one", async () => {
      await queuedWith({ parties: ["PiS"] });
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        member_parties: ["PiS"],
      });

      await drain();

      expect(read("nodes/kowalska")!.parties).toEqual(["Inne"]);
    });

    it("leave a party a run of hers names too", async () => {
      await queuedWith({ parties: ["PiS"] }, { party: "PiS" });
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        party: "PiS",
      });

      await drain();

      const page = read("nodes/kowalska")!;
      expect(page.parties).toEqual(["PiS"]);
      expect((page.revision_id as { path: string }).path).toBe(
        "revisions/rev-kowalska",
      );
    });

    it("leave her the party of her own run, which the import left out while it clashed", async () => {
      await queuedWith({ parties: [] }, { party: "PO" });
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });

      await drain();

      const page = read("nodes/kowalska")!;
      expect(page.parties).toEqual(["PO"]);
      expect(read((page.revision_id as { path: string }).path)).toMatchObject({
        data: { parties: ["PO"] },
        status: "approved",
        update_user: DECLARATION_ACTOR,
        update_automatic: true,
      });
    });

    it("let a lone „Inne” give way to the party of her own run", async () => {
      // „Inne” from a run in a third place, in a year she did not stand in,
      // which clashes with nothing and so stays on the page.
      await queuedWith({ parties: ["Inne"] }, { party: "PO" });
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
      candidacy("kowalska-namesake-2006", "kowalska", {
        target: "teryt1465",
        start_date: "2006-01-01",
        party: "Inne",
      });

      await drain();

      expect(read("edges/kowalska-namesake-2006")!.deleted).toBeUndefined();
      expect(read("nodes/kowalska")!.parties).toEqual(["PO"]);
    });

    it("are what a held page is asked for again", async () => {
      await queued();
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });

      await expect(namesakeRunsOnPage(firestore, "kowalska")).resolves.toEqual([
        "kowalska-namesake",
      ]);
      // Nothing written: the question only reads.
      expect(read("edges/kowalska-namesake")!.deleted).toBeUndefined();

      candidacy("kowalska-namesake-2", "kowalska", {
        target: "teryt1465",
        position: "Rada miasta",
        start_date: "2018-01-01",
      });
      candidacy("kowalska-namesake-3", "kowalska", {
        target: "teryt0401",
        start_date: "2018-01-01",
      });
      // A 2018 clash with no side in Strzelin: nothing settles it.
      await expect(namesakeRunsOnPage(firestore, "kowalska")).resolves.toBe(
        null,
      );
    });

    it("are none on a page whose clash is gone, and not asked of a public one", async () => {
      await queued();
      await expect(namesakeRunsOnPage(firestore, "kowalska")).resolves.toEqual(
        [],
      );
      put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
      await expect(namesakeRunsOnPage(firestore, "kowalska")).resolves.toBe(
        null,
      );
    });

    it("leave a party list a person set", async () => {
      await queuedWith({ parties: ["PiS"], partiesSource: "manual" });
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        party: "PiS",
      });

      expect((await drain()).published).toEqual(["kowalska"]);

      expect(read("edges/kowalska-namesake")!.deleted).toBe(true);
      expect(read("nodes/kowalska")!.parties).toEqual(["PiS"]);
    });

    it("take his runs of other years in those places with them", async () => {
      await queuedWith({ parties: ["PO", "PiS", "PSL"] }, { party: "PO" });
      candidacy("kowalska-namesake", "kowalska", {
        target: "teryt0401",
        party: "PSL",
      });
      // His in 2018 too, in the same powiat, when she stood nowhere: no
      // clash, and the page's only PiS.
      candidacy("kowalska-namesake-2018", "kowalska", {
        target: "teryt0401",
        start_date: "2018-01-01",
        party: "PiS",
      });

      expect((await drain()).published).toEqual(["kowalska"]);

      for (const id of ["kowalska-namesake", "kowalska-namesake-2018"]) {
        expect(read(`edges/${id}`)).toMatchObject({
          published: false,
          deleted: true,
          delete_reason: REASON,
        });
      }
      expect(read("nodes/kowalska")!.parties).toEqual(["PO"]);
      expect(read("declarationPublications/kowalska")).toMatchObject({
        edges: { removed: ["kowalska-namesake", "kowalska-namesake-2018"] },
      });
    });

    it("are asked for with his runs of other years there", async () => {
      await queued();
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
      candidacy("kowalska-namesake-2018", "kowalska", {
        target: "teryt0401",
        start_date: "2018-01-01",
      });

      await expect(namesakeRunsOnPage(firestore, "kowalska")).resolves.toEqual([
        "kowalska-namesake",
        "kowalska-namesake-2018",
      ]);
    });

    it("leave his run of another year a person vouched for, and its party", async () => {
      await queuedWith({ parties: ["PO", "PiS"] }, { party: "PO" });
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
      candidacy("kowalska-namesake-2018", "kowalska", {
        target: "teryt0401",
        start_date: "2018-01-01",
        party: "PiS",
      });
      put("revisions/rev-kowalska-namesake-2018", {
        ...read("revisions/rev-kowalska-namesake-2018")!,
        status: "approved",
        review_user: "admin-uid",
      });

      expect((await drain()).published).toEqual(["kowalska"]);

      expect(read("edges/kowalska-namesake")!.deleted).toBe(true);
      expect(read("edges/kowalska-namesake-2018")!.deleted).toBeUndefined();
      expect(read("nodes/kowalska")!.parties).toEqual(["PO", "PiS"]);
    });

    it("leave a run in a place holding his as well as other people's", async () => {
      await queued();
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
      // The sejmik of kujawsko-pomorskie, whose powiat aleksandrowski is his.
      candidacy("kowalska-sejmik-2018", "kowalska", {
        target: "teryt04",
        position: "Sejmik",
        start_date: "2018-01-01",
      });

      expect((await drain()).published).toEqual(["kowalska"]);

      expect(read("edges/kowalska-namesake")!.deleted).toBe(true);
      expect(read("edges/kowalska-sejmik-2018")!.deleted).toBeUndefined();
    });
  });

  describe("the paid public post it needs on the page", () => {
    /** Her page, queued, with her board seat replaced by `fields`. */
    async function withJob(fields: Data, company: Data = {}) {
      await queued();
      put("nodes/wodociagi", { ...read("nodes/wodociagi")!, ...company });
      put("edges/kowalska-job", { ...read("edges/kowalska-job")!, ...fields });
    }

    it("counts a post that has ended", async () => {
      await withJob({ start_date: "2015-01-01", end_date: "2019-12-31" });

      const result = await drain();

      expect(result.published).toEqual(["kowalska"]);
    });

    it("counts a post with no dates on record", async () => {
      await withJob({ start_date: null });

      const result = await drain();

      expect(result.published).toEqual(["kowalska"]);
    });

    it("counts a job at a place supervised by an unpaid organ", async () => {
      // The hospital's salaried kierownik, not a seat on its rada społeczna:
      // the organ is unpaid, the role is not a seat on it.
      await withJob({ name: "Zarząd" }, { supervisoryBody: "rada-spoleczna" });

      const result = await drain();

      expect(result.published).toEqual(["kowalska"]);
    });

    it("counts a post at a public company the site has not published", async () => {
      await queued();
      // Her only public post is at a company still in draft: the page goes
      // up, and the relation waits for the company's page.
      put("edges/kowalska-job", {
        ...read("edges/kowalska-job")!,
        deleted: true,
      });
      job("kowalska-draft-job", "kowalska", "draftco");

      const result = await drain();

      expect(result.published).toEqual(["kowalska"]);
      expect(read("edges/kowalska-draft-job")!.published).toBe(false);
      expect(read("declarationPublications/kowalska")).toMatchObject({
        edges: {
          published: ["kowalska-run"],
          held: [{ id: "kowalska-draft-job", reason: "company_draft" }],
        },
      });
    });

    it("does not hold a page that is public already", async () => {
      // A pass cut short after the page went up finishes its relations; the
      // rule is about publishing a draft, and the page is not one.
      await queued();
      put("nodes/wodociagi", { ...read("nodes/wodociagi")!, isPublic: false });
      await drain();
      expect(read("declarationPublications/kowalska")).toMatchObject({
        status: "held",
        reason: "no_public_post",
      });

      // Somebody publishes her by hand, and the automation meets her again.
      put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
      put("declarationPublications/kowalska", {
        ...read("declarationPublications/kowalska")!,
        status: "queued",
      });

      const result = await drain(3, LATER);

      expect(result.held).toEqual([]);
      expect(result.confirmed).toEqual(["kowalska"]);
    });
  });

  describe("her jobs, by where her birth date came from", () => {
    /** Her page linking register entry 123, as the import's revision does. */
    async function linked(link = "https://rejestr.io/osoby/123") {
      await queued();
      put("nodes/kowalska", { ...read("nodes/kowalska")!, rejestrIo: link });
      const own = read("revisions/rev-kowalska")!;
      put("revisions/rev-kowalska", {
        ...own,
        data: { ...(own.data as Data), rejestrIo: link },
      });
    }

    /** An older revision that carried the date first. */
    function first(fields: Data, data: Data = {}) {
      put("revisions/first", {
        ...revision("kowalska", "nodes", {
          type: "person",
          name: "Anna Kowalska",
          birthDate: BORN,
          rejestrIo: "https://rejestr.io/osoby/123",
          ...data,
        }),
        status: "approved",
        review_user: "pipeline-people-import",
        update_time: "2026-09-01T02:00:00.000Z",
        ...fields,
      });
    }

    it("publishes them where it came with the entry, however the link is spelled", async () => {
      await linked("https://rejestr.io/osoby/123/anna-kowalska");
      first({});

      const result = await drain();

      expect(result.published).toEqual(["kowalska"]);
      expect(read("edges/kowalska-job")!.published).toBe(true);
    });

    it("holds them where a person typed it", async () => {
      await linked();
      first({
        update_user: "editor-uid",
        update_automatic: false,
        review_user: "admin-uid",
      });

      const result = await drain();

      // The page and the candidacy the declaration is about go up.
      expect(result.published).toEqual(["kowalska"]);
      expect(read("edges/kowalska-run")!.published).toBe(true);
      expect(read("edges/kowalska-job")!.published).toBe(false);
      expect(read("declarationPublications/kowalska")).toMatchObject({
        edges: {
          published: ["kowalska-run"],
          held: [{ id: "kowalska-job", reason: "date_not_from_entry" }],
        },
      });
    });

    it("holds them where it came with another entry", async () => {
      await linked();
      first({}, { rejestrIo: "https://rejestr.io/osoby/999" });

      await drain();

      expect(read("edges/kowalska-job")!.published).toBe(false);
      expect(read("declarationPublications/kowalska")).toMatchObject({
        edges: {
          held: [{ id: "kowalska-job", reason: "date_not_from_entry" }],
        },
      });
    });

    it("holds them still once a migration has rejected that revision", async () => {
      await linked();
      first(
        {
          status: "rejected",
          review_user: "migration:reject-superseded-revision-snapshots",
        },
        { rejestrIo: "https://rejestr.io/osoby/999" },
      );

      await drain();

      expect(read("edges/kowalska-job")!.published).toBe(false);
      expect(read("declarationPublications/kowalska")).toMatchObject({
        edges: {
          held: [{ id: "kowalska-job", reason: "date_not_from_entry" }],
        },
      });
    });
  });

  it("publishes a page this automation approved before a pass was cut short", async () => {
    await queued();
    put("revisions/rev-kowalska", {
      ...read("revisions/rev-kowalska")!,
      status: "approved",
      review_user: DECLARATION_ACTOR,
    });
    put("nodes/kowalska", {
      ...read("nodes/kowalska")!,
      revision_id: new FakeDocRef("revisions", "rev-kowalska"),
    });

    const result = await drain();

    expect(result.published).toEqual(["kowalska"]);
    expect(read("nodes/kowalska")!.published).toBe(true);
  });

  it("only links a page somebody published while it waited, and gives the slot back", async () => {
    await queued();
    put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
    put("audit/by-admin", {
      action: "publish",
      collection: "nodes",
      target_id: "kowalska",
      user: "admin-uid",
      at: "2026-10-29T11:00:00.000Z",
    });

    const result = await drain();

    expect(result.confirmed).toEqual(["kowalska"]);
    expect(read("edges/kowalska-run")!.published).toBe(false);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "confirmed",
    });
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 0,
    });
  });
});

describe("the daily limit", () => {
  it("publishes oldest first and stops at the limit", async () => {
    await queued("kowalska");
    await queued("nowak");
    // Queued first, so published first.
    put("declarationPublications/nowak", {
      ...read("declarationPublications/nowak")!,
      queuedAt: FakeTimestamp.fromDate(new Date("2026-10-28T12:00:00Z")),
    });

    const result = await drain(1);

    expect(result).toMatchObject({ published: ["nowak"], capReached: true });
    expect(read("declarationPublications/kowalska")!.status).toBe("queued");
    expect(read("nodes/kowalska")!.published).toBe(false);
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 1,
    });

    // The next day has slots again.
    const tomorrow = await drain(1, new Date("2026-10-30T12:00:00Z"));
    expect(tomorrow.published).toEqual(["kowalska"]);
  });

  it("publishes nothing at a limit of 0", async () => {
    await queued();
    const before = state();

    const result = await drain(0);

    expect(result).toMatchObject({ skipped: "off", published: [] });
    expect(state()).toBe(before);
  });

  it("gives a held page's slot to the next one in line", async () => {
    await queued("kowalska");
    await queued("nowak");
    put("nodes/kowalska", {
      ...read("nodes/kowalska")!,
      needs_split: { reason: "dwie osoby", at: "", user: "admin" },
    });
    put("declarationPublications/kowalska", {
      ...read("declarationPublications/kowalska")!,
      queuedAt: FakeTimestamp.fromDate(new Date("2026-10-28T12:00:00Z")),
    });

    const result = await drain(1);

    expect(result.held).toEqual([
      { personId: "kowalska", reason: "needs_split" },
    ]);
    expect(result.published).toEqual(["nowak"]);
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 1,
    });
  });

  it("publishes nothing while a people import is running", async () => {
    await queued();
    importRunning.mockResolvedValue(true);
    const before = state();

    const result = await drain();

    expect(result).toMatchObject({ skipped: "import", published: [] });
    expect(importRunning).toHaveBeenCalledWith(NOON);
    expect(state()).toBe(before);
  });

  it("publishes nothing when it cannot tell whether one is running", async () => {
    await queued();
    importRunning.mockRejectedValue(new Error("PERMISSION_DENIED"));
    vi.spyOn(console, "error").mockImplementationOnce(() => {});

    const result = await drain();

    expect(result).toMatchObject({ skipped: "import", published: [] });
    expect(read("nodes/kowalska")!.published).toBe(false);
  });

  it("publishes nothing while the people import may be running", async () => {
    await queued();
    const before = state();

    // 01:00 and 06:59 in Warsaw are in the window.
    for (const now of ["2026-10-29T00:00:00Z", "2026-10-29T05:59:00Z"]) {
      const result = await drain(3, new Date(now));
      expect(result.skipped).toBe("night");
    }
    expect(state()).toBe(before);

    // 07:00 is not.
    const morning = await drain(3, new Date("2026-10-29T06:00:00Z"));
    expect(morning.published).toEqual(["kowalska"]);
  });
});

describe("a pass that was cut short", () => {
  /** Claimed at `claimedAt` by a pass that never finished, its slot taken. */
  async function stuck(claimedAt: Date) {
    await queued();
    put("declarationPublications/kowalska", {
      ...read("declarationPublications/kowalska")!,
      status: "publishing",
      claimedAt: FakeTimestamp.fromDate(claimedAt),
      day: DAY,
    });
    put(`declarationPublishLimits/${DAY}`, { day: DAY, count: 1 });
  }

  it("is taken up again under the slot it holds", async () => {
    await stuck(new Date(NOON.getTime() - STUCK_PUBLISHING_MS - 60_000));

    const result = await drain(1);

    expect(result.published).toEqual(["kowalska"]);
    expect(read("declarationPublications/kowalska")!.status).toBe("published");
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 1,
    });
  });

  it("is left alone while it may still be running", async () => {
    await stuck(new Date(NOON.getTime() - 5 * 60_000));

    const result = await drain(3);

    expect(result.published).toEqual([]);
    expect(read("declarationPublications/kowalska")!.status).toBe("publishing");
  });

  it("finishes the relations of a page it had put up already", async () => {
    await stuck(new Date(NOON.getTime() - STUCK_PUBLISHING_MS - 60_000));
    put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
    put("audit/ours", {
      action: "publish",
      collection: "nodes",
      target_id: "kowalska",
      user: DECLARATION_ACTOR,
      at: "2026-10-29T11:40:00.000Z",
    });

    const result = await drain(1);

    expect(result.published).toEqual(["kowalska"]);
    expect(read("edges/kowalska-run")!.published).toBe(true);
    expect(read("edges/kowalska-job")!.published).toBe(true);
  });

  it("leaves off a candidacy that stands in two places since the page went up", async () => {
    await stuck(LONG_AGO);
    upHere();
    candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });

    const result = await drain(1);

    expect(result.published).toEqual(["kowalska"]);
    expect(read("edges/kowalska-run")!.published).toBe(false);
    expect(read("edges/kowalska-job")!.published).toBe(true);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      edges: {
        published: ["kowalska-job"],
        held: [{ id: "kowalska-run", reason: "two_places" }],
      },
    });
  });

  it("keeps the slot of a page it put up that was marked as two people since", async () => {
    await stuck(LONG_AGO);
    upHere();
    put("nodes/kowalska", {
      ...read("nodes/kowalska")!,
      needs_split: { reason: "dwie osoby", at: "", user: "admin" },
    });
    await queued("nowak");

    const result = await drain(1);

    // The page is up, so it went up under the day's one slot; nothing more
    // goes up with it, and the next page waits for tomorrow.
    expect(result).toMatchObject({
      published: ["kowalska"],
      held: [],
      capReached: true,
    });
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "published",
      edges: {
        published: [],
        held: [
          { id: "kowalska-run", reason: "needs_split" },
          { id: "kowalska-job", reason: "needs_split" },
        ],
      },
    });
    expect(read("edges/kowalska-run")!.published).toBe(false);
    expect(read("declarationPublications/nowak")!.status).toBe("queued");
    expect(read("nodes/nowak")!.published).toBe(false);
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 1,
    });
  });

  it("finishes a page it put up even at a limit of 0", async () => {
    await stuck(LONG_AGO);
    upHere();

    const result = await drain(0);

    expect(result).toMatchObject({ skipped: "off", published: ["kowalska"] });
    expect(read("edges/kowalska-run")!.published).toBe(true);
    expect(read("edges/kowalska-job")!.published).toBe(true);
    expect(read("declarationPublications/kowalska")!.status).toBe("published");
  });

  it("leaves one it had not put up yet at a limit of 0", async () => {
    await stuck(LONG_AGO);
    const before = state();

    const result = await drain(0);

    expect(result).toMatchObject({ skipped: "off", published: [] });
    expect(state()).toBe(before);
  });

  it("gives no slot back once another pass has taken the page up", async () => {
    await stuck(LONG_AGO);
    put("nodes/kowalska", {
      ...read("nodes/kowalska")!,
      needs_split: { reason: "dwie osoby", at: "", user: "admin" },
    });
    // While this pass reads the page, a second one takes it up again.
    const getAll = db.getAll;
    db.getAll = async (...refs: FakeDocRef[]) => {
      db.getAll = getAll;
      put("declarationPublications/kowalska", {
        ...read("declarationPublications/kowalska")!,
        claimedAt: FakeTimestamp.fromDate(new Date(NOON.getTime() + 1_000)),
      });
      return getAll(...refs);
    };

    const result = await drain(1);

    expect(result.held).toEqual([
      { personId: "kowalska", reason: "needs_split" },
    ]);
    // The second pass's to finish: its record and its slot stay as they are.
    expect(read("declarationPublications/kowalska")!.status).toBe("publishing");
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 1,
    });
  });

  it("holds a page a second page with its date came to in the meantime", async () => {
    await stuck(LONG_AGO);
    person("kowalska-2");
    extract("crop-b", { personIds: ["kowalska", "kowalska-2"] });
    await matchPages(firestore, "crop-b", NOON);
    // Left for the pass that holds the slot, to hold the page and give the
    // slot back.
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "publishing",
      reason: "two_pages",
    });
    expect(read("declarationPublications/kowalska-2")).toMatchObject({
      status: "held",
      reason: "two_pages",
    });

    const result = await drain(1);

    expect(result.held).toEqual([
      { personId: "kowalska", reason: "two_pages" },
    ]);
    expect(read("nodes/kowalska")!.published).toBe(false);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "held",
      reason: "two_pages",
    });
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 0,
    });
  });

  it("leaves off a candidacy a reviewer rejected after the page went up", async () => {
    await stuck(new Date(NOON.getTime() - STUCK_PUBLISHING_MS - 60_000));
    put("nodes/kowalska", { ...read("nodes/kowalska")!, published: true });
    put("audit/ours", {
      action: "publish",
      collection: "nodes",
      target_id: "kowalska",
      user: DECLARATION_ACTOR,
      at: "2026-10-29T11:40:00.000Z",
    });
    put("revisions/rev-kowalska-run", {
      ...read("revisions/rev-kowalska-run")!,
      status: "rejected",
    });

    const result = await drain(1);

    expect(result.published).toEqual(["kowalska"]);
    expect(read("edges/kowalska-run")!.published).toBe(false);
    expect(read("revisions/rev-kowalska-run")!.status).toBe("rejected");
    expect(read("edges/kowalska-job")!.published).toBe(true);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      edges: {
        published: ["kowalska-job"],
        held: [{ id: "kowalska-run", reason: "rejected" }],
      },
    });
  });
});

// The overview's button publishes past the automatic limit, also while the
// automatic publication is off: publishing from the queue is an admin's
// decision. Through the same checks, outside the import's way, and in none
// of the automation's places of the day.
describe("an admin's press of „Opublikuj z kolejki”", () => {
  const needsSplit = (id: string) =>
    put(`nodes/${id}`, {
      ...read(`nodes/${id}`)!,
      needs_split: { reason: "dwie osoby", at: "", user: "admin" },
    });

  it("publishes the queue at a limit of 0, in the admin's name and in no place of the day", async () => {
    await queued();

    const result = await press(0);

    expect(result).toMatchObject({
      skipped: null,
      published: ["kowalska"],
      held: [],
      capReached: false,
      waiting: 0,
    });
    expect(read("nodes/kowalska")!.published).toBe(true);
    expect(read("edges/kowalska-run")!.published).toBe(true);
    expect(read("edges/kowalska-job")!.published).toBe(true);
    const record = read("declarationPublications/kowalska")!;
    expect(record).toMatchObject({
      status: "published",
      pressedBy: ADMIN,
      // So her page never says the site published it on its own.
      autoPublished: false,
    });
    // No place of the day was taken: none is counted, none is named.
    expect(record.day).toBeUndefined();
    expect(read(`declarationPublishLimits/${DAY}`)).toBeUndefined();
    // The checks and the writes are still the automation's, which is what a
    // later pass recognises as its own to finish or put back. The admin is
    // named beside it: the activity counts the publication as theirs.
    expect(pagePublications()).toEqual([
      { user: DECLARATION_ACTOR, pressedBy: ADMIN },
    ]);
  });

  it("goes past a limit already reached and leaves the automation's count as it was", async () => {
    await queued("kowalska");
    await queued("nowak");
    put(`declarationPublishLimits/${DAY}`, { day: DAY, count: 2 });
    expect(await drain(2)).toMatchObject({ published: [], capReached: true });

    const result = await press(2);

    expect(result).toMatchObject({
      published: ["kowalska", "nowak"],
      capReached: false,
      waiting: 0,
    });
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 2,
    });
  });

  it("publishes nobody inside the people import's night window", async () => {
    await queued();
    const before = state();

    for (const now of ["2026-10-29T00:00:00Z", "2026-10-29T05:59:00Z"]) {
      expect(await press(0, new Date(now))).toMatchObject({
        skipped: "night",
        published: [],
        waiting: 1,
      });
    }
    expect(state()).toBe(before);
  });

  it("publishes nobody while a people import runs, or when it cannot tell", async () => {
    await queued();
    const before = state();

    importRunning.mockResolvedValue(true);
    expect(await press()).toMatchObject({
      skipped: "import",
      published: [],
      waiting: 1,
    });
    expect(importRunning).toHaveBeenCalledWith(NOON);

    importRunning.mockRejectedValue(new Error("PERMISSION_DENIED"));
    vi.spyOn(console, "error").mockImplementationOnce(() => {});
    expect(await press()).toMatchObject({ skipped: "import", published: [] });
    expect(state()).toBe(before);
  });

  it("holds a page a check stops, and has no place of the day to give back", async () => {
    await queued("kowalska");
    await queued("nowak");
    needsSplit("kowalska");
    // The automation's one place today, taken by a page of its own.
    put(`declarationPublishLimits/${DAY}`, { day: DAY, count: 1 });

    const result = await press(1);

    expect(result.held).toEqual([
      { personId: "kowalska", reason: "needs_split" },
    ]);
    expect(result.published).toEqual(["nowak"]);
    expect(read("nodes/kowalska")!.published).toBe(false);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "held",
      reason: "needs_split",
      pressedBy: ADMIN,
    });
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 1,
    });
  });

  it("takes up only the queue: a held page stays for somebody to decide", async () => {
    kowalska();
    person("kowalska-2");
    extract("kowalska-crop", { personIds: ["kowalska", "kowalska-2"] });
    await matchPages(firestore, "kowalska-crop", NOON);
    const before = state();

    expect(await press()).toMatchObject({
      published: [],
      held: [],
      waiting: 0,
    });
    expect(state()).toBe(before);
  });

  it("takes up a batch at most, and says how many still wait", async () => {
    for (const id of ["a", "b", "c"]) await queued(id);

    const result = await press(0, NOON, { maxPages: 2 });

    expect(result).toMatchObject({ published: ["a", "b"], waiting: 1 });
    expect(read("declarationPublications/c")!.status).toBe("queued");
  });

  describe("cut short", () => {
    /** Her page taken up by a press whose request died. */
    async function pressedAndStuck() {
      await queued();
      put("declarationPublications/kowalska", {
        ...read("declarationPublications/kowalska")!,
        status: "publishing",
        claimedAt: FakeTimestamp.fromDate(LONG_AGO),
        pressedBy: ADMIN,
      });
      // The automation's one place today is another page's.
      put(`declarationPublishLimits/${DAY}`, { day: DAY, count: 1 });
    }

    it("is finished as the admin's by the automation's next pass, in no place", async () => {
      await pressedAndStuck();

      const result = await drain(1);

      expect(result.published).toEqual(["kowalska"]);
      const record = read("declarationPublications/kowalska")!;
      expect(record).toMatchObject({
        status: "published",
        pressedBy: ADMIN,
        autoPublished: false,
      });
      expect(record.day).toBeUndefined();
      expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
        count: 1,
      });
      expect(pagePublications()).toEqual([
        { user: DECLARATION_ACTOR, pressedBy: ADMIN },
      ]);
    });

    it("gives no place back when it is held on the second try", async () => {
      await pressedAndStuck();
      needsSplit("kowalska");

      const result = await drain(1);

      expect(result.held).toEqual([
        { personId: "kowalska", reason: "needs_split" },
      ]);
      expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
        count: 1,
      });
    });
  });

  it("is forgotten when the automation itself claims a page queued again", async () => {
    await queued();
    // Pressed for once and found public by then; a draft again since, and
    // queued anew with the press still on its record.
    put("declarationPublications/kowalska", {
      ...read("declarationPublications/kowalska")!,
      pressedBy: ADMIN,
    });

    expect((await drain(3)).published).toEqual(["kowalska"]);

    const record = read("declarationPublications/kowalska")!;
    expect(record).toMatchObject({ autoPublished: true, day: DAY });
    expect(record.pressedBy).toBeUndefined();
    expect(pagePublications()).toEqual([
      { user: DECLARATION_ACTOR, pressedBy: undefined },
    ]);
  });

  it("forgets the place of the day an earlier claim left on a page queued again", async () => {
    await queued();
    put("declarationPublications/kowalska", {
      ...read("declarationPublications/kowalska")!,
      day: "2026-10-20",
    });

    expect((await press()).published).toEqual(["kowalska"]);

    expect(read("declarationPublications/kowalska")!.day).toBeUndefined();
  });
});

describe("sweepDeclarations", () => {
  it("compares the settled crops nothing has compared, and publishes", async () => {
    kowalska();

    const result = await sweepDeclarations(firestore, NOON, 1);

    expect(result).toMatchObject({ checked: 1, changed: 1 });
    expect(result.drain.published).toEqual(["kowalska"]);
  });

  it("compares again a crop whose page has a birth date since", async () => {
    kowalska();
    put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: "" });
    await matchPages(firestore, "kowalska-crop", NOON);
    // The nightly import brings the date.
    put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: BORN });

    const result = await sweepDeclarations(
      firestore,
      new Date("2026-10-30T12:00:00Z"),
      0,
    );

    expect(result.changed).toBe(1);
    expect(read("declarationExtracts/kowalska-crop")!.pageMatch).toBe("same");
    expect(read("declarationPublications/kowalska")!.status).toBe("queued");
  });

  it("holds both pages once the second one the crop names gains the date", async () => {
    kowalska();
    person("kowalska-2", {}, { birthDate: "" });
    put("declarationExtracts/kowalska-crop", {
      ...read("declarationExtracts/kowalska-crop")!,
      personIds: ["kowalska", "kowalska-2"],
    });
    await matchPages(firestore, "kowalska-crop", NOON);
    expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
      pageMatch: "same",
      pageRecheck: true,
    });
    put("nodes/kowalska-2", { ...read("nodes/kowalska-2")!, birthDate: BORN });

    const result = await sweepDeclarations(firestore, LATER, 3);

    expect(result).toMatchObject({ checked: 1, changed: 1 });
    expect(result.drain.published).toEqual([]);
    // For the people count to move.
    expect(result.touched).toEqual(["kowalska", "kowalska-2"]);
    for (const id of ["kowalska", "kowalska-2"]) {
      expect(read(`declarationPublications/${id}`)).toMatchObject({
        status: "held",
        reason: "two_pages",
      });
    }
    expect(read("declarationExtracts/kowalska-crop")!.pageRecheck).toBe(false);
  });

  it("queues a page once its other birth date is corrected to the reading", async () => {
    kowalska();
    put("nodes/kowalska", {
      ...read("nodes/kowalska")!,
      birthDate: "1980-01-02",
    });
    await matchPages(firestore, "kowalska-crop", NOON);
    expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
      pageMatch: "different",
      pageRecheck: true,
    });
    put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: BORN });

    const result = await sweepDeclarations(firestore, LATER, 0);

    expect(result.changed).toBe(1);
    expect(read("declarationPublications/kowalska")!.status).toBe("queued");
  });

  it("sends a crop still without a date to the back of the line", async () => {
    kowalska();
    put("nodes/kowalska", { ...read("nodes/kowalska")!, birthDate: "" });
    await matchPages(firestore, "kowalska-crop", NOON);
    const later = new Date("2026-10-30T12:00:00Z");

    const result = await sweepDeclarations(firestore, later, 0);

    expect(result).toMatchObject({ checked: 1, changed: 0 });
    expect(
      (
        read("declarationExtracts/kowalska-crop")!.pageCheckedAt as {
          millis: number;
        }
      ).millis,
    ).toBe(later.getTime());
  });
});

describe("the readers' queue after a reading", () => {
  /** Another declaration of hers, cut and waiting for readers. */
  function open(id: string, fields: Data = {}) {
    put(`declarationExtracts/${id}`, {
      status: "open",
      priority: 0,
      answerCount: 0,
      rand: 0.5,
      personIds: ["kowalska"],
      units: [UNIT],
      ...fields,
    });
  }
  const priorityOf = (id: string) =>
    read(`declarationExtracts/${id}`)?.priority;

  it("sends her other crops to the last tier once a reading reaches her, and leaves another person's", async () => {
    kowalska();
    open("hers-2022");
    open("hers-2021", { priority: 0.5, machine: { birthDate: "1981-02-03" } });
    // A council's file that names Jan Nowak too, who has no reading yet and
    // no paid post on his draft.
    person("nowak", {}, { name: "Jan Nowak" });
    open("theirs", { personIds: ["kowalska", "nowak"] });

    await matchAndDrain(firestore, ["kowalska-crop"], NOON, 0);

    expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
      pageMatch: "same",
    });
    expect(priorityOf("hers-2022")).toBe(4);
    expect(priorityOf("hers-2021")).toBe(4);
    expect(priorityOf("theirs")).toBe(2);

    // Nothing left to move.
    const before = writes;
    expect(await requeueCrops(firestore, ["kowalska", "nowak"])).toBe(0);
    expect(writes).toBe(before);
  });

  it("sends a crop of two people last once both have a reading", async () => {
    kowalska();
    person("nowak", {}, { name: "Jan Nowak" });
    // His own declaration, read and compared some time ago.
    extract("nowak-crop", {
      personIds: ["nowak"],
      pageMatch: "same",
      pageOutcomes: { nowak: "queued" },
    });
    open("theirs", { personIds: ["kowalska", "nowak"] });

    await matchAndDrain(firestore, ["kowalska-crop"], NOON, 0);

    expect(priorityOf("theirs")).toBe(4);
  });

  it("counts a reading of another day as reaching her too", async () => {
    kowalska();
    extract("kowalska-crop", {
      agreed: { value: "1980-01-01", kind: "date", by: "readers", readers: 2 },
    });
    open("hers-2022");

    await matchAndDrain(firestore, ["kowalska-crop"], NOON, 0);

    expect(read("declarationExtracts/kowalska-crop")).toMatchObject({
      pageMatch: "different",
    });
    expect(priorityOf("hers-2022")).toBe(4);
  });

  it("moves them when the sweep compares the reading", async () => {
    kowalska();
    open("hers-2022");

    await sweepDeclarations(firestore, NOON, 0);

    expect(priorityOf("hers-2022")).toBe(4);
  });

  it("brings them back when an admin takes her only reading back", async () => {
    kowalska();
    extract("kowalska-crop", {
      agreed: { value: "1980-01-01", kind: "date", by: "readers", readers: 2 },
    });
    open("hers-2022");
    open("hers-2021", { machine: { birthDate: "1981-02-03" } });
    await matchAndDrain(firestore, ["kowalska-crop"], NOON, 0);
    expect(priorityOf("hers-2022")).toBe(4);

    await decideExtract(firestore, {
      extractId: "kowalska-crop",
      uid: ADMIN,
      decision: { verdict: "withdraw" },
      now: LATER,
    });
    await requeueCropPeople(firestore, "kowalska-crop");

    // A dated draft with a paid post; the job read another day off the
    // other crop, so it goes half a tier back.
    expect(priorityOf("hers-2022")).toBe(0);
    expect(priorityOf("hers-2021")).toBe(0.5);
  });

  it("never fails what moved it", async () => {
    kowalska();
    open("hers-2022");
    const failing = {
      ...db,
      batch: () => ({
        update: () => {},
        commit: async () => {
          throw new Error("UNAVAILABLE");
        },
      }),
    };
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    await expect(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      matchAndDrain(failing as any, ["kowalska-crop"], NOON, 0),
    ).resolves.toMatchObject({ matched: [{ pageMatch: "same" }] });
    expect(priorityOf("hers-2022")).toBe(0);
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe("a publication a stale write undid", () => {
  /** Published by a pass, or at an admin's press, then written back whole by
   * an import request that had read the page before it: what it learned, in
   * a revision of its own, with the visibility and the approval the page had
   * then. */
  async function reverted(pressed = false) {
    await queued();
    // The pass dates the revisions it writes by the clock, which reads NOON
    // as its `now` does: before the import's below, as in production.
    vi.useFakeTimers({ now: NOON, toFake: ["Date"] });
    try {
      await (pressed ? press() : drain());
    } finally {
      vi.useRealTimers();
    }
    expect(read("nodes/kowalska")!.published).toBe(true);
    const data = {
      type: "person",
      name: "Anna Kowalska",
      birthDate: BORN,
      wikipedia: "https://pl.wikipedia.org/wiki/Anna_Kowalska",
    };
    put("revisions/rev-kowalska-2", {
      ...revision("kowalska", "nodes", data),
      update_time: "2026-10-29T12:00:05.000Z",
    });
    put("nodes/kowalska", { ...data, published: false });
  }

  it("puts the page back up, under the slot it went up under", async () => {
    await reverted();

    const result = await sweepDeclarations(firestore, LATER, 3);

    expect(result.reverted).toEqual({ restored: ["kowalska"], held: [] });
    expect(result.touched).toEqual(["kowalska"]);
    const page = read("nodes/kowalska")!;
    expect(page.published).toBe(true);
    // The import's revision, approved on the way back up, then „Inne” over
    // it again: the stale write took that off with the rest.
    expect(read("revisions/rev-kowalska-2")!.status).toBe("approved");
    expect(page.parties).toEqual(["Inne"]);
    expect(read((page.revision_id as { path: string }).path)).toMatchObject({
      data: {
        wikipedia: "https://pl.wikipedia.org/wiki/Anna_Kowalska",
        parties: ["Inne"],
      },
      status: "approved",
    });
    expect(read("edges/kowalska-run")!.published).toBe(true);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "published",
      revertedAt: FakeTimestamp.fromDate(LATER),
      // What the first pass put up stays on the record.
      edges: { published: ["kowalska-run", "kowalska-job"] },
    });
    expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
      count: 1,
    });
  });

  it("puts a page an admin pressed for back as its own repair, so the press counts once", async () => {
    await reverted(true);

    const result = await sweepDeclarations(firestore, LATER, 3);

    expect(result.reverted).toEqual({ restored: ["kowalska"], held: [] });
    expect(pagePublications()).toEqual([
      { user: DECLARATION_ACTOR, pressedBy: ADMIN },
      { user: DECLARATION_ACTOR, pressedBy: undefined },
    ]);
  });

  it("takes the relations down with a page it may not put back", async () => {
    await reverted();
    removalRequest();

    const result = await sweepDeclarations(firestore, LATER, 3);

    expect(result.reverted).toEqual({
      restored: [],
      held: [{ personId: "kowalska", reason: "pending_proposal" }],
    });
    expect(read("nodes/kowalska")!.published).toBe(false);
    expect(read("edges/kowalska-run")!.published).toBe(false);
    expect(read("edges/kowalska-job")!.published).toBe(false);
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "held",
      reason: "pending_proposal",
      revertedAt: FakeTimestamp.fromDate(LATER),
    });
  });

  it("waits while a people import is running", async () => {
    await reverted();
    importRunning.mockResolvedValue(true);

    const result = await sweepDeclarations(firestore, LATER, 3);

    expect(result.reverted).toEqual({ restored: [], held: [] });
    expect(read("nodes/kowalska")!.published).toBe(false);
  });

  it("leaves a page somebody took down", async () => {
    await queued();
    await drain();
    put("nodes/kowalska", { ...read("nodes/kowalska")!, published: false });
    put("audit/by-admin", {
      action: "unpublish",
      collection: "nodes",
      target_id: "kowalska",
      user: "admin-uid",
      at: "2099-01-01T00:00:00.000Z",
    });
    const before = state();

    const result = await sweepDeclarations(firestore, LATER, 3);

    expect(result.reverted).toEqual({ restored: [], held: [] });
    expect(state()).toBe(before);
  });
});

describe("what an admin does about a held page", () => {
  const edit = (path: string, fields: Data) =>
    put(path, { ...read(path)!, ...fields });
  const record = (id = "kowalska") => read(`declarationPublications/${id}`)!;
  const recheck = (id = "kowalska", now = NOON) =>
    recheckPublication(firestore, id, ADMIN, now);
  /** What a call threw, for the cases that must throw. */
  async function failure(call: Promise<unknown>) {
    try {
      await call;
    } catch (error) {
      return error as { statusCode?: number; message: string };
    }
    throw new Error("expected the call to throw");
  }

  /** Her page, held because nobody is paid for a public post on it. */
  async function heldForNoPost() {
    await queued();
    edit("nodes/wodociagi", { isPublic: false });
    await drain();
    expect(record()).toMatchObject({
      status: "held",
      reason: "no_public_post",
    });
  }

  /** Her page, held because another of her declarations reads another day. */
  async function heldForAnotherReading() {
    await queued();
    extract("kowalska-crop-2", {
      agreed: { value: "1981-02-03", kind: "date", by: "readers" },
      declarationYear: 2022,
    });
    await matchPages(firestore, "kowalska-crop-2", NOON);
    await drain();
    expect(record()).toMatchObject({
      status: "held",
      reason: "conflicting_reading",
    });
  }

  /** Her draft, held on a date an admin settled. */
  async function heldOnAnAdminsDate() {
    kowalska();
    edit("declarationExtracts/kowalska-crop", {
      agreed: { value: BORN, kind: "date", by: "admin" },
    });
    await matchPages(firestore, "kowalska-crop", NOON);
    expect(record()).toMatchObject({
      status: "held",
      reason: "admin_decision",
    });
  }

  describe("recheckPublication", () => {
    it("publishes a page once what held it is gone, in the admin's name and in no place of the day", async () => {
      await heldForNoPost();
      // Somebody established the owner.
      edit("nodes/wodociagi", { isPublic: true });

      await expect(recheck()).resolves.toEqual({ outcome: "published" });

      expect(read("nodes/kowalska")!.published).toBe(true);
      expect(read("edges/kowalska-run")!.published).toBe(true);
      expect(read("edges/kowalska-job")!.published).toBe(true);
      expect(record()).toMatchObject({
        status: "published",
        reason: null,
        pressedBy: ADMIN,
        autoPublished: false,
      });
      expect(record().day).toBeUndefined();
      expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
        count: 0,
      });
      expect(pagePublications()).toEqual([
        { user: DECLARATION_ACTOR, pressedBy: ADMIN },
      ]);
    });

    it("publishes past a limit of 0: asking is an admin's decision, like a press", async () => {
      await heldForNoPost();
      edit("nodes/wodociagi", { isPublic: true });
      put(`declarationPublishLimits/${DAY}`, { day: DAY, count: 99 });

      await expect(recheck()).resolves.toEqual({ outcome: "published" });

      expect(read(`declarationPublishLimits/${DAY}`)).toMatchObject({
        count: 99,
      });
    });

    it("holds the page again, for what stops it now", async () => {
      await heldForNoPost();
      edit("nodes/kowalska", {
        needs_split: { reason: "dwie osoby", at: "", user: "admin" },
      });

      await expect(recheck()).resolves.toEqual({
        outcome: "held",
        reason: "needs_split",
      });

      expect(read("nodes/kowalska")!.published).toBe(false);
      expect(record()).toMatchObject({
        status: "held",
        reason: "needs_split",
      });
    });

    it("says so when nothing has changed", async () => {
      await heldForNoPost();
      const reason = "no_public_post";

      await expect(recheck()).resolves.toEqual({ outcome: "held", reason });

      expect(record()).toMatchObject({ status: "held", reason });
      expect(read("edges/kowalska-run")!.published).toBe(false);
    });

    it("lets a page up once the crop that read another day is withdrawn", async () => {
      await heldForAnotherReading();
      await decideExtract(firestore, {
        extractId: "kowalska-crop-2",
        uid: ADMIN,
        decision: { verdict: "withdraw" },
        now: NOON,
      });

      await expect(recheck()).resolves.toEqual({ outcome: "published" });

      expect(read("nodes/kowalska")!.published).toBe(true);
    });

    it("settles a two-places hold from before the place could settle it", async () => {
      await queued();
      candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
      edit("declarationPublications/kowalska", {
        status: "held",
        reason: "two_places",
      });

      await expect(recheck()).resolves.toEqual({ outcome: "published" });

      expect(read("nodes/kowalska")!.published).toBe(true);
      expect(read("edges/kowalska-namesake")!.deleted).toBe(true);
    });

    it("asks two pages again rather than take the record's word for it", async () => {
      kowalska();
      person("kowalska-2");
      edit("declarationExtracts/kowalska-crop", {
        personIds: ["kowalska", "kowalska-2"],
      });
      await matchPages(firestore, "kowalska-crop", NOON);
      expect(record()).toMatchObject({ reason: "two_pages" });

      // Still two pages: the same answer.
      await expect(recheck()).resolves.toEqual({
        outcome: "held",
        reason: "two_pages",
      });

      // Merged into her page, nothing carried over.
      edit("nodes/kowalska-2", { merged_into: "kowalska" });
      await expect(recheck()).resolves.toEqual({ outcome: "published" });
    });

    it("does not close a public page's two-pages hold while the other page has its date", async () => {
      kowalska();
      edit("nodes/kowalska", { published: true });
      person("kowalska-2");
      edit("declarationExtracts/kowalska-crop", {
        personIds: ["kowalska", "kowalska-2"],
      });
      await matchPages(firestore, "kowalska-crop", NOON);
      expect(record()).toMatchObject({ status: "held", reason: "two_pages" });

      // Confirming it would link a declaration that may be the other page's.
      await expect(recheck()).resolves.toEqual({
        outcome: "held",
        reason: "two_pages",
      });
      expect(record()).toMatchObject({ status: "held", reason: "two_pages" });

      edit("nodes/kowalska-2", { merged_into: "kowalska" });
      await expect(recheck()).resolves.toEqual({ outcome: "confirmed" });
    });

    it("refuses a draft only an admin's date holds: that is published by hand", async () => {
      await heldOnAnAdminsDate();
      const before = state();

      expect((await failure(recheck())).statusCode).toBe(409);

      expect(state()).toBe(before);
    });

    it("closes the hold of a page that is public by now, an admin's date too", async () => {
      await heldOnAnAdminsDate();
      edit("nodes/kowalska", { published: true });

      await expect(recheck()).resolves.toEqual({ outcome: "confirmed" });

      expect(record()).toMatchObject({ status: "confirmed", reason: null });
    });

    it("refuses a page that is not held, and one with no record", async () => {
      await queued();
      const before = state();

      expect((await failure(recheck())).statusCode).toBe(409);
      expect((await failure(recheck("nobody"))).statusCode).toBe(404);

      expect(state()).toBe(before);
    });

    it("refuses a page an admin declined: that is put back first", async () => {
      await heldForNoPost();
      await declinePublication(firestore, "kowalska", ADMIN, NOON);

      expect((await failure(recheck())).statusCode).toBe(409);
    });

    it("touches nothing inside the people import's night window", async () => {
      await heldForNoPost();
      edit("nodes/wodociagi", { isPublic: true });
      const before = state();

      await expect(
        recheck("kowalska", new Date("2026-10-29T02:00:00Z")),
      ).resolves.toEqual({ outcome: "skipped", skipped: "night" });

      expect(state()).toBe(before);
    });

    it("touches nothing while a people import runs", async () => {
      await heldForNoPost();
      edit("nodes/wodociagi", { isPublic: true });
      importRunning.mockResolvedValue(true);
      const before = state();

      await expect(recheck()).resolves.toEqual({
        outcome: "skipped",
        skipped: "import",
      });

      expect(state()).toBe(before);
    });

    it("leaves the claim for the next pass when it fails after the page went up", async () => {
      await heldForNoPost();
      edit("nodes/wodociagi", { isPublic: true });
      // The page's own commit goes through; the relations' fail.
      const real = firestore.batch.bind(firestore);
      const broken = vi.spyOn(firestore, "batch").mockImplementation(() => {
        if (read("nodes/kowalska")?.published === true) {
          throw new Error("unavailable");
        }
        return real();
      });

      await expect(recheck()).rejects.toThrow("unavailable");
      broken.mockRestore();

      expect(read("nodes/kowalska")!.published).toBe(true);
      // Not a hold on a public page: the next pass finishes it, as a press.
      expect(record()).toMatchObject({
        status: "publishing",
        pressedBy: ADMIN,
      });
      const later = new Date(NOON.getTime() + STUCK_PUBLISHING_MS + 60_000);
      expect((await press(0, later)).published).toEqual(["kowalska"]);
    });

    it("puts the hold back as it was when the pass fails half way", async () => {
      await heldForNoPost();
      edit("nodes/wodociagi", { isPublic: true });
      const broken = vi
        .spyOn(firestore, "getAll")
        .mockRejectedValueOnce(new Error("unavailable"));

      await expect(recheck()).rejects.toThrow("unavailable");
      broken.mockRestore();

      // Not left `publishing` with no reason, out of every admin list.
      expect(record()).toMatchObject({
        status: "held",
        reason: "no_public_post",
      });
      await expect(recheck()).resolves.toEqual({ outcome: "published" });
    });
  });

  describe("declinePublication and restorePublication", () => {
    it("sets the page aside with the reason it was held for, and nothing else", async () => {
      await heldForAnotherReading();
      const page = JSON.stringify(read("nodes/kowalska"));

      await declinePublication(firestore, "kowalska", ADMIN, NOON);

      // Still held: a release that knows nothing of declining keeps it so.
      expect(record()).toMatchObject({
        status: "held",
        reason: "conflicting_reading",
        declinedBy: ADMIN,
        declinedAt: FakeTimestamp.fromDate(NOON),
      });
      expect(JSON.stringify(read("nodes/kowalska"))).toBe(page);
    });

    it("is taken up by nothing: not a later reading, not a press, not a sweep", async () => {
      await heldForNoPost();
      edit("nodes/wodociagi", { isPublic: true });
      await declinePublication(firestore, "kowalska", ADMIN, NOON);
      extract("kowalska-crop-2", { declarationYear: 2022 });

      await matchPages(firestore, "kowalska-crop-2", LATER);
      await sweepDeclarations(firestore, LATER, 3);
      await press(0, LATER);

      expect(record()).toMatchObject({
        status: "held",
        reason: "no_public_post",
        declinedBy: ADMIN,
        extractIds: ["kowalska-crop", "kowalska-crop-2"],
      });
      expect(read("nodes/kowalska")!.published).toBe(false);
    });

    it("stays declined when a second page or an admin's date would hold it", async () => {
      await heldForNoPost();
      await declinePublication(firestore, "kowalska", ADMIN, NOON);
      person("kowalska-2");
      extract("kowalska-crop-2", {
        personIds: ["kowalska", "kowalska-2"],
        declarationYear: 2022,
      });
      extract("kowalska-crop-3", {
        agreed: { value: BORN, kind: "date", by: "admin" },
        declarationYear: 2021,
      });

      await matchPages(firestore, "kowalska-crop-2", LATER);
      await matchPages(firestore, "kowalska-crop-3", LATER);

      expect(record()).toMatchObject({
        status: "held",
        reason: "no_public_post",
        declinedBy: ADMIN,
      });
    });

    it("puts back on hold a declined page an older release queued", async () => {
      // What main's nextPublication makes of a declined admin's-date hold
      // when a readers' crop with the page's date settles: queued, with the
      // admin's no still on it.
      await heldOnAnAdminsDate();
      await declinePublication(firestore, "kowalska", ADMIN, NOON);
      edit("declarationPublications/kowalska", {
        status: "queued",
        reason: null,
      });

      const result = await press(0, LATER);

      expect(result.published).toEqual([]);
      expect(record()).toMatchObject({
        status: "held",
        reason: "admin_decision",
        declinedBy: ADMIN,
      });
      expect(read("nodes/kowalska")!.published).toBe(false);
    });

    it("keeps a declined admin's-date hold from a reading that would take it over", async () => {
      await heldOnAnAdminsDate();
      await declinePublication(firestore, "kowalska", ADMIN, NOON);
      extract("kowalska-crop-2", { declarationYear: 2022 });

      await matchPages(firestore, "kowalska-crop-2", LATER);

      expect(record()).toMatchObject({
        status: "held",
        reason: "admin_decision",
        declinedBy: ADMIN,
      });

      // Put back, the readers' crop takes it over as before.
      await restorePublication(firestore, "kowalska", LATER);
      extract("kowalska-crop-3", { declarationYear: 2021 });
      await matchPages(firestore, "kowalska-crop-3", LATER);
      expect(record()).toMatchObject({ status: "queued", reason: null });
    });

    it("gives way to a page that went public all the same", async () => {
      await heldForNoPost();
      await declinePublication(firestore, "kowalska", ADMIN, NOON);
      edit("nodes/kowalska", { published: true });
      extract("kowalska-crop-2", { declarationYear: 2022 });

      await matchPages(firestore, "kowalska-crop-2", LATER);

      expect(record()).toMatchObject({ status: "confirmed", reason: null });
      expect(record().declinedAt).toBeUndefined();
      expect(record().declinedBy).toBeUndefined();
    });

    it("puts the page back on hold for what it was held for", async () => {
      await heldForAnotherReading();
      await declinePublication(firestore, "kowalska", ADMIN, NOON);

      await restorePublication(firestore, "kowalska", LATER);

      expect(record()).toMatchObject({
        status: "held",
        reason: "conflicting_reading",
      });
      expect(record().declinedBy).toBeUndefined();
      expect(record().declinedAt).toBeUndefined();
      await expect(recheck()).resolves.toEqual({
        outcome: "held",
        reason: "conflicting_reading",
      });
    });

    it("refuses what no longer stands in the state it was decided from", async () => {
      await queued();

      for (const decide of [
        declinePublication(firestore, "kowalska", ADMIN, NOON),
        restorePublication(firestore, "kowalska", NOON),
      ]) {
        expect((await failure(decide)).statusCode).toBe(409);
      }
      expect(
        (await failure(declinePublication(firestore, "nobody", ADMIN)))
          .statusCode,
      ).toBe(404);
      expect(
        (await failure(restorePublication(firestore, "nobody"))).statusCode,
      ).toBe(404);
    });
  });

  describe("closeHoldOnPublication", () => {
    it("closes a held page, and keeps what it was held for", async () => {
      await heldForNoPost();

      await expect(
        closeHoldOnPublication(firestore, "kowalska", ADMIN, LATER),
      ).resolves.toBe(true);

      // Published, by hand: counted as published wherever a press is.
      expect(record()).toMatchObject({
        status: "published",
        reason: null,
        autoPublished: false,
        publishedAt: FakeTimestamp.fromDate(LATER),
        handPublished: {
          uid: ADMIN,
          at: FakeTimestamp.fromDate(LATER),
          held: "no_public_post",
        },
      });
    });

    it("closes a page somebody declined: whoever publishes it may", async () => {
      await heldForNoPost();
      await declinePublication(firestore, "kowalska", ADMIN, NOON);

      await expect(
        closeHoldOnPublication(firestore, "kowalska", ADMIN, LATER),
      ).resolves.toBe(true);

      expect(record()).toMatchObject({ status: "published", reason: null });
      expect(record().declinedAt).toBeUndefined();
    });

    it("is not put back by a sweep after a stale write: it is no publication of the automation's", async () => {
      await heldForNoPost();
      await closeHoldOnPublication(firestore, "kowalska", ADMIN, NOON);
      // The publication by hand is the admin's on the audit, as
      // /api/nodes/publish writes it, and the page is a draft again.
      put(`audit/hand-kowalska`, {
        action: "publish",
        collection: "nodes",
        target_id: "kowalska",
        user: ADMIN,
        at: NOON.toISOString(),
      });
      edit("nodes/kowalska", { published: false });

      await sweepDeclarations(firestore, LATER, 0);

      expect(read("nodes/kowalska")!.published).toBe(false);
    });

    it("leaves every other record alone, and a page with none", async () => {
      await queued();
      const before = state();

      await expect(
        closeHoldOnPublication(firestore, "kowalska", ADMIN, LATER),
      ).resolves.toBe(false);
      await expect(
        closeHoldOnPublication(firestore, "nobody", ADMIN, LATER),
      ).resolves.toBe(false);

      expect(state()).toBe(before);
    });

    it("links a reading's declaration on the page it leaves public", async () => {
      await heldForNoPost();
      edit("nodes/kowalska", { published: true });

      await closeHoldOnPublication(firestore, "kowalska", ADMIN, LATER);

      const shown = await confirmedDeclarations(
        firestore,
        record(),
        read("nodes/kowalska")!,
      );
      expect(shown.map((declaration) => declaration.url)).toEqual([
        "https://bip.strzelin.pl/download/kowalska-crop",
      ]);
    });

    it("links the declaration of a page published by hand on an admin's date", async () => {
      // The automation does not publish on an admin's date; the admin who
      // publishes the page does, and the page shows the declaration all the
      // same (decision on 2026-11-18).
      await heldOnAnAdminsDate();
      edit("nodes/kowalska", { published: true });

      await closeHoldOnPublication(firestore, "kowalska", ADMIN, LATER);

      expect(record()).toMatchObject({
        status: "published",
        handPublished: { held: "admin_decision" },
      });
      const shown = await confirmedDeclarations(
        firestore,
        record(),
        read("nodes/kowalska")!,
      );
      expect(shown.map((declaration) => declaration.url)).toEqual([
        "https://bip.strzelin.pl/download/kowalska-crop",
      ]);
    });
  });

  describe("reopenHoldOnUnpublication", () => {
    it("puts the hold back on a page taken down after a publication by hand", async () => {
      await heldForNoPost();
      await closeHoldOnPublication(firestore, "kowalska", ADMIN, NOON);

      await expect(
        reopenHoldOnUnpublication(firestore, "kowalska", LATER),
      ).resolves.toBe(true);

      expect(record()).toMatchObject({
        status: "held",
        reason: "no_public_post",
        heldAt: FakeTimestamp.fromDate(LATER),
      });
      expect(record().handPublished).toBeUndefined();
    });

    it("leaves a publication of the automation's to its own sweep", async () => {
      await queued();
      await drain();
      expect(record()).toMatchObject({ status: "published" });
      const before = state();

      await expect(
        reopenHoldOnUnpublication(firestore, "kowalska", LATER),
      ).resolves.toBe(false);

      expect(state()).toBe(before);
    });
  });

  describe("readingsOfAnotherDay", () => {
    it("is what the page was held for: a crop that names it, or a page merged into it", async () => {
      await heldForAnotherReading();
      put("nodes/before", { type: "person", merged_into: "kowalska" });
      extract("through-a-merge", {
        agreed: { value: "1990-01-01", kind: "date", by: "readers" },
        personIds: ["before"],
      });
      await matchPages(firestore, "through-a-merge", NOON);
      const other = async (born: string) =>
        (await readingsOfAnotherDay(firestore, "kowalska", born))
          .map((crop) => crop.id)
          .sort();

      expect(await other(BORN)).toEqual(["kowalska-crop-2", "through-a-merge"]);
      // By her date as it is now, not as it was compared.
      expect(await other("1990-01-01")).toEqual([
        "kowalska-crop",
        "kowalska-crop-2",
      ]);
    });

    it("lets her go once a namesake's declaration is off her page, and leaves it on his", async () => {
      await queued();
      person("namesake", { published: true }, { birthDate: "1981-02-03" });
      extract("his-crop", {
        agreed: { value: "1981-02-03", kind: "date", by: "readers" },
        personIds: ["kowalska", "namesake"],
      });
      await matchPages(firestore, "his-crop", NOON);
      await drain();
      expect(record()).toMatchObject({ reason: "conflicting_reading" });

      await decideExtract(firestore, {
        extractId: "his-crop",
        uid: ADMIN,
        decision: { verdict: "withdraw", pageId: "kowalska" },
        now: NOON,
      });

      await expect(
        readingsOfAnotherDay(firestore, "kowalska", BORN),
      ).resolves.toEqual([]);
      await expect(recheck()).resolves.toEqual({ outcome: "published" });
      await expect(
        confirmedDeclarations(
          firestore,
          record("namesake"),
          read("nodes/namesake")!,
        ),
      ).resolves.toMatchObject([
        { url: "https://bip.strzelin.pl/download/his-crop" },
      ]);
      // Compared again, it does not come back to her.
      await matchPages(firestore, "his-crop", LATER);
      expect(read("declarationExtracts/his-crop")).toMatchObject({
        pageOutcomes: { namesake: "confirmed" },
      });
    });

    it("leaves out a crop with the page's date, and one no longer settled", async () => {
      await heldForAnotherReading();
      await decideExtract(firestore, {
        extractId: "kowalska-crop-2",
        uid: ADMIN,
        decision: { verdict: "withdraw" },
        now: NOON,
      });

      await expect(
        readingsOfAnotherDay(firestore, "kowalska", BORN),
      ).resolves.toEqual([]);
    });
  });
});

describe("publishLimitOf", () => {
  it("reads the limit as a whole number, and anything else as off", () => {
    expect(publishLimitOf({ declarationsDailyPublishLimit: 0 })).toBe(0);
    expect(publishLimitOf({})).toBe(0);
    // An environment override arrives as whatever destr made of the string.
    expect(publishLimitOf({ declarationsDailyPublishLimit: "10" })).toBe(10);
    expect(publishLimitOf({ declarationsDailyPublishLimit: 2.7 })).toBe(2);
    expect(publishLimitOf({ declarationsDailyPublishLimit: -1 })).toBe(0);
    expect(publishLimitOf({ declarationsDailyPublishLimit: "dużo" })).toBe(0);
  });
});

describe("inPeopleImportWindow", () => {
  it("is 01:00 to 07:00 on a Warsaw clock, in summer time too", () => {
    expect(inPeopleImportWindow(new Date("2026-10-28T23:59:00Z"))).toBe(false);
    expect(inPeopleImportWindow(new Date("2026-10-29T00:00:00Z"))).toBe(true);
    expect(inPeopleImportWindow(new Date("2026-10-29T06:00:00Z"))).toBe(false);
    // 01:30 in Warsaw is 23:30 UTC the day before in July.
    expect(inPeopleImportWindow(new Date("2026-06-30T23:30:00Z"))).toBe(true);
    expect(inPeopleImportWindow(new Date("2026-07-01T05:00:00Z"))).toBe(false);
  });
});

describe("takeNamesakePlaceRunsOff", () => {
  const MIGRATION = "migration:take-namesake-place-runs-off";
  const REASON =
    "Imiennik. Oświadczenie majątkowe tej osoby jest z innego miejsca: " +
    "Strzelin (gmina miejsko-wiejska).";

  function edit(path: string, fields: Data) {
    put(path, { ...read(path)!, ...fields });
  }

  /** Her page as the automation put it up before 2026-12-09: his 2024 run
   * beside hers taken off, his 2018 one in the same powiat left, with the
   * PiS only it names. */
  async function upWithHisRunLeft(
    content: Data = { parties: ["PO", "PiS"] },
    run: Data = { party: "PO" },
  ) {
    person("kowalska", {}, content);
    candidacy("kowalska-run", "kowalska", run);
    job("kowalska-job", "kowalska", "wodociagi");
    extract("kowalska-crop", { personIds: ["kowalska"] });
    candidacy("kowalska-namesake", "kowalska", { target: "teryt0401" });
    await matchPages(firestore, "kowalska-crop", NOON);
    expect((await drain()).published).toEqual(["kowalska"]);
    candidacy("kowalska-namesake-2018", "kowalska", {
      target: "teryt0401",
      start_date: "2018-01-01",
      party: "PiS",
    });
  }

  const take = (commit: boolean) =>
    takeNamesakePlaceRunsOff(firestore, "kowalska", { by: MIGRATION, commit });

  it("says what it would take off, and writes nothing", async () => {
    await upWithHisRunLeft();
    const before = state();

    await expect(take(false)).resolves.toEqual({
      runs: ["kowalska-namesake-2018"],
      vouched: [],
      parties: { dropped: ["PiS"], added: [] },
    });

    expect(state()).toBe(before);
  });

  it("takes his run off, and the party only it names, in its own name", async () => {
    await upWithHisRunLeft();

    await expect(take(true)).resolves.toEqual({
      runs: ["kowalska-namesake-2018"],
      vouched: [],
      parties: { dropped: ["PiS"], added: [] },
    });

    expect(read("edges/kowalska-namesake-2018")).toMatchObject({
      published: false,
      deleted: true,
      delete_reason: REASON,
    });
    const rows = [...stored.entries()]
      .filter(([path]) => path.startsWith("audit/"))
      .map(([, row]) => row);
    expect(rows).toContainEqual(
      expect.objectContaining({
        action: "delete",
        collection: "edges",
        target_id: "kowalska-namesake-2018",
        user: MIGRATION,
        reason: REASON,
      }),
    );
    const page = read("nodes/kowalska")!;
    expect(page.published).toBe(true);
    expect(page.parties).toEqual(["PO"]);
    expect(read((page.revision_id as { path: string }).path)).toMatchObject({
      data: { parties: ["PO"] },
      status: "approved",
      update_user: MIGRATION,
      update_automatic: true,
    });
    expect(read("declarationPublications/kowalska")).toMatchObject({
      status: "published",
      edges: { removed: ["kowalska-namesake", "kowalska-namesake-2018"] },
    });

    // Run again, it finds nothing left.
    const after = state();
    await expect(take(true)).resolves.toEqual({
      runs: [],
      vouched: [],
      parties: { dropped: [], added: [] },
    });
    expect(state()).toBe(after);
  });

  it("names „Inne” where his party was the page's only one", async () => {
    // Her run on a KWW list, which names no party.
    await upWithHisRunLeft({ parties: ["PiS"] }, {});

    await take(true);

    expect(read("nodes/kowalska")!.parties).toEqual(["Inne"]);
  });

  it("leaves a lone „Inne” it would name again", async () => {
    await upWithHisRunLeft({ parties: ["Inne"] }, {});
    edit("edges/kowalska-namesake-2018", { party: "Inne" });
    const page = read("nodes/kowalska");

    await expect(take(true)).resolves.toEqual({
      runs: ["kowalska-namesake-2018"],
      vouched: [],
      parties: { dropped: [], added: [] },
    });

    expect(read("nodes/kowalska")).toEqual(page);
  });

  it("leaves a list a person set", async () => {
    await upWithHisRunLeft({ parties: ["PiS"], partiesSource: "manual" });

    await take(true);

    expect(read("edges/kowalska-namesake-2018")!.deleted).toBe(true);
    expect(read("nodes/kowalska")!.parties).toEqual(["PiS"]);
  });

  it("leaves a run a person stands behind", async () => {
    await upWithHisRunLeft();
    edit("revisions/rev-kowalska-namesake-2018", {
      status: "approved",
      review_user: "admin-uid",
    });
    const before = state();

    await expect(take(true)).resolves.toEqual({
      runs: [],
      vouched: ["kowalska-namesake-2018"],
      parties: { dropped: [], added: [] },
    });
    expect(state()).toBe(before);
  });

  it("leaves a run where a declaration of hers is from", async () => {
    await upWithHisRunLeft();
    // A 2018 declaration of hers for powiat aleksandrowski, read since.
    extract("kowalska-crop-2018", {
      units: [
        {
          teryt: "040100",
          unitName: "powiat aleksandrowski",
          level: "powiat",
          office: "Rada powiatu",
          year: 2018,
        },
      ],
      declarationYear: 2018,
    });
    edit("declarationPublications/kowalska", {
      extractIds: ["kowalska-crop", "kowalska-crop-2018"],
    });

    await expect(take(true)).resolves.toMatchObject({ runs: [] });
    expect(read("edges/kowalska-namesake-2018")!.deleted).toBeUndefined();
  });

  it("takes nothing in a place a removed run was put back in", async () => {
    await upWithHisRunLeft();
    edit("edges/kowalska-namesake", { deleted: false });

    await expect(take(true)).resolves.toMatchObject({ runs: [] });
    expect(read("edges/kowalska-namesake-2018")!.deleted).toBeUndefined();
  });

  it("is not asked of a page that is down, or marked as two people", async () => {
    await upWithHisRunLeft();
    edit("nodes/kowalska", { needs_split: true });
    await expect(take(false)).resolves.toBeNull();
    edit("nodes/kowalska", { needs_split: false, published: false });
    await expect(take(false)).resolves.toBeNull();
  });

  it("is not asked of a page that went up with no run taken off", async () => {
    await queued();
    expect((await drain()).published).toEqual(["kowalska"]);
    await expect(take(false)).resolves.toBeNull();
  });
});

describe("publishPage", () => {
  it("holds a page with nothing queued for it", async () => {
    kowalska();
    expect(await publishPage(firestore, "kowalska", NOON)).toEqual({
      status: "held",
      reason: "no_longer_matches",
    });
  });
});
