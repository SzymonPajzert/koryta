import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main, planSchema } from "../../scripts/migrate/remove-namesake-jobs";
import publishRelations from "../../server/api/edges/publish.post";
import correctRelation from "../../server/api/edges/update.post";
import publishPage from "../../server/api/nodes/publish.post";
import approveProposal from "../../server/api/revisions/approve.post";
import editPage from "../../server/api/revisions/create.post";
import rejectProposal from "../../server/api/revisions/reject.post";
import { partiesAfterImport } from "../../shared/partyFloor";
import { partyFieldsFor, statedPartyFields } from "../../shared/partyTags";
import { updated } from "../server/updated";

// The people, places and companies here are made up.

/**
 * A Firestore double over an in-memory map, for the script and for the site's
 * endpoints alike: a step has to leave the documents an admin's press leaves.
 */
const {
  FakeFieldValue,
  FakeTimestamp,
  importRunning,
  database,
  request,
  pause,
  account,
  today,
  admin,
} = vi.hoisted(() => {
  class FakeFieldValue {
    constructor(private left: unknown[] | null) {}
    isEqual = (other: unknown) =>
      other instanceof FakeFieldValue &&
      JSON.stringify(other.left) === JSON.stringify(this.left);
    private static GONE = new FakeFieldValue(null);
    static delete = () => FakeFieldValue.GONE;
    static arrayRemove = (...items: unknown[]) => new FakeFieldValue(items);
  }
  class FakeTimestamp {
    constructor(
      public seconds: number,
      public nanoseconds: number,
    ) {}
    toMillis() {
      return this.seconds * 1000;
    }
    static now = () => new FakeTimestamp(Math.floor(Date.now() / 1000), 5);
    static fromDate = () => FakeTimestamp.now();
  }
  const request = { body: {} as Record<string, unknown> };
  Object.assign(globalThis, {
    defineEventHandler: (handler: unknown) => handler,
    createError: (error: { message: string }) =>
      Object.assign(new Error(error.message), error),
    readBody: async () => request.body,
    readValidatedBody: async (_: unknown, parse: (body: unknown) => unknown) =>
      parse(request.body),
    useStorage: () => ({ clear: async () => {} }),
  });
  return {
    FakeFieldValue,
    FakeTimestamp,
    importRunning: vi.fn(async () => false),
    database: { current: null as unknown },
    request,
    pause: vi.fn(async (_: number) => {}),
    account: vi.fn(),
    today: vi.fn(),
    admin: { uid: "", admin: true },
  };
});

vi.mock("firebase-admin/firestore", () => ({
  Timestamp: FakeTimestamp,
  FieldValue: FakeFieldValue,
  getFirestore: () => database.current,
}));
vi.mock("firebase-admin/app", () => ({
  getApp: vi.fn(),
  initializeApp: vi.fn(),
}));
vi.mock("firebase-admin/auth", () => ({
  getAuth: () => ({ getUser: account }),
}));
vi.mock("../../server/utils/jobs", () => ({
  peopleImportRunning: importRunning,
}));
vi.mock("node:timers/promises", () => {
  const timers = { setTimeout: pause };
  return { ...timers, default: timers };
});
vi.mock("../../server/utils/mailCampaigns", () => ({ campaignQueue: today }));
vi.mock("../../server/utils/auth", () => ({
  requireAdmin: async () => admin,
  getUser: async () => admin,
}));
vi.mock("../../server/utils/contributors", () => ({
  isEstablishedAdmin: async () => true,
}));
vi.mock("../../server/utils/declarationPeopleCount", () => ({
  restageDeclarationPeople: async () => {},
}));

type Doc = Record<string, unknown>;

const AUTHOR = "migration:remove-namesake-jobs";
const REVIEWER = "owner";
let stored: Map<string, Doc>;
let ids: number;
/** Asked before each commit, which fails where it does. */
let committing: () => Promise<void>;

class Ref {
  path: string;
  parent: { id: string };
  constructor(
    collection: string,
    public id: string,
  ) {
    this.path = `${collection}/${id}`;
    this.parent = { id: collection };
  }
  isEqual(other: unknown) {
    return other instanceof Ref && other.path === this.path;
  }
  async get() {
    const data = stored.get(this.path);
    return {
      id: this.id,
      ref: this,
      exists: !!data,
      data: () => data && { ...data },
    };
  }
  async create(data: Doc) {
    if (stored.has(this.path)) throw Object.assign(new Error(), { code: 6 });
    stored.set(this.path, data);
  }
}

type Fits = (data: Doc) => boolean;

const query = (name: string, filters: Fits[]) => ({
  where: (field: string, op: string, value: unknown) =>
    query(name, [
      ...filters,
      (data) =>
        op === "in"
          ? (value as unknown[]).includes(data[field])
          : data[field] === value,
    ]),
  get: async () => ({
    docs: await Promise.all(
      [...stored]
        .filter(([path]) => path.startsWith(`${name}/`))
        .filter(([, data]) => filters.every((fits) => fits(data)))
        .map(([path]) => new Ref(name, path.split("/")[1]!).get()),
    ),
  }),
});

const batch = () => {
  const writes: (() => void)[] = [];
  return {
    set: ({ path }: Ref, data: Doc) =>
      writes.push(() => stored.set(path, { ...data })),
    update: ({ path }: Ref, data: Doc) =>
      writes.push(() =>
        stored.set(
          path,
          updated(stored.get(path)!, data, FakeFieldValue.delete()),
        ),
      ),
    delete: ({ path }: Ref) => writes.push(() => stored.delete(path)),
    commit: async () => {
      await committing();
      for (const write of writes) write();
    },
  };
};

const db = {
  collection: (name: string) => ({
    ...query(name, []),
    doc: (id?: string) => new Ref(name, id ?? `new-${++ids}`),
  }),
  getAll: async (...refs: Ref[]) => Promise.all(refs.map((ref) => ref.get())),
  batch,
  runTransaction: async <T>(run: (tx: unknown) => Promise<T>) => {
    const { commit, ...tx } = batch();
    const result = await run({ ...tx, get: (ref: Ref) => ref.get() });
    await commit();
    return result;
  },
};

const read = (path: string) => stored.get(path);
const node = (id = "anna") => stored.get(`nodes/${id}`)!;
const edge = (id: string) => stored.get(`edges/${id}`)!;
/** Every document but the audit log and the mail, which an undo leaves. */
const state = () =>
  Object.fromEntries(
    [...stored].filter(([path]) => !/^(audit|mail)\//.test(path)),
  );
const all = (collection: string) =>
  [...stored]
    .filter(([path]) => path.startsWith(`${collection}/`))
    .map(([, data]) => data);

function change(path: string, fields: Doc) {
  stored.set(path, { ...stored.get(path), ...fields });
}

/** The revision a document points at. */
const revisionOf = (path: string) =>
  read((read(path)!.revision_id as Ref).path) as Doc & { data: Doc };

const revision = (id: string, collection: string, data: Doc, own: Doc = {}) =>
  stored.set(`revisions/${own.id ?? `rev-${id}`}`, {
    node_id: id,
    collection,
    data,
    status: collection === "nodes" ? "approved" : "pending",
    update_user: "pipeline-people-import",
    update_automatic: true,
    update_time: "2026-12-01T03:00:00.000Z",
    ...own,
  });

/** A public page, as an import wrote it. */
function page(id: string, data: Doc) {
  stored.set(`nodes/${id}`, {
    ...data,
    published: true,
    revision_id: new Ref("revisions", `rev-${id}`),
    stats: { nodeGroupSize: 0, isApproved: true, factsCount: 0 },
  });
  revision(id, "nodes", data);
}

const anna = (own: Doc = {}) =>
  page("anna", {
    type: "person",
    name: "Anna Zmyślona",
    parties: ["PO"],
    ...own,
  });

/** A relation of Anna's as an import stored it, a draft unless it says not. */
function relation(id: string, data: Doc, published = false) {
  const said = { source: "anna", ...data };
  stored.set(`edges/${id}`, { ...said, published });
  revision(id, "edges", said);
}

const SEAT = {
  type: "employed",
  name: "Rada Nadzorcza",
  target: "waterworks",
  start_date: "2020-02-02",
};
const RUN = {
  type: "election",
  name: "kandydatura",
  target: "teryt9901",
  position: "Rada powiatu",
  start_date: "2018-01-01",
};

/** A reader's proposal about a page or a relation, still waiting. */
function proposal(on: string, changes: Doc, own: Doc = {}) {
  const collection = stored.has(`edges/${on}`) ? "edges" : "nodes";
  const {
    published: _published,
    revision_id: _revision,
    stats: _stats,
    ...says
  } = read(`${collection}/${on}`)!;
  const data = { ...says, ...changes };
  revision(on, collection, data, {
    id: "asked",
    status: "pending",
    update_user: "reader",
    update_automatic: false,
    update_time: "2026-12-20T10:00:00.000Z",
    ...own,
  });
}

let folder: string;
const { argv } = process;
const { info } = console;

/** Runs the migration as a person does, and returns its report. */
async function command(...flags: string[]): Promise<string> {
  process.argv = ["node", "test", ...flags];
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  log.mockClear();
  await main();
  return log.mock.calls.map(([line]) => String(line)).join("\n");
}

async function migrate(plan: Doc, ...flags: string[]): Promise<string> {
  const file = join(folder, "plan.json");
  writeFileSync(file, JSON.stringify(plan));
  return command("--input", file, ...flags);
}

const undo = (...flags: string[]) => {
  const receipts = readdirSync(folder).filter((name) => /receipt/.test(name));
  return command("--undo", join(folder, receipts.sort().at(-1)!), ...flags);
};

/** The counts the dry run ends with that are not zero. */
const remaining = (report: string) =>
  Object.fromEntries(
    Object.entries(
      JSON.parse(/^Remaining to migrate: (.*)$/m.exec(report)![1]!) as Doc,
    ).filter(([, count]) => count !== 0),
  );

/** A plan of one page's step. */
const plan = (own: Doc, id = "anna") => ({
  reviewer: REVIEWER,
  pages: [{ page: id, expect_link: null, ...own }],
});

type Handler = typeof publishRelations;

/** Presses one of the site's buttons as an admin, in the script's name unless
 * told whose, so that what the two leave can be compared whole. */
async function press(handler: unknown, body: Doc, uid = AUTHOR): Promise<void> {
  admin.uid = uid;
  request.body = body;
  await (handler as Handler)({} as never);
}

/** What was written since `before`, each new document under one name. */
function written(before: Map<string, Doc>): string[] {
  return [...stored]
    .filter(([path, data]) => before.get(path) !== data)
    .map((row) => JSON.stringify(row).replace(/new-\d+/g, "new"))
    .sort();
}

/** What a step leaves and what the presses leave, from the same documents. */
async function both(step: Doc, presses: () => Promise<void>) {
  const before = new Map(stored);
  const report = await migrate(plan(step), "--commit");
  const byScript = { rows: written(before), page: node() };
  stored = new Map(before);
  ids = 0;
  await presses();
  const byHand = { rows: written(before), page: node() };
  return { report, byScript, byHand };
}

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-29T11:00:00Z"), toFake: ["Date"] });
  vi.stubEnv("FIRESTORE_EMULATOR_HOST", "nowhere");
  importRunning.mockReset().mockResolvedValue(false);
  pause.mockClear();
  today.mockReset().mockResolvedValue({ leftToday: 3 });
  account.mockReset().mockImplementation(async (uid: string) => ({
    email: `${uid}@example.com`,
    emailVerified: uid !== "unverified",
  }));
  folder = mkdtempSync(join(tmpdir(), "namesake-fixes-"));
  database.current = db;
  stored = new Map();
  ids = 0;
  committing = async () => {};
  page("teryt9901", { type: "region", name: "Powiat zmyślony" });
  page("waterworks", { type: "place", name: "Wodociągi", isPublic: true });
  page("article", {
    type: "article",
    name: "Lista",
    sourceURL: "https://x.pl",
  });
  anna();
});

afterEach(() => {
  rmSync(folder, { recursive: true });
  process.argv = argv;
  console.info = info;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const seat = (own: Doc = {}) => ({
  edge: "seat",
  expect: { source: "anna", end_date: null, ...SEAT, ...own },
});

/** The seat as a correction names it. */
const { type: _type, ...SEEN } = { ...SEAT, end_date: null };
const correction = (set: Doc, own: Doc = {}) => ({
  edge: "seat",
  expect: { ...SEEN, ...own },
  set,
});

const verdict = (changes: Doc, own: Doc = {}) => ({
  revision: "asked",
  on: "run",
  verdict: "approve",
  changes,
  ...own,
});
const REASON = "Brak źródła.";

describe("the plan format", () => {
  const parse = (own: Doc) => planSchema.parse(plan(own)).pages[0]!;

  it("pins a list a party comes off, and not one that only gains one", () => {
    const expect_parties = ["PO"];
    const pins = (own: Doc) => parse({ expect_parties, ...own }).pin_parties;
    expect(pins({ drop_parties: ["PO"] })).toBe(true);
    expect(pins({ add_parties: ["PSL"] })).toBe(false);
    expect(pins({ add_parties: ["PSL"], pin_parties: true })).toBe(true);
    expect(pins({ set_main_party: "PO", expect_main_party: null })).toBe(true);
    // A new tie takes nothing off the list, one of their own does.
    expect(pins({ add_connected_parties: ["PSL"] })).toBe(false);
    expect(pins({ add_connected_parties: ["PO"] })).toBe(true);
  });

  it.each<[string, Doc]>([
    ["expect_parties", { add_parties: ["PSL"] }],
    ["expect_parties", { add_connected_parties: ["PSL"] }],
    ["expect_main_party", { expect_parties: [], set_main_party: "PO" }],
    ["one of the site's", { expect_parties: [], add_parties: ["Psl"] }],
    ["expect_wikipedia", { set_wikipedia: "" }],
    [
      "no article",
      { expect_wikipedia: null, set_wikipedia: "https://pl.wikipedia.org/" },
    ],
    ["publish-runs.ts", { publish_edges: [seat({ type: "election" })] }],
    ["nothing to correct", { set_jobs: [correction({})] }],
    ["target", { set_jobs: [correction({ target: "hospital" })] }],
    ["RRRR", { set_jobs: [correction({ end_date: "5.05.2021" })] }],
    ["its reason", { settle: [verdict({}, { verdict: "reject" })] }],
    ["field to edit", { settle: [verdict({}, { set: { published: true } })] }],
    ["field to edit", { settle: [verdict({}, { set: { target: "x" } })] }],
    [
      "writes nothing",
      { settle: [verdict({}, { verdict: "reject", reason: "x", set: {} })] },
    ],
  ])("refuses a step with no %s", (what, own) => {
    expect(() => parse(own)).toThrow(what);
  });

  it("asks whose verdicts the proposals get", async () => {
    const { pages } = plan({ settle: [verdict({})] });
    await expect(migrate({ pages })).rejects.toThrow("Name the reviewer");
  });
});

describe("a relation to put up", () => {
  beforeEach(() => relation("seat", SEAT));

  it.each<[string, Doc]>([
    ["a job", SEAT],
    ["a mention", { type: "mentions", target: "article" }],
  ])("leaves what the publish dialog leaves: %s", async (_, data) => {
    relation("seat", data);
    const blank = { name: null, start_date: null };
    const { report, byScript, byHand } = await both(
      { publish_edges: [seat({ ...blank, ...data })] },
      () => press(publishRelations, { edge_ids: ["seat"], published: true }),
    );

    expect(byScript.rows).toEqual(byHand.rows);
    // The relation, the revision it holds and the two lines about them.
    expect(byScript.rows).toHaveLength(4);
    expect(report).toContain("Also: 1 relations put up,");
  });

  it("is said in words, on a dry run that writes nothing", async () => {
    const before = state();
    const report = await migrate(plan({ publish_edges: [seat()] }));
    expect(state()).toEqual(before);
    expect(report).toContain(
      "    put up Rada Nadzorcza, Wodociągi (2020-02-02)",
    );
    expect(remaining(report)).toEqual({ relationsUp: 1 });
  });

  it("brings „Inne” along to a run on a page with no party, as the dialog", async () => {
    anna({ parties: [] });
    relation("run", RUN, true);
    const { byScript, byHand } = await both({ publish_edges: [seat()] }, () =>
      press(publishRelations, { edge_ids: ["seat"], published: true }),
    );
    expect(byHand.page.parties).toEqual(["Inne"]);
    expect(byScript.page).toMatchObject({ parties: ["Inne"] });
    expect(byScript.page).not.toHaveProperty("partiesSource");
  });

  it.each<[string, Doc]>([
    ["seat", { source: "teryt9901", target: "waterworks" }],
    // A few jobs are stored so.
    ["employed", { source: "waterworks", target: "teryt9901" }],
  ])("goes up from a company's own page: %s", async (type, ends) => {
    const data = { type, ...ends };
    relation("seat", data);
    const step = {
      publish_edges: [seat({ name: null, start_date: null, ...data })],
    };
    const report = await migrate(plan(step, "waterworks"), "--commit");
    expect(edge("seat")).toHaveProperty("published", true);
    expect(report).toContain(`put up ${type}, Powiat zmyślony`);
    // Only that: the rest of a step is about a person.
    const both = { ...step, expect_parties: [], add_parties: ["PO"] };
    expect(await migrate(plan(both, "waterworks"))).toContain("not a person");
  });

  it("stays hidden from its company's page: a job goes with its person's", async () => {
    const step = plan({ publish_edges: [seat()] }, "waterworks");
    expect(await migrate(step)).toContain("SKIP seat: is not of this page");
  });

  it("does not come back up where the same step takes it off", async () => {
    const off = { edge: "seat", target: "waterworks", entry: "1", reason: "x" };
    const step = plan({ remove: [off], publish_edges: [seat()] });
    expect(await migrate(step, "--commit")).toContain("SKIP seat: was removed");
    expect(edge("seat")).toMatchObject({ deleted: true, published: false });
  });

  it("stays hidden on a page that is another person's by now", async () => {
    anna({ birthDate: "1970-07-07" });
    const born = (day: string | null) =>
      migrate(plan({ expect_birth_date: day, publish_edges: [seat()] }));
    expect(await born("1950-05-05")).toContain(
      "stores the birth date 1970-07-07 now, the review saw 1950-05-05",
    );
    expect(await born(null)).toContain("Skipped: 1.");
    expect(remaining(await born("1970-07-07"))).toEqual({ relationsUp: 1 });
  });

  it("is done where it is public already", async () => {
    const step = plan({ publish_edges: [seat()] });
    await migrate(step, "--commit");
    const once = state();
    const again = await migrate(step, "--commit");
    expect(state()).toEqual(once);
    expect(again).toContain("Already done: 1. Skipped: 0.");
  });

  describe("once the night has written it anew", () => {
    // It learned the end since, and wrote it onto the draft.
    const ended = { ...SEAT, source: "anna", end_date: "2021-01-01" };
    const step = { publish_edges: [seat({ end_date: "2021-01-01" })] };

    beforeEach(() => {
      change("edges/seat", ended);
      revision("seat", "edges", ended, {
        id: "newer",
        update_time: "2026-12-10T03:00:00.000Z",
      });
    });

    it("passes over the import's older snapshot, which is no proposal", async () => {
      await migrate(plan(step), "--commit");
      expect(edge("seat")).toMatchObject({ published: true });
      expect(edge("seat").revision_id).toMatchObject({ id: "newer" });
      expect(read("revisions/rev-seat")).toHaveProperty("status", "pending");
    });

    it("stays as it is while a person's older proposal waits", async () => {
      const asked = { ...SEAT, source: "anna", name: "Zarząd" };
      // One asked again after a first no is not stored as `proposal_...`.
      revision("seat", "edges", asked, {
        id: "again",
        update_user: "reader",
        update_automatic: false,
        update_time: "2026-12-05T10:00:00.000Z",
      });
      const before = state();
      const saw = { end_date: "2021-01-01" };
      const set_jobs = [correction({ end_date: "2022-02-02" }, saw)];
      for (const own of [step, { set_jobs }]) {
        const report = await migrate(plan(own), "--commit");
        expect(report).toContain("SKIP seat: the proposal again waits on it");
        expect(state()).toEqual(before);
      }
    });
  });

  describe("with a text and an article under it", () => {
    const said = { content: "Z ramienia gminy.", references: ["article"] };

    it("goes up as the review read it", async () => {
      relation("seat", { ...SEAT, ...said });
      await migrate(plan({ publish_edges: [seat(said)] }), "--commit");
      expect(edge("seat")).toMatchObject({ ...said, published: true });
    });

    it.each<[string, Doc, Doc]>([
      [
        "content Z ramienia gminy. now, the review saw Doradza gminie.",
        said,
        { ...said, content: "Doradza gminie." },
      ],
      [
        'references ["article"] now, the review saw ["other"]',
        said,
        { ...said, references: ["other"] },
      ],
      // One the plan says nothing of was not read.
      ["content Z ramienia gminy. now, the review saw none", said, {}],
      ["content none now, the review saw Z ramienia gminy.", {}, said],
    ])("stays hidden: %s", async (why, is, saw) => {
      relation("seat", { ...SEAT, ...is });
      const before = state();
      const step = plan({ publish_edges: [seat(saw)] });
      expect(await migrate(step, "--commit")).toContain(`SKIP seat: ${why}`);
      expect(state()).toEqual(before);
    });
  });

  it.each<[string, () => void]>([
    ["no such relation", () => stored.delete("edges/seat")],
    ["was removed", () => change("edges/seat", { deleted: true })],
    ["is not of this page", () => change("edges/seat", { source: "ewa" })],
    [
      "start_date 2019-01-01 now, the review saw 2020-02-02",
      () => change("edges/seat", { start_date: "2019-01-01" }),
    ],
    [
      "name Zarząd now, the review saw Rada Nadzorcza",
      () => change("edges/seat", { name: "Zarząd" }),
    ],
    [
      "end_date 2021-01-01 now, the review saw none",
      () => change("edges/seat", { end_date: "2021-01-01" }),
    ],
    [
      "target hospital now, the review saw waterworks",
      () => change("edges/seat", { target: "hospital" }),
    ],
    [
      "Wodociągi is not public",
      () => change("nodes/waterworks", { published: false }),
    ],
    [
      "Anna Zmyślona is not public",
      () => change("nodes/anna", { published: false }),
    ],
    [
      "the proposal asked waits on it",
      () => proposal("seat", { name: "Zarząd" }),
    ],
    [
      "was hidden by a person",
      () =>
        stored.set("audit/1", {
          action: "unpublish",
          target_id: "seat",
          user: "owner",
          at: "2026-12-28",
        }),
    ],
  ])("stays hidden: %s", async (why, edit) => {
    edit();
    const before = state();
    const report = await migrate(plan({ publish_edges: [seat()] }), "--commit");
    expect(report).toContain(`SKIP seat: ${why}`);
    expect(report).toContain("Already done: 0. Skipped: 1.");
    expect(state()).toEqual(before);
  });
});

describe("a party to add", () => {
  const add = (own: Doc = {}) => ({
    expect_parties: ["PO"],
    add_parties: ["PSL"],
    ...own,
  });

  /** What the tag menu sends for these tags. */
  const menu = (
    full: string[],
    pale: string[] = [],
    backed: string[] = [],
  ) => ({
    node_id: "anna",
    apply: true,
    ...statedPartyFields(
      node(),
      partyFieldsFor(node(), { full, pale }, backed),
    ),
  });

  it("stays through the night on a list no person has pinned", async () => {
    const report = await migrate(plan(add()), "--commit");
    expect(node().parties).toEqual(["PO", "PSL"]);
    expect(node()).not.toHaveProperty("partiesSource");
    // The night knows of PO alone.
    const night = partiesAfterImport(node().parties as string[], ["PO"]);
    expect(night).toEqual(["PO", "PSL"]);
    // It is somebody's word, unlike a list that follows from the runs.
    expect(revisionOf("nodes/anna")).toMatchObject({
      status: "approved",
      update_automatic: false,
    });
    expect(report).toContain('parties ["PO"] -> ["PO","PSL"]');
    expect(report).toContain("Pinned lists changed: 0. By an --undo of it: 0.");
    expect(remaining(await migrate(plan(add())))).toEqual({});
  });

  it("stays on a pinned list as pinned, and is one of the ten", async () => {
    anna({ partiesSource: "manual" });
    const report = await migrate(plan(add()), "--commit");
    expect(node()).toMatchObject({
      parties: ["PO", "PSL"],
      partiesSource: "manual",
    });
    expect(report).toContain('parties ["PO"] -> ["PO","PSL"], pinned');
    expect(report).toContain("Pinned lists changed: 1. By an --undo of it: 1.");
  });

  it.each<[string, Doc, () => Doc]>([
    ["a full tag", {}, () => menu(["PO", "PSL"])],
    [
      "a pale one",
      { add_parties: [], add_connected_parties: ["PSL"] },
      () => menu(["PO"], ["PSL"]),
    ],
    [
      "a party of their own made a pale one",
      { add_parties: [], add_connected_parties: ["PO"] },
      () => menu([], ["PO"]),
    ],
    [
      "both, and the main party",
      {
        add_connected_parties: ["PiS"],
        expect_main_party: "PO",
        set_main_party: "PSL",
      },
      () => ({ ...menu(["PO", "PSL"], ["PiS"]), mainParty: "PSL" }),
    ],
  ])("leaves the tags the menu leaves: %s", async (_, own, body) => {
    anna({ mainParty: "PO" });
    const { byScript, byHand } = await both(add(own), () =>
      press(editPage, body()),
    );
    const tags = ({
      parties,
      mainParty,
      connectedParties,
      confirmedParties,
    }: Doc) => ({ parties, mainParty, connectedParties, confirmedParties });
    expect(tags(byScript.page)).toEqual(tags(byHand.page));
  });

  it("is pinned as a tie where it was their own", async () => {
    const tie = { add_parties: [], add_connected_parties: ["PO"] };
    await migrate(plan(add(tie)), "--commit");
    expect(node()).toMatchObject({
      parties: [],
      connectedParties: ["PO"],
      partiesSource: "manual",
    });
    // The night knows of it as their own.
    expect(partiesAfterImport([], ["PO"])).toEqual(["PO"]);
  });

  it("is drawn full where PKW names only a backing by it", async () => {
    relation("run", { ...RUN, party: "PO", backing_parties: ["PSL"] }, true);
    const { byScript, byHand } = await both(add(), () =>
      press(editPage, menu(["PO", "PSL"], [], ["PSL"])),
    );
    expect(byHand.page.confirmedParties).toEqual(["PSL"]);
    expect(byScript.page.confirmedParties).toEqual(["PSL"]);
  });

  it("takes the place of one that comes off, pinned only where the plan says", async () => {
    anna({ mainParty: "PO" });
    const swap = add({ drop_parties: ["PO"], pin_parties: false });
    await migrate(plan(swap), "--commit");
    expect(node()).toMatchObject({ parties: ["PSL"], mainParty: "" });
    expect(node()).not.toHaveProperty("partiesSource");
    expect(await migrate(plan(swap))).toContain("Already done: 1. Skipped: 0.");
  });

  it("chooses a main party for good: the night would choose its own", async () => {
    const main = { expect_main_party: null, set_main_party: "PSL" };
    await migrate(plan(add(main)), "--commit");
    expect(node()).toMatchObject({
      mainParty: "PSL",
      partiesSource: "manual",
    });
  });

  it("keeps for good a main party the night has chosen already", async () => {
    const held = { parties: ["PO", "PSL"], mainParty: "PSL" };
    anna(held);
    const step = plan({
      expect_parties: ["PO", "PSL"],
      expect_main_party: "PSL",
      set_main_party: "PSL",
    });
    const report = await migrate(step, "--commit");
    expect(node()).toMatchObject({ ...held, partiesSource: "manual" });
    expect(report).toContain("Already done: 0. Skipped: 0.");
    expect(await migrate(step)).toContain("Already done: 1. Skipped: 0.");
  });

  it.each<[string, Doc, Doc]>([
    ["PiS now, the review saw PO", { parties: ["PiS"] }, {}],
    [
      "the main one is PiS now, the review saw PO",
      { parties: ["PO", "PiS"], mainParty: "PiS" },
      {
        expect_parties: ["PO", "PiS"],
        expect_main_party: "PO",
        set_main_party: "PSL",
      },
    ],
    [
      "PiS is none of them",
      {},
      { expect_main_party: null, set_main_party: "PiS" },
    ],
  ])("is not added: %s", async (why, held, own) => {
    anna(held);
    const before = state();
    const report = await migrate(plan(add(own)), "--commit");
    expect(report).toContain(`SKIP the parties: ${why}`);
    expect(report).toContain("Already done: 0. Skipped: 1.");
    expect(state()).toEqual(before);
  });
});

describe("a job to correct", () => {
  beforeEach(() => relation("seat", SEAT, true));

  it("is left as the relation dialog leaves it", async () => {
    const set = { name: "Zarząd", start_date: "2020-03-03", end_date: "2021" };
    const { report, byScript, byHand } = await both(
      { set_jobs: [correction(set)] },
      () => press(correctRelation, { edge_id: "seat", ...set }),
    );
    expect(byScript.rows).toEqual(byHand.rows);
    expect(edge("seat")).toMatchObject({ ...set, published: true });
    expect(revisionOf("edges/seat")).toMatchObject({
      status: "approved",
      update_automatic: false,
    });
    expect(report).toContain(
      "correct Rada Nadzorcza, Wodociągi (2020-02-02): " +
        "name Rada Nadzorcza -> Zarząd, start_date 2020-02-02 -> 2020-03-03, " +
        "end_date none -> 2021",
    );
    expect(report).toContain(" 1 jobs corrected,");
  });

  it("is open again with its end taken off, and hidden if it was", async () => {
    relation("seat", { ...SEAT, end_date: "2021-01-01" });
    const reopened = correction({ end_date: "" }, { end_date: "2021-01-01" });
    const { report, byScript, byHand } = await both(
      { set_jobs: [reopened] },
      () => press(correctRelation, { edge_id: "seat", end_date: "" }),
    );
    expect(byScript.rows).toEqual(byHand.rows);
    expect(edge("seat")).toMatchObject({ end_date: "", published: false });
    expect(report).toContain("end_date 2021-01-01 -> none");
    // The night's check for lost fields reads one that is there.
    expect(revisionOf("edges/seat").data).toHaveProperty("end_date", "");

    const once = state();
    const again = await migrate(plan({ set_jobs: [reopened] }), "--commit");
    expect(state()).toEqual(once);
    expect(again).toContain("Already done: 1. Skipped: 0.");
  });

  it.each<[string, () => void]>([
    ["was removed", () => change("edges/seat", { deleted: true })],
    ["type mentions now", () => change("edges/seat", { type: "mentions" })],
    [
      "is not of this page",
      () => change("edges/seat", { source: "ewa", target: "anna" }),
    ],
    [
      "end_date 2022-02-02 now, the review saw none",
      () => change("edges/seat", { end_date: "2022-02-02" }),
    ],
    [
      "the proposal asked waits on it",
      () => proposal("seat", { end_date: "2022-02-02" }),
    ],
  ])("stays: %s", async (why, edit) => {
    edit();
    const before = state();
    const report = await migrate(
      plan({ set_jobs: [correction({ end_date: "2021-01-01" })] }),
      "--commit",
    );
    expect(report).toContain(why);
    expect(report).toContain("Already done: 0. Skipped: 1.");
    expect(state()).toEqual(before);
  });
});

describe("a proposal to settle", () => {
  const committee = { committee: { from: null, to: "KWW Zmyśleni" } };
  const approve = plan({ settle: [verdict(committee)] });
  const reject = {
    settle: [verdict(committee, { verdict: "reject", reason: REASON })],
  };

  beforeEach(() => {
    relation("run", RUN, true);
    proposal("run", { committee: "KWW Zmyśleni" });
  });

  it("is approved, and its author mailed, as by the button", async () => {
    const { report, byScript, byHand } = await both(
      { settle: [verdict(committee)] },
      () => press(approveProposal, { revision_id: "asked" }, REVIEWER),
    );
    expect(byScript.rows).toEqual(byHand.rows);
    expect(edge("run")).toMatchObject({
      committee: "KWW Zmyśleni",
      published: true,
    });
    // The verdict is a person's, on the proposal and in the log.
    expect(read("revisions/asked")).toHaveProperty("review_user", REVIEWER);
    expect(all("audit")).toMatchObject([{ action: "approve", user: REVIEWER }]);
    expect(all("mail")).toMatchObject([
      {
        to: ["reader@example.com"],
        message: { subject: "Zatwierdzono Twoją zmianę w „Anna Zmyślona”" },
      },
    ]);
    expect(report).toContain(
      "approve asked on Rada powiatu, Powiat zmyślony (2018-01-01): " +
        "committee none -> KWW Zmyśleni. Its author is mailed",
    );
    expect(report).toContain("mail about asked: sent");
    expect(report).toContain(
      " 1 proposals approved, 0 rejected (authors to mail: 1)",
    );
  });

  it("is rejected with its reason, as by the button", async () => {
    const no = { revision_id: "asked", reason: REASON };
    const { byScript, byHand } = await both(reject, () =>
      press(rejectProposal, no, REVIEWER),
    );
    expect(byScript.rows).toEqual(byHand.rows);
    expect(edge("run")).not.toHaveProperty("committee");
    expect(read("revisions/asked")).toMatchObject({
      status: "rejected",
      reject_reason: REASON,
      review_user: REVIEWER,
    });
    expect(JSON.stringify(all("mail"))).toContain(`Powód: ${REASON}`);
  });

  it("mails nobody about a verdict that could not be written", async () => {
    committing = async () => {
      throw new Error("connection lost");
    };
    const before = new Map(stored);
    await expect(migrate(approve, "--commit")).rejects.toThrow("lost");
    expect(stored).toEqual(before);
  });

  it.each<[string, boolean, string[]]>([
    ["the party of the run it is about", true, ["PO", "PSL"]],
    ["no party of a hidden run", false, ["PO"]],
  ])("gives the page %s, as the button", async (_, shows, parties) => {
    relation("run", RUN, shows);
    proposal("run", { party: "PSL" });
    const { byScript, byHand } = await both(
      { settle: [verdict({ party: { from: null, to: "PSL" } })] },
      () => press(approveProposal, { revision_id: "asked" }),
    );
    expect(byHand.page.parties).toEqual(parties);
    expect(byScript.page.parties).toEqual(parties);
    // Which follows from the run, so the list stays the night's.
    expect(byScript.page).not.toHaveProperty("partiesSource");
  });

  it.each<[string, Doc]>([
    ["an import's", { update_automatic: true }],
    ["the reviewer's own", { update_user: REVIEWER }],
  ])("mails nobody about %s", async (_, own) => {
    proposal("run", { committee: "KWW Zmyśleni" }, own);
    const report = await migrate(approve, "--commit");
    expect(edge("run")).toHaveProperty("committee", "KWW Zmyśleni");
    expect(all("mail")).toEqual([]);
    expect(report).toContain("(authors to mail: 0)");
    expect(report).not.toContain("mailed");
  });

  it("says what became of a mail that is not sent", async () => {
    proposal(
      "run",
      { committee: "KWW Zmyśleni" },
      { update_user: "unverified" },
    );
    const report = await migrate(approve, "--commit");
    expect(all("mail")).toEqual([]);
    expect(report).toContain("mail about asked: unverified-address");
  });

  it("writes and mails nothing on a dry run, which says who would be", async () => {
    const before = new Map(stored);
    const report = await migrate(approve);
    expect(stored).toEqual(before);
    expect(report).toContain("Its author is mailed");
    expect(remaining(report)).toEqual({ proposals: 1 });
  });

  it("is done once settled so, with no second mail", async () => {
    await migrate(approve, "--commit");
    const once = new Map(stored);
    const again = await migrate(approve, "--commit");
    expect(stored).toEqual(once);
    expect(again).toContain("Already done: 1. Skipped: 0.");
  });

  it("is about the page too, with the rest of the step over it", async () => {
    const edited = {
      content: "radna",
      parties: ["PO", "PSL"],
      partiesSource: "manual",
    };
    proposal("anna", edited);
    const changes = {
      content: { from: "", to: "radna" },
      parties: { from: ["PO"], to: ["PO", "PSL"] },
      partiesSource: { from: null, to: "manual" },
    };
    const article = "https://pl.wikipedia.org/wiki/Anna_Zmyślona";
    const report = await migrate(
      plan({
        settle: [verdict(changes, { on: "anna" })],
        expect_wikipedia: null,
        set_wikipedia: article,
      }),
      "--commit",
    );
    expect(node()).toMatchObject({ ...edited, wikipedia: article });
    expect(read("revisions/asked")).toHaveProperty("status", "approved");
    expect(report).toContain(
      "approve asked on the page: content none -> radna",
    );
  });

  it("does not have the last word where the step says otherwise", async () => {
    const actress = "https://pl.wikipedia.org/wiki/Anna_Zmyślona_(aktorka)";
    const wrong = { wikipedia: actress, wikipediaSource: "manual" };
    proposal("anna", { ...wrong, content: "Radna gminy" });
    const changes = {
      wikipedia: { from: null, to: actress },
      wikipediaSource: { from: null, to: "manual" },
      content: { from: null, to: "Radna gminy" },
    };
    const step = plan({
      settle: [verdict(changes, { on: "anna" })],
      // What the page says before the proposal, and is to go on saying.
      expect_wikipedia: null,
      set_wikipedia: "",
    });
    const report = await migrate(step, "--commit");
    expect(node()).toMatchObject({ wikipedia: "", content: "Radna gminy" });
    expect(report).toContain(`Wikipedia ${actress} -> none`);
    expect(await migrate(step)).toContain("Already done: 2. Skipped: 0.");
  });

  it.each<[string, () => void]>([
    [
      "rejected already",
      () => change("revisions/asked", { status: "rejected" }),
    ],
    ["no such proposal on run", () => stored.delete("revisions/asked")],
    [
      "no such proposal on run",
      () => change("revisions/asked", { node_id: "x" }),
    ],
    [
      "not what the review saw: committee none -> KWW Inni",
      () => proposal("run", { committee: "KWW Inni" }),
    ],
    [
      "not what the review saw: committee KWW Dawni -> KWW Zmyśleni",
      () => change("edges/run", { committee: "KWW Dawni" }),
    ],
    [
      "it does not change committee",
      () => change("edges/run", { committee: "KWW Zmyśleni" }),
    ],
    // It is from before the run was known to be won.
    [
      "not what the review saw: elected true -> none",
      () => change("edges/run", { elected: true }),
    ],
    ["run was removed", () => change("edges/run", { deleted: true })],
    ["run is not of this page", () => change("edges/run", { source: "ewa" })],
    [
      "Powiat zmyślony is not public",
      () => change("nodes/teryt9901", { published: false }),
    ],
  ])("is left waiting: %s", async (why, edit) => {
    edit();
    const before = new Map(stored);
    const report = await migrate(approve, "--commit");
    expect(report).toContain(`SKIP asked: `);
    expect(report).toContain(why);
    expect(report).toContain("Already done: 0. Skipped: 1.");
    expect(stored).toEqual(before);
  });

  it("is settled on its person's page, not its region's", async () => {
    const step = plan({ settle: [verdict(committee)] }, "teryt9901");
    expect(await migrate(step)).toContain(
      "SKIP asked: run is not of this page",
    );
  });

  it("is not approved where it asks for a removal", async () => {
    proposal("run", { deleted: true });
    const asks = { deleted: { from: null, to: true } };
    const before = new Map(stored);
    const step = plan({ settle: [verdict(asks)] });
    expect(await migrate(step, "--commit")).toContain("it asks for a removal");
    expect(stored).toEqual(before);
    // Nor is one that does taken for one that changes nothing.
    expect(await migrate(plan({ settle: [verdict({})] }))).toContain(
      "not what the review saw: deleted none -> true",
    );
  });

  it("is one of two about a run: the second would undo the first", async () => {
    proposal("run", { elected: true }, { id: "won" });
    const won = verdict(
      { elected: { from: null, to: true } },
      { revision: "won" },
    );
    const before = new Map(stored);
    const settle = async (second: Doc) => {
      stored = new Map(before);
      const step = { settle: [verdict(committee), second] };
      return migrate(plan(step), "--commit");
    };
    expect(await settle(won)).toContain(
      "SKIP won: another proposal on run is approved before it",
    );
    expect(edge("run")).toHaveProperty("committee", "KWW Zmyśleni");
    // Not where only what it is about is approved, nor where it is rejected.
    await settle({ ...won, set: { elected: true } });
    expect(edge("run")).toMatchObject({
      committee: "KWW Zmyśleni",
      elected: true,
      revision_id: { id: "won" },
    });
    await settle({ ...won, verdict: "reject", reason: REASON });
    expect(read("revisions/asked")).toHaveProperty("status", "approved");
    expect(read("revisions/won")).toHaveProperty("status", "rejected");
  });
});

describe("a proposal filed over an older page", () => {
  /** The page has gained a birth date and a party since. */
  const now = { birthDate: "1970-07-07", parties: ["PO", "PSL"] };
  const changes = {
    birthDate: { from: "1970-07-07", to: null },
    parties: { from: ["PO", "PSL"], to: ["PO"] },
    content: { from: null, to: "Radna gminy" },
  };
  const approve = (set?: Doc) =>
    plan({ settle: [verdict(changes, { on: "anna", set })] });

  beforeEach(() => {
    anna(now);
    proposal("anna", { content: "Radna gminy", parties: ["PO"] });
    const { data, ...asked } = read("revisions/asked") as { data: Doc };
    const { birthDate: _birthDate, ...older } = data;
    stored.set("revisions/asked", { ...asked, data: older });
  });

  it("takes off what the review agreed to lose, as the button once told so", async () => {
    const settle = [verdict(changes, { on: "anna" })];
    const press_ = (own: Doc = {}) =>
      press(approveProposal, { revision_id: "asked", ...own }, REVIEWER);
    await expect(press_()).rejects.toMatchObject({
      data: { erased: [{ field: "birthDate" }] },
    });
    const { byScript, byHand } = await both({ settle }, () =>
      press_({ overwriteNewer: ["birthDate"] }),
    );
    expect(byScript.rows).toEqual(byHand.rows);
    expect(node()).not.toHaveProperty("birthDate");
  });

  it("is approved for the fields the plan names, and no other", async () => {
    const before = state();
    const report = await migrate(approve({ content: "radna" }), "--commit");
    expect(node()).toMatchObject({ ...now, content: "radna" });
    // The page says what its approved revision says, as after any approval.
    const { data, ...asked } = revisionOf("nodes/anna");
    expect(asked).toMatchObject({ status: "approved", update_user: "reader" });
    const says = { type: "person", name: "Anna Zmyślona", ...now };
    expect(data).toEqual({ ...says, content: "radna" });
    expect(report).toContain(
      "approve asked on the page, for this alone: content none -> radna. " +
        "Its author is mailed",
    );
    expect(all("mail")).toHaveLength(1);
    // The author's own words come back with the rest.
    await undo("--commit");
    expect(state()).toEqual(before);
  });

  it("is thanked for where the page says it already", async () => {
    const report = await migrate(approve({}), "--commit");
    expect(node()).toMatchObject(now);
    expect(node()).not.toHaveProperty("content");
    expect(read("revisions/asked")).toHaveProperty("status", "approved");
    expect(report).toContain("for this alone: no change. Its author is mailed");
  });
});

describe("the mails about proposals", () => {
  /** Runs of one committee each, one proposal on every one. */
  const settle = (...runs: string[]) =>
    runs.map((id) => {
      relation(id, RUN, true);
      proposal(id, { committee: "KWW Zmyśleni" }, { id: `about-${id}` });
      const changes = { committee: { from: null, to: "KWW Zmyśleni" } };
      return verdict(changes, { revision: `about-${id}`, on: id });
    });

  it("leave no faster than Mailgun takes them", async () => {
    await migrate(plan({ settle: settle("one", "two") }), "--commit");
    expect(all("mail")).toHaveLength(2);
    // Twenty in 50 seconds, as the campaigns' batches go.
    expect(pause.mock.calls).toEqual([[2500], [2500]]);
  });

  it("are not lost: a run that cannot read accounts writes nothing", async () => {
    const step = plan({ settle: settle("one") });
    account.mockRejectedValue(new Error("no permission"));
    const why = "the reviewer's account cannot be read: no permission";
    const before = new Map(stored);
    await expect(migrate(step, "--prod", "--commit")).rejects.toThrow(why);
    expect(stored).toEqual(before);
    expect(await migrate(step, "--prod")).toContain(
      `--commit would refuse now: ${why}`,
    );
  });

  it("are no matter to a plan that mails nobody", async () => {
    account.mockRejectedValue(new Error("no permission"));
    today.mockResolvedValue({ leftToday: 0 });
    relation("seat", SEAT);
    await migrate(plan({ publish_edges: [seat()] }), "--prod", "--commit");
    expect(edge("seat")).toHaveProperty("published", true);
  });

  it("stop the run once a day's are out, for another day", async () => {
    page("ewa", { type: "person", name: "Ewa Inna" });
    const { reviewer, pages } = plan({ settle: settle("one", "two", "three") });
    relation("seat", { ...SEAT, source: "ewa" });
    const [ewa] = plan(
      { publish_edges: [seat({ source: "ewa" })] },
      "ewa",
    ).pages;
    const both = { reviewer, pages: [...pages, ewa] };
    const stopped = (mails: number) =>
      `Stopped: the site has sent a day's mails, ${mails} of them from here.`;
    expect(await migrate(both, "--commit")).toContain(stopped(3));
    expect(edge("seat")).toHaveProperty("published", false);

    // Run again the same day.
    today.mockResolvedValueOnce({ leftToday: 0 });
    expect(await migrate(both, "--commit")).toContain(stopped(0));
    expect(edge("seat")).toHaveProperty("published", false);

    await migrate(both, "--commit");
    expect(edge("seat")).toHaveProperty("published", true);
    expect(all("mail")).toHaveLength(3);
  });
});

describe("a page to hide", () => {
  const step = { unpublish: true };
  const hold = () => read("declarationPublications/anna");

  beforeEach(() => {
    relation("seat", SEAT, true);
    // Somebody published the page by hand, which closed its hold.
    stored.set("declarationPublications/anna", {
      status: "published",
      handPublished: { uid: REVIEWER, held: "two_places" },
    });
  });

  it("is left as the button leaves it, and waits for an admin again", async () => {
    const { byScript, byHand } = await both(step, () =>
      press(publishPage, { node_id: "anna", published: false }),
    );
    expect(byScript.rows).toEqual(byHand.rows);
    expect(node()).toHaveProperty("published", false);
    expect(edge("seat")).toHaveProperty("published", false);
    expect(hold()).toMatchObject({ status: "held", reason: "two_places" });
  });

  it("comes back with --undo, and waits no more", async () => {
    await migrate(plan(step));
    expect(hold()).toHaveProperty("status", "published");
    await migrate(plan(step), "--commit");
    await undo("--commit");
    expect(node()).toHaveProperty("published", true);
    expect(hold()).toHaveProperty("status", "published");
  });
});

describe("a Wikipedia link", () => {
  const article = "https://pl.wikipedia.org/wiki/Anna_Zmyślona";

  it.each([
    [null, article],
    [article, ""],
  ])(
    "is set and taken off as an admin's edit does: %s -> %s",
    async (was, now) => {
      anna(was ? { wikipedia: was } : {});
      const step = { expect_wikipedia: was, set_wikipedia: now };
      const { report, byScript, byHand } = await both(step, () =>
        press(editPage, { node_id: "anna", apply: true, wikipedia: now }),
      );
      const link = ({ wikipedia, wikipediaSource }: Doc) => ({
        wikipedia,
        wikipediaSource,
      });
      expect(link(byScript.page)).toEqual(link(byHand.page));
      expect(link(byScript.page)).toEqual({
        wikipedia: now,
        wikipediaSource: "manual",
      });
      expect(report).toContain(
        `Wikipedia ${was ?? "none"} -> ${now || "none"}`,
      );
    },
  );

  it("stays where it is another one than the review saw", async () => {
    anna({ wikipedia: `${article}_(aktorka)` });
    const before = state();
    const step = { expect_wikipedia: null, set_wikipedia: article };
    const report = await migrate(plan(step), "--commit");
    expect(report).toContain("(aktorka) now, the review saw none");
    expect(state()).toEqual(before);
  });
});

describe("a namesake's register link with none to put in its place", () => {
  const link = "https://rejestr.io/osoby/11111111";
  const step = {
    expect_link: link,
    set_link: "",
    expect_birth_date: "1969-09-09",
    set_birth_date: "1971-01-01",
  };
  const says = ({ rejestrIo, birthDate }: Doc) => ({ rejestrIo, birthDate });

  beforeEach(() => anna({ rejestrIo: link, birthDate: "1969-09-09" }));

  it("comes off as an admin's edit takes it off", async () => {
    const { report, byScript, byHand } = await both(step, () =>
      press(editPage, {
        node_id: "anna",
        apply: true,
        rejestrIo: "",
        birthDate: "1971-01-01",
      }),
    );
    expect(says(byScript.page)).toEqual(says(byHand.page));
    expect(says(byScript.page)).toEqual({
      rejestrIo: "",
      birthDate: "1971-01-01",
    });
    expect(report).toContain(`link ${link} -> none`);
    expect(report).toContain("Wrote: 1 links, 1 birth dates,");
  });

  it("is off for a second run, and back with --undo", async () => {
    const before = state();
    await migrate(plan(step), "--commit");
    const again = await migrate(plan(step));
    expect(remaining(again)).toEqual({});
    expect(again).toContain("Already done: 2. Skipped: 0.");
    await undo("--commit");
    expect(state()).toEqual(before);
  });

  it("stays on a page that names no birth date", () => {
    // The next upload would match that page by its name and link it again.
    const { set_birth_date: _own, ...undated } = step;
    const parse = (own: Doc) => planSchema.parse(plan(own));
    expect(() => parse(undated)).not.toThrow();
    expect(() => parse({ ...undated, expect_birth_date: null })).toThrow(
      "needs its person's birth date",
    );
    expect(() => parse({ expect_link: link, set_link: "" })).toThrow(
      "needs its person's birth date",
    );
  });
});

/** A step with every kind of fix, on relations that need more than one. */
function everyFix(): Doc {
  anna({ parties: [], wikipedia: "https://pl.wikipedia.org/wiki/Ktoś" });
  relation("run", RUN, true);
  proposal("run", { party: "PSL" });
  relation("seat", SEAT);
  proposal("seat", { end_date: "2021-01-01" }, { id: "ended" });
  relation("old", { ...SEAT, start_date: "2010-01-01" }, true);
  proposal("old", { name: "" }, { id: "wrong" });
  return plan({
    settle: [
      verdict({ party: { from: null, to: "PSL" } }),
      verdict(
        { end_date: { from: null, to: "2021-01-01" } },
        { revision: "ended", on: "seat" },
      ),
      verdict(
        { name: { from: "Rada Nadzorcza", to: null } },
        { revision: "wrong", on: "old", verdict: "reject", reason: REASON },
      ),
    ],
    set_jobs: [correction({ name: "Zarząd", start_date: "2020-03-03" })],
    publish_edges: [seat()],
    expect_parties: [],
    add_parties: ["Nowoczesna"],
    expect_wikipedia: "https://pl.wikipedia.org/wiki/Ktoś",
    set_wikipedia: "",
  });
}

describe("a page's fixes together", () => {
  it("go in order: proposals, corrections, what goes up, then the page", async () => {
    const step = everyFix();
    const report = await migrate(step, "--commit");
    // The correction is written over the approved proposal, and the job goes
    // up as corrected.
    expect(edge("seat")).toMatchObject({
      name: "Zarząd",
      start_date: "2020-03-03",
      end_date: "2021-01-01",
      published: true,
    });
    expect(revisionOf("edges/seat").data).toMatchObject({ name: "Zarząd" });
    expect(report).toContain(
      "put up Zarząd, Wodociągi (2020-03-03 - 2021-01-01)",
    );
    // The run's own party joins the one the plan adds, and leaves no „Inne”.
    expect(node()).toMatchObject({
      parties: ["Nowoczesna", "PSL"],
      wikipedia: "",
    });
    expect(report).toContain("Already done: 0. Skipped: 0.");
    expect(report).toContain(
      "Also: 1 relations put up, 1 jobs corrected, 2 proposals approved, " +
        "1 rejected (authors to mail: 3), 1 Wikipedia links.",
    );
    const again = await migrate(step);
    expect(remaining(again)).toEqual({});
    expect(again).toContain("Skipped: 0.");
  });

  it("leave what somebody else writes meanwhile", async () => {
    const step = everyFix();
    const stats = { nodeGroupSize: 4, isApproved: true, factsCount: 2 };
    committing = async () => {
      change("nodes/anna", { content: "radna", stats });
      change("edges/seat", { references: ["article"] });
    };
    await migrate(step, "--commit");
    expect(node()).toMatchObject({
      content: "radna",
      stats,
      parties: ["Nowoczesna", "PSL"],
    });
    expect(edge("seat")).toMatchObject({
      references: ["article"],
      name: "Zarząd",
      published: true,
    });
  });

  it("come back whole with --undo, but for the mails", async () => {
    const step = everyFix();
    const before = state();
    await migrate(step, "--commit");
    const mails = all("mail");
    expect(mails).toHaveLength(3);

    expect(await undo()).toContain("Skipped: 0.");
    const report = await undo("--commit");
    expect(report).toContain("Skipped: 0.");
    expect(state()).toEqual(before);
    expect(all("mail")).toEqual(mails);
    // The log keeps the verdicts, and no line about a revision that is gone.
    const lines = all("audit");
    expect(lines.filter(({ user }) => user === REVIEWER)).toHaveLength(3);
    const named = lines.flatMap(({ revision_id }) => revision_id ?? []);
    for (const id of named) expect(read(`revisions/${id}`)).toBeDefined();

    // The plan can go again, and mails nobody twice.
    vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));
    expect(await migrate(step, "--commit")).toContain("duplicate");
    expect(all("mail")).toEqual(mails);
  });

  it("stay where somebody has changed what they left", async () => {
    await migrate(everyFix(), "--commit");
    change("edges/seat", { end_date: "2022-02-02" });
    const report = await undo("--commit");
    expect(report).toContain("SKIP edges/seat: changed since");
    expect(edge("seat")).toHaveProperty("published", true);
    expect(edge("run")).not.toHaveProperty("party");
    expect(node().parties).toEqual([]);
  });

  it("leave a refused page as it was, and count what it leaves undone", async () => {
    const step = everyFix();
    change("nodes/anna", { wikipedia: "https://pl.wikipedia.org/wiki/Inna" });
    const before = new Map(stored);
    const report = await migrate(step, "--commit");
    expect(stored).toEqual(before);
    expect(report).toContain("Skipped: 5.");
  });
});
