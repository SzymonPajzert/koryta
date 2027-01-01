import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { main, planSchema } from "../../scripts/migrate/remove-namesake-jobs";

// The people, places and companies here are made up.

/**
 * A Firestore double over an in-memory map. What a run writes comes from the
 * site's own helpers, not from mocks of them, so what is checked is the
 * documents it leaves. A batch applies whole or not at all.
 */
const { FakeFieldValue, FakeTimestamp, importRunning, database } = vi.hoisted(
  () => {
    class FakeFieldValue {
      constructor(private left: unknown[] | null) {}
      isEqual = (other: unknown) =>
        other instanceof FakeFieldValue &&
        JSON.stringify(other.left) === JSON.stringify(this.left);
      private static GONE = new FakeFieldValue(null);
      static delete = () => FakeFieldValue.GONE;
      static arrayRemove = (...items: unknown[]) => new FakeFieldValue(items);
      static apply(data: Doc, changes: Doc): Doc {
        const next = { ...data };
        for (const [name, value] of Object.entries(changes)) {
          const [field, inner] = name.split(".") as [string, string?];
          if (inner) {
            next[field] = FakeFieldValue.apply(next[field] as Doc, {
              [inner]: value,
            });
          } else if (value === FakeFieldValue.GONE) {
            Reflect.deleteProperty(next, field);
          } else if (value instanceof FakeFieldValue) {
            next[field] = (next[field] as unknown[]).filter(
              (item) => !value.left!.includes(item),
            );
          } else {
            next[field] = value;
          }
        }
        return next;
      }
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
    }
    return {
      FakeFieldValue,
      FakeTimestamp,
      importRunning: vi.fn(async () => false),
      database: { current: null as unknown },
    };
  },
);

vi.mock("firebase-admin/firestore", () => ({
  Timestamp: FakeTimestamp,
  FieldValue: FakeFieldValue,
  getFirestore: () => database.current,
}));
vi.mock("firebase-admin/app", () => ({
  getApp: vi.fn(),
  initializeApp: vi.fn(),
}));
vi.mock("../../server/utils/jobs", () => ({
  peopleImportRunning: importRunning,
}));

type Doc = Record<string, unknown>;

const AUTHOR = "migration:remove-namesake-jobs";
let stored: Map<string, Doc>;
let ids: number;
let commits: number;
/** Makes the commits fail from this one on, as a lost connection would. */
let failFrom: number;
/** What somebody else does right before each commit. */
let meanwhile: () => void;
/** What somebody else does right after a document is read. */
let afterRead: (path: string) => void;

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
    afterRead(this.path);
    return {
      id: this.id,
      ref: this,
      exists: !!data,
      data: () => data && { ...data },
    };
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
          : op === "array-contains"
            ? ((data[field] ?? []) as unknown[]).includes(value)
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
        stored.set(path, FakeFieldValue.apply(stored.get(path)!, data)),
      ),
    delete: ({ path }: Ref) => writes.push(() => stored.delete(path)),
    commit: async () => {
      if (++commits >= failFrom) throw new Error("connection lost");
      meanwhile();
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
};

const read = (path: string) => stored.get(path);
const node = (id: string) => stored.get(`nodes/${id}`);
const edge = (id: string) => stored.get(`edges/${id}`);
const isUp = (id: string) =>
  edge(id)?.published === true && edge(id)?.deleted !== true;
/** Every document but the audit log, some of which an undo leaves. */
const state = () =>
  Object.fromEntries(
    [...stored].filter(([path]) => !path.startsWith("audit/")),
  );
const paths = (start: string) =>
  [...stored.keys()].filter((path) => path.startsWith(start));

function change(path: string, fields: Doc) {
  stored.set(path, { ...stored.get(path), ...fields });
}

/** The revision a document points at. */
const revisionOf = (path: string) =>
  read((read(path)!.revision_id as Ref).path) as Doc & { data: Doc };

/** A public person, as an import wrote them. */
function person(id: string, name: string, own: Doc = {}) {
  const data = { type: "person", name, parties: ["PO"], ...own };
  stored.set(`nodes/${id}`, {
    ...data,
    published: true,
    revision_id: new Ref("revisions", `rev-${id}`),
    stats: { nodeGroupSize: 0, isApproved: true, factsCount: 0 },
  });
  stored.set(`revisions/rev-${id}`, revision(id, data, "nodes"));
}

const revision = (id: string, data: Doc, collection: string): Doc => ({
  node_id: id,
  collection,
  data,
  status: collection === "nodes" ? "approved" : "pending",
  update_user: "pipeline-people-import",
  update_automatic: true,
  update_time: "2026-12-01T03:00:00.000Z",
});

function relation(id: string, data: Doc, published: boolean) {
  stored.set(`edges/${id}`, { ...data, published });
  stored.set(`revisions/rev-${id}`, revision(id, data, "edges"));
}

/** A run of the page's in 2018, up unless it says not. */
function run(page: string, id: string, own: Doc = {}, published = true) {
  const data = {
    type: "election",
    name: "kandydatura",
    source: page,
    target: "teryt9901",
    position: "Rada powiatu",
    start_date: "2018-01-01",
    ...own,
  };
  relation(id, data, published);
}

/** A line of the audit log on who may see a relation. */
function audit(id: string, action: string, user: string, at: string) {
  const row = { action, target_id: id, user, at };
  stored.set(`audit/${paths("audit/").length}`, row);
}

/** A post at the waterworks, up unless it says not. */
function post(page: string, id: string, published = true) {
  const data = {
    type: "employed",
    name: "członek rady nadzorczej",
    source: page,
    target: "waterworks",
    start_date: "2020-02-02",
  };
  relation(id, data, published);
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
  writeFileSync(file, JSON.stringify({ pages: [], ...plan }));
  return command("--input", file, ...flags);
}

/** The receipts beside the plan, the newest last. */
const receipts = () =>
  readdirSync(folder)
    .filter((name) => name.includes("receipt"))
    .sort()
    .map((name) => join(folder, name));

const undo = (...flags: string[]) =>
  command("--undo", receipts().at(-1)!, ...flags);

/** The counts the dry run ends with. */
const remaining = (report: string) =>
  JSON.parse(/^Remaining to migrate: (.*)$/m.exec(report)![1]!) as Record<
    string,
    number
  >;

const page = (own: Doc) => ({
  pages: [{ page: "anna", expect_link: null, ...own }],
});

const fold = (own: Doc = {}) => ({
  edge: "bare",
  target: "teryt9901",
  into: "named",
  reason: "Duplikat. Ta sama kandydatura.",
  ...own,
});

/** The two pages of the merge as the review saw them. */
const reviewed = (duplicate: Doc = {}, survivor: Doc = {}) => {
  const page = { link: null, content: null };
  return {
    duplicate: {
      ...page,
      name: "Anna Maria Zmyślona",
      parties: ["PSL"],
      ...duplicate,
    },
    survivor: { ...page, name: "Anna Zmyślona", parties: ["PO"], ...survivor },
  };
};

/** Folds „anna-maria” into „anna”. */
const merge = (own: Doc = {}) => ({
  merges: [
    {
      duplicate: "anna-maria",
      survivor: "anna",
      reason: "Ta sama osoba.",
      expect: reviewed(),
      folds: [],
      parties: ["PO"],
      ...own,
    },
  ],
});

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-29T11:00:00Z"), toFake: ["Date"] });
  vi.stubEnv("FIRESTORE_EMULATOR_HOST", "nowhere");
  importRunning.mockReset().mockResolvedValue(false);
  folder = mkdtempSync(join(tmpdir(), "namesake-merges-"));
  database.current = db;
  stored = new Map();
  ids = 0;
  commits = 0;
  failFrom = Infinity;
  meanwhile = () => {};
  afterRead = () => {};
  for (const id of ["teryt9901", "teryt9902"]) {
    stored.set(`nodes/${id}`, { type: "region", name: id, published: true });
  }
  stored.set("nodes/waterworks", {
    type: "place",
    name: "Wodociągi",
    isPublic: true,
    published: true,
  });
  person("anna", "Anna Zmyślona");
});

afterEach(() => {
  rmSync(folder, { recursive: true });
  process.argv = argv;
  console.info = info;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("the plan format", () => {
  it("reads a plan from before the new kinds as one without them", () => {
    const plan = planSchema.parse(page({ drop_parties: ["PO"] }));
    expect(plan.merges).toEqual([]);
    expect(plan.pages[0]).toMatchObject({
      pin_parties: true,
      set_elected: [],
      folds: [],
    });
  });

  it("refuses a copy with a namesake's reason, or into itself", () => {
    // The night would keep the place's runs off the person.
    const namesake = fold({ reason: "Imiennik. Inna osoba." });
    expect(() => planSchema.parse(page({ folds: [namesake] }))).toThrow(
      "Duplikat.",
    );
    const itself = fold({ into: "bare" });
    expect(() => planSchema.parse(page({ folds: [itself] }))).toThrow(
      "no copy of itself",
    );
  });

  it("refuses a merge that does not say which parties stay", () => {
    const plan = { pages: [], ...merge({ parties: undefined }) };
    expect(() => planSchema.parse(plan)).toThrow("parties");
  });
});

describe("parties that are not to be pinned", () => {
  const drop = page({ drop_parties: ["PSL"], pin_parties: false });

  it("leaves the list to the night, in an automatic revision", async () => {
    person("anna", "Anna Zmyślona", {
      parties: ["PO", "PSL"],
      mainParty: "PSL",
    });
    const report = await migrate(drop, "--commit");

    expect(node("anna")).toMatchObject({ parties: ["PO"], mainParty: "" });
    expect(node("anna")).not.toHaveProperty("partiesSource");
    expect(revisionOf("nodes/anna")).toMatchObject({
      status: "approved",
      update_user: AUTHOR,
      update_automatic: true,
      data: { parties: ["PO"], mainParty: "" },
    });
    expect(report).toContain(" 1 party lists,");
    expect(report).toContain("Pinned lists changed: 0. By an --undo of it: 0.");
    expect(remaining(await migrate(drop)).parties).toBe(0);
  });

  it("names „Inne” where a run and a paid public post still show", async () => {
    person("anna", "Anna Zmyślona", { parties: ["PSL"] });
    post("anna", "seat");
    run("anna", "own", {}, false);
    run("anna", "namesake", { target: "teryt9902" });
    const off = {
      edge: "namesake",
      target: "teryt9902",
      year: "2018",
      office: "",
      reason: "Imiennik. Inny wiek.",
    };
    const plan = page({
      expect_parties: ["PSL"],
      drop_parties: ["PSL", "Inne"],
      pin_parties: false,
      remove_runs: [off],
    });
    await migrate(plan, "--commit");
    // The run that goes was the only one showing.
    expect(node("anna")!.parties).toEqual([]);

    person("anna", "Anna Zmyślona", { parties: ["PSL"] });
    change("edges/own", { published: true });
    await migrate(plan, "--commit");
    expect(node("anna")!.parties).toEqual(["Inne"]);
    const again = await migrate(plan);
    expect(remaining(again).parties).toBe(0);
    expect(again).toContain("Already done: 2. Skipped: 0.");
  });

  const namesake = {
    edge: "namesake",
    target: "teryt9901",
    year: "2018",
    office: "",
    reason: "Imiennik. Inny wiek.",
  };

  it("keeps a list that is another one than the review saw", async () => {
    person("anna", "Anna Zmyślona", { parties: ["PO", "PSL"] });
    run("anna", "namesake");
    const plan = page({
      ...drop.pages[0],
      expect_parties: ["PSL", "PO"],
      remove_runs: [namesake],
    });
    change("nodes/anna", { parties: ["PiS", "PSL"], partiesSource: "manual" });
    const report = await migrate(plan, "--commit");
    expect(report).toContain(
      "SKIP the parties: PiS, PSL now, the review saw PSL, PO",
    );
    expect(report).toContain(" 0 party lists,");
    expect(report).toContain("Skipped: 1.");
    expect(node("anna")!.parties).toEqual(["PiS", "PSL"]);
    expect(edge("namesake")).toHaveProperty("deleted", true);

    change("nodes/anna", { parties: ["PO", "PSL"] });
    await migrate(plan, "--commit");
    expect(node("anna")!.parties).toEqual(["PO"]);
    // The list is another one after the run, and there is nothing to skip.
    expect(await migrate(plan)).toContain("Already done: 2. Skipped: 0.");
  });

  it.each([true, false])(
    "keeps the list where a run that names a party stays, pinned or not: %s",
    async (pin_parties) => {
      person("anna", "Anna Zmyślona", { parties: ["PO", "PSL"] });
      run("anna", "namesake", { party: "PSL" });
      change("revisions/rev-namesake", { update_automatic: false });
      const plan = { drop_parties: ["PSL"], remove_runs: [namesake] };
      const before = state();
      const report = await migrate(page({ ...plan, pin_parties }), "--commit");
      expect(report).toContain("SKIP the parties: a run it goes with stays");
      expect(report).toContain("Already done: 0. Skipped: 2.");
      expect(state()).toEqual(before);
    },
  );

  it("keeps a pinned list pinned, and counts it before anything is written", async () => {
    person("anna", "Anna Zmyślona", {
      parties: ["PO", "PSL"],
      partiesSource: "manual",
    });
    expect(await migrate(drop)).toContain("Pinned lists changed: 1.");

    const report = await migrate(drop, "--commit");
    expect(node("anna")).toMatchObject({
      parties: ["PO"],
      partiesSource: "manual",
    });
    const lines = report.split("\n");
    const counted = lines.indexOf(
      "Before anything is written. Pinned lists changed: 1. By an --undo of it: 1.",
    );
    const written = lines.findIndex((line) => line.includes("parties [")); // the page's own line
    expect(counted).toBeGreaterThan(0);
    expect(written).toBeGreaterThan(counted);
  });

  it("counts a list the run pins only against its undo", async () => {
    person("anna", "Anna Zmyślona", {
      parties: ["PO", "PSL"],
      mainParty: "PSL",
    });
    const report = await migrate(page({ drop_parties: ["PSL"] }), "--commit");
    expect(node("anna")).toMatchObject({
      parties: ["PO"],
      partiesSource: "manual",
      mainParty: "",
    });
    expect(report).toContain("Pinned lists changed: 0. By an --undo of it: 1.");
    expect(await undo()).toContain("Pinned lists changed: 1.");
  });
});

describe("a result", () => {
  const lost = { edge: "won", target: "teryt9901", elected: false };

  it("is written as PKW has it, with the rest of the run", async () => {
    run("anna", "won", { elected: true, committee: "KWW Razem" });
    const before = edge("won")!;
    const report = await migrate(page({ set_elected: [lost] }), "--commit");

    expect(edge("won")).toEqual({
      ...before,
      elected: false,
      revision_id: expect.any(Ref),
    });
    const { data, ...filed } = revisionOf("edges/won");
    expect(filed).toMatchObject({ status: "approved", update_user: AUTHOR });
    expect(data).toMatchObject({ elected: false, committee: "KWW Razem" });
    expect(paths("audit/").map(read)).toMatchObject([
      { action: "approve", target_id: "won", user: AUTHOR },
    ]);
    expect(report).toContain(" 1 results,");

    const once = state();
    const again = await migrate(page({ set_elected: [lost] }), "--commit");
    expect(state()).toEqual(once);
    expect(again).toContain("Already done: 1. Skipped: 0.");
  });

  it("leaves what somebody else writes on the run meanwhile", async () => {
    run("anna", "won", { elected: true });
    meanwhile = () => change("edges/won", { references: ["article"] });
    await migrate(page({ set_elected: [lost] }), "--commit");
    expect(edge("won")).toMatchObject({
      elected: false,
      references: ["article"],
    });
  });

  it.each([
    ["already removed", () => change("edges/won", { deleted: true })],
    ["now at teryt9902", () => change("edges/won", { target: "teryt9902" })],
    [
      "a person wrote it",
      () => change("revisions/rev-won", { update_automatic: false }),
    ],
  ])("stays: %s", async (why, edit) => {
    run("anna", "won", { elected: true });
    edit();
    const before = state();
    const report = await migrate(page({ set_elected: [lost] }), "--commit");
    expect(report).toContain(why);
    expect(report).toContain("Already done: 0. Skipped: 1.");
    expect(state()).toEqual(before);
  });
});

describe("a second copy of a run", () => {
  const plan = page({ folds: [fold()] });

  beforeEach(() => {
    run("anna", "bare", { position: "" });
    run("anna", "named", { target: "teryt9902" }, false);
  });

  it("comes off as the run it copies goes up, in one commit", async () => {
    const report = await migrate(plan, "--commit");

    expect(commits).toBe(1);
    expect(edge("bare")).toMatchObject({
      deleted: true,
      delete_reason: "Duplikat. Ta sama kandydatura.",
      published: false,
    });
    expect(edge("named")).toMatchObject({
      published: true,
      revision_id: { id: "rev-named" },
    });
    expect(read("revisions/rev-named")).toMatchObject({
      status: "approved",
      review_user: AUTHOR,
    });
    expect(report).toContain(" 1 copies folded, 0 pages merged, 1 drafts");

    const once = state();
    const again = await migrate(plan, "--commit");
    expect(state()).toEqual(once);
    expect(again).toContain("Already done: 1. Skipped: 0.");
    expect(remaining(await migrate(plan)).copies).toBe(0);
  });

  it("is said to be all that names a win or a party", async () => {
    const full = { elected: true, position: "Wójt", party: "PO" };
    change("edges/bare", { ...full, committee: "KWW" });
    change("edges/named", { position: "Samorząd", committee: "KWW Razem" });
    expect(await migrate(plan)).toContain(
      "fold bare into named, put up. Only the copy said: elected, office, party",
    );
  });

  it("comes off a run that is up, or that only a script hid", async () => {
    audit("named", "unpublish", "migration:some-repair", "2026-12-29");
    expect(remaining(await migrate(plan)).copies).toBe(1);
    audit("named", "unpublish", "owner", "2026-12-29T01:00");
    expect(remaining(await migrate(plan)).copies).toBe(0);
    change("edges/bare", { published: false });
    expect(remaining(await migrate(plan)).copies).toBe(1);
  });

  it("comes off though a person wrote it, where the plan names them", async () => {
    const wrote = (own: Doc) =>
      change("revisions/rev-bare", { update_automatic: false, ...own });
    const named = (written_by: string) =>
      migrate(page({ folds: [fold({ written_by })] }));
    wrote({ update_user: "owner" });
    expect(remaining(await named("owner")).copies).toBe(1);
    expect(await named("reader")).toContain("a person wrote it (owner)");
    // Nobody on record is nobody the plan can name.
    wrote({ update_user: undefined });
    expect(remaining(await named("owner")).copies).toBe(0);
  });

  it("goes down again with a page the same step hides", async () => {
    await migrate(page({ folds: [fold()], unpublish: true }), "--commit");
    expect(node("anna")).toHaveProperty("published", false);
    expect(isUp("named")).toBe(false);
  });

  it("puts nothing up for a copy that was a draft", async () => {
    change("edges/bare", { published: false });
    await migrate(plan, "--commit");
    expect(edge("bare")).toHaveProperty("deleted", true);
    expect(isUp("named")).toBe(false);
  });

  it("goes up with its result corrected by the same step", async () => {
    const result = { edge: "named", target: "teryt9902", elected: false };
    await migrate(page({ folds: [fold()], set_elected: [result] }), "--commit");
    expect(edge("named")).toMatchObject({ published: true, elected: false });
    expect(revisionOf("edges/named").data).toHaveProperty("elected", false);
    expect(read("revisions/rev-named")).toHaveProperty("status", "pending");
  });

  it.each([
    ["named is not there", () => stored.delete("edges/named")],
    ["named was removed", () => change("edges/named", { deleted: true })],
    [
      "named is of type employed",
      () => change("edges/named", { type: "employed" }),
    ],
    ["named is on ewa", () => change("edges/named", { source: "ewa" })],
    [
      "named is of 2014",
      () => change("edges/named", { start_date: "2014-01-01" }),
    ],
    [
      "named is in a hidden region",
      () => change("nodes/teryt9902", { published: false }),
    ],
    [
      "a person wrote it",
      () => change("revisions/rev-bare", { update_automatic: false }),
    ],
    [
      "named was hidden by a person",
      () => {
        audit("named", "publish", "owner", "2026-12-28");
        audit("named", "unpublish", "owner", "2026-12-29");
      },
    ],
  ])("stays where %s", async (why, edit) => {
    edit();
    const before = state();
    const report = await migrate(plan, "--commit");
    expect(report).toContain(why);
    expect(report).toContain("Already done: 0. Skipped: 1.");
    expect(state()).toEqual(before);
  });
});

describe("a merge", () => {
  /** The page that goes has a post and a run the other holds as drafts, a
   * copy of a third, a run of its own, and a reader's vote. */
  beforeEach(() => {
    person("anna-maria", "Anna Maria Zmyślona", {
      parties: ["PSL"],
      partiesSource: "manual",
      mainParty: "PSL",
      birthDate: "1970-07-07",
    });
    post("anna-maria", "their-post");
    post("anna", "own-post", false);
    run("anna-maria", "their-run", { committee: "KWW Razem" });
    run("anna", "own-run", {}, false);
    run("anna-maria", "bare", { position: "", start_date: "2014-01-01" });
    run(
      "anna",
      "named",
      { target: "teryt9902", start_date: "2014-01-01" },
      false,
    );
    run("anna-maria", "their-own", { start_date: "2010-01-01" });
    stored.set("votes/anna-maria_reader", {
      nodeId: "anna-maria",
      userUid: "reader",
      categoryVotes: { interesting: 3 },
    });
  });

  const plan = merge({ folds: [fold()] });

  it("loses no public post or run, and shows none twice", async () => {
    const report = await migrate(plan, "--commit");

    expect(commits).toBe(2);
    expect(node("anna-maria")).toMatchObject({
      deleted: true,
      merged_into: "anna",
      published: false,
    });
    for (const id of ["own-post", "own-run", "named", "their-own"]) {
      expect(isUp(id)).toBe(true);
      expect(edge(id)).toHaveProperty("source", "anna");
    }
    for (const id of ["their-post", "their-run", "bare"]) {
      expect(edge(id)).toHaveProperty("deleted", true);
    }
    // The fuller run's committee is on the one that stays, and in the revision
    // it points at.
    expect(edge("own-run")).toHaveProperty("committee", "KWW Razem");
    expect(revisionOf("edges/own-run").data).toHaveProperty(
      "committee",
      "KWW Razem",
    );
    expect(read("votes/anna_reader")).toMatchObject({ nodeId: "anna" });
    expect(read("votes/anna-maria_reader")).toBeUndefined();
    expect(report).toContain(
      " 1 copies folded, 1 pages merged, 3 drafts put up,",
    );
  });

  it("keeps the reviewed parties, and carries no pin or main party of others", async () => {
    await migrate(plan, "--commit");
    // The page did not have to change its parties, only learn the birth date.
    expect(node("anna")).toMatchObject({
      parties: ["PO"],
      birthDate: "1970-07-07",
    });
    expect(node("anna")).not.toHaveProperty("partiesSource");
    expect(node("anna")).not.toHaveProperty("mainParty");
  });

  it("writes a list that differs, and says when it is a pinned one", async () => {
    change("nodes/anna", { partiesSource: "manual", mainParty: "PO" });
    const report = await migrate(
      merge({ folds: [fold()], parties: ["PSL"] }),
      "--commit",
    );
    expect(node("anna")).toMatchObject({
      parties: ["PSL"],
      partiesSource: "manual",
      mainParty: "",
    });
    expect(report).toContain('parties ["PO"] -> ["PSL"]');
    expect(report).toContain("Pinned lists changed: 1. By an --undo of it: 1.");
  });

  it("says on a dry run what the run then does, and nothing after it", async () => {
    const before = state();
    const dry = await migrate(plan);
    expect(state()).toEqual(before);
    expect(commits).toBe(0);
    expect(receipts()).toEqual([]);

    const line = (report: string) =>
      /(?:Would write|Wrote): (.*)/.exec(report)![1];
    expect(line(await migrate(plan, "--commit"))).toBe(line(dry));

    const once = state();
    const again = await migrate(plan);
    expect(new Set(Object.values(remaining(again)))).toEqual(new Set([0]));
    expect(again).toContain("Already done: 1. Skipped: 0.");
    await migrate(plan, "--commit");
    expect(state()).toEqual(once);
  });

  it("takes a copy a person wrote, where the plan names them", async () => {
    const owner = { update_automatic: false, update_user: "owner" };
    change("revisions/rev-bare", owner);
    expect(await migrate(plan)).toContain("bare: a person wrote it (owner)");
    const named = merge({ folds: [fold({ written_by: "owner" })] });
    await migrate(named, "--commit");
    expect(edge("bare")).toHaveProperty("deleted", true);
    expect(node("anna-maria")).toHaveProperty("merged_into", "anna");
  });

  it("follows the page steps, on a dry run too", async () => {
    // The step takes the run the merge would fold onto.
    const off = {
      edge: "own-run",
      target: "teryt9901",
      year: "2018",
      office: "",
      reason: "Imiennik. Inny wiek.",
    };
    const both = { ...page({ remove_runs: [off] }), ...plan };
    expect(await migrate(both)).toContain("2 drafts put up");
    await migrate(both, "--commit");
    expect(edge("their-run")).toMatchObject({
      source: "anna",
      published: true,
    });
  });

  it("carries on after a run cut short between its two commits", async () => {
    const before = state();
    failFrom = 2;
    await expect(migrate(plan, "--commit")).rejects.toThrow("connection lost");
    expect(edge("bare")).toHaveProperty("deleted", true);
    expect(isUp("named")).toBe(true);
    expect(node("anna-maria")).not.toHaveProperty("merged_into");

    vi.setSystemTime(new Date("2026-12-29T12:00:00Z"));
    failFrom = Infinity;
    await migrate(plan, "--commit");
    expect(node("anna-maria")).toHaveProperty("merged_into", "anna");
    // The receipt of each run puts back what that run did.
    const [first, second] = receipts();
    await command("--undo", second!, "--commit");
    await command("--undo", first!, "--commit");
    expect(state()).toEqual(before);
  });

  const link = (entry: string) => `https://rejestr.io/osoby/${entry}`;

  /** The merge the site does may refuse first, in its own words. */
  const REFUSED_IN_OTHER_WORDS: Record<string, RegExp> = {
    "two register entries": /two register entries|różne wpisy w rejestr\.io/,
    "anna is not a person": /is not a person/,
  };

  it.each<[string, () => unknown, Doc]>([
    [
      "two register entries",
      () => {
        change("nodes/anna-maria", { rejestrIo: link("11111111") });
        change("nodes/anna", { rejestrIo: link("22222222") });
      },
      {
        expect: reviewed(
          { link: link("11111111") },
          { link: link("22222222") },
        ),
      },
    ],
    [
      "two birth dates",
      () => change("nodes/anna", { birthDate: "1971-01-01" }),
      {},
    ],
    [
      "anna-maria is Ewa Inna now",
      () => change("nodes/anna-maria", { name: "Ewa Inna" }),
      {},
    ],
    [
      "anna links https://rejestr.io/osoby/33333333 now",
      () => change("nodes/anna", { rejestrIo: link("33333333") }),
      {},
    ],
    [
      "the page that goes is public",
      () => change("nodes/anna", { published: false }),
      {},
    ],
    [
      "anna was removed or merged away",
      () => change("nodes/anna", { deleted: true }),
      {},
    ],
    [
      "anna is not a person",
      () =>
        ["nodes/anna", "nodes/anna-maria"].map((path) =>
          change(path, { type: "place" }),
        ),
      {},
    ],
    [
      "została już scalona z ewa",
      () => change("nodes/anna-maria", { merged_into: "ewa" }),
      {},
    ],
    ["named is on ewa", () => change("edges/named", { source: "ewa" }), {}],
    [
      "anna-maria has another description now",
      () => change("nodes/anna-maria", { content: "Z listy." }),
      {},
    ],
    [
      "anna names the parties PO, PSL now, the review saw PO",
      () => change("nodes/anna", { parties: ["PO", "PSL"] }),
      {},
    ],
    [
      "named lacks the committee of its copy",
      () => change("edges/bare", { committee: "KWW Razem" }),
      {},
    ],
    [
      "own-post was hidden by a person",
      () => audit("own-post", "unpublish", "owner", "2026-12-29"),
      {},
    ],
    [
      "named was hidden by a person",
      () => audit("named", "unpublish", "owner", "2026-12-29"),
      {},
    ],
    [
      "writes, past the 400 of a commit",
      () => {
        for (let year = 1500; year < 1900; year++) {
          run("anna-maria", `run-${year}`, { start_date: `${year}-01-01` });
        }
      },
      {},
    ],
  ])("is refused whole: %s", async (why, edit, own) => {
    edit();
    const before = state();
    const report = await migrate(
      merge({ folds: [fold()], ...own }),
      "--commit",
    );
    expect(report).toMatch(REFUSED_IN_OTHER_WORDS[why] ?? why);
    expect(report).toContain("Already done: 0. Skipped: 1.");
    expect(state()).toEqual(before);
    expect(commits).toBe(0);
  });

  it("takes over the runs removed as a namesake's, and no other", async () => {
    const removed = { deleted: true, published: false };
    for (const [id, delete_reason] of [
      ["namesake", "Imiennik. Inny wiek."],
      ["twice", "Duplikat. Ta sama kandydatura."],
    ] as const) {
      run("anna-maria", id, { start_date: "2006-01-01" });
      change(`edges/${id}`, { ...removed, delete_reason });
    }
    change("edges/their-post", { ...removed, delete_reason: "Inna osoba" });
    const before = state();

    const report = await migrate(plan, "--commit");
    expect(report).toContain("removed runs of namesakes that go along: 1");
    expect(edge("namesake")).toMatchObject({ source: "anna", deleted: true });
    expect(edge("twice")).toHaveProperty("source", "anna-maria");
    expect(edge("their-post")).toHaveProperty("source", "anna-maria");
    await undo("--commit");
    expect(state()).toEqual(before);
  });

  it("fills a run in from a fuller copy the plan does not fold", async () => {
    change("edges/their-run", { elected: true });
    change("edges/own-run", { position: "Samorząd" });
    await migrate(plan, "--commit");
    expect(edge("own-run")).toMatchObject({
      elected: true,
      position: "Rada powiatu",
      committee: "KWW Razem",
      published: true,
    });
  });

  const wrote = (text: string) => [{ kind: "source", note: text }];
  const note = { userUid: "reader", createdAt: "2026-12-01T10:00:00.000Z" };

  /** A reader's note and an article fact on the page that goes. */
  function leftOn() {
    stored.set("notes/anna-maria_reader", {
      ...note,
      nodeId: "anna-maria",
      sources: wrote("Zasiada w radzie."),
    });
    stored.set("extractions/fact", {
      personNodeId: "anna-maria",
      personNodeName: "Anna Maria Zmyślona",
    });
  }

  it("takes the notes and the article facts along, as the button does", async () => {
    leftOn();
    stored.set("notes/anna_reader", {
      ...note,
      nodeId: "anna",
      sources: wrote("Radna."),
    });
    const before = state();
    expect(await migrate(plan)).toContain("go along: 1 notes, 1 article facts");
    expect(state()).toEqual(before);

    await migrate(plan, "--commit");

    expect(read("notes/anna-maria_reader")).toBeUndefined();
    expect(read("notes/anna_reader")).toMatchObject({
      sources: [...wrote("Radna."), ...wrote("Zasiada w radzie.")],
    });
    expect(read("extractions/fact")).toEqual({
      personNodeId: "anna",
      personNodeName: "Anna Zmyślona",
    });
    const logged = paths("audit/").map(read);
    expect(logged.find((row) => row!.action === "merge")).toMatchObject({
      merge: { notes: ["anna-maria_reader"], facts: ["fact"] },
    });
    await undo("--commit");
    expect(state()).toEqual(before);
  });

  it("brings along what a run cut short right after the merge left there", async () => {
    leftOn();
    failFrom = 3;
    await expect(migrate(plan, "--commit")).rejects.toThrow("connection lost");
    expect(node("anna-maria")).toHaveProperty("merged_into", "anna");
    expect(read("notes/anna-maria_reader")).toBeDefined();

    failFrom = Infinity;
    expect(await migrate(plan, "--commit")).toContain("already merged");
    expect(read("notes/anna-maria_reader")).toBeUndefined();
    expect(read("notes/anna_reader")).toMatchObject({ nodeId: "anna" });
    expect(read("extractions/fact")).toHaveProperty("personNodeId", "anna");
  });

  it("keeps them on the page that stays where its undo is refused", async () => {
    leftOn();
    await migrate(plan, "--commit");
    change("nodes/anna", { content: "Radna.", revision_id: "later" });

    expect(await undo("--commit")).toContain(
      "SKIP nodes/anna-maria: a merge goes back whole",
    );
    expect(read("notes/anna-maria_reader")).toBeUndefined();
    expect(read("notes/anna_reader")).toMatchObject({ nodeId: "anna" });
    expect(read("extractions/fact")).toHaveProperty("personNodeId", "anna");
  });

  it("takes an empty description for none", async () => {
    change("nodes/anna", { content: "" });
    expect(remaining(await migrate(plan)).merges).toBe(1);
  });

  it("takes a draft into a draft, and into a public page", async () => {
    change("nodes/anna-maria", { published: false });
    expect(remaining(await migrate(plan)).merges).toBe(1);
    change("nodes/anna", { published: false });
    expect(remaining(await migrate(plan)).merges).toBe(1);
  });
});

/** A plan with every kind of step, on pages that need each. */
function everyKind(): Doc {
  person("anna", "Anna Zmyślona", {
    parties: ["PO", "PSL"],
    mainParty: "PSL",
    content: "Z listy.",
    birthDate: "1901-01-01",
  });
  person("anna-maria", "Anna Maria Zmyślona", { parties: ["PSL"] });
  person("ewa", "Ewa Inna", {
    rejestrIo: "https://rejestr.io/osoby/44444444",
  });
  person("jan", "Jan Zmyślony", { parties: ["PO"] });
  change("nodes/ewa", { published: false });
  run("anna", "namesake", { target: "teryt9902", start_date: "2006-01-01" });
  run("anna", "won", { elected: true, start_date: "2010-01-01", party: null });
  run("anna", "bare", { position: "" });
  run("anna", "named", { committee: "KWW Razem" }, false);
  post("anna", "job");
  post("anna", "moving", false);
  change("edges/moving", { name: "prokurent" });
  relation("line", { type: "mentions", source: "anna", target: "list" }, true);
  run("jan", "shown");
  // From before revisions had a status, and a fact promoted into a job.
  const { status: _status, ...old } = read("revisions/rev-named")!;
  stored.set("revisions/rev-named", old);
  stored.set("extractions/fact", { promotedEdgeIds: ["job", "other"] });
  // The page that goes.
  run("anna-maria", "copy", { position: "", start_date: "2014-01-01" });
  run("anna", "full", { start_date: "2014-01-01" }, false);
  run("anna-maria", "own", { start_date: "2002-01-01" });
  stored.set("votes/anna-maria_reader", {
    nodeId: "anna-maria",
    userUid: "reader",
    updatedAt: new FakeTimestamp(1_700_000_000, 123),
  });
  change("nodes/anna-maria", {
    stats: { isApproved: true, queueTier: 2, factsCount: 4 },
  });

  const off = { target: "waterworks", entry: "44444444", reason: "Inna osoba" };
  return {
    pages: [
      {
        page: "anna",
        expect_link: null,
        set_link: "https://rejestr.io/osoby/55555555",
        expect_birth_date: "1901-01-01",
        set_birth_date: "1902-02-02",
        expect_content: "Z listy.",
        set_content: "",
        drop_parties: ["PSL"],
        pin_parties: false,
        remove: [{ ...off, edge: "job" }],
        move: [{ ...off, edge: "moving", entry: "66666666" }],
        new_pages: [{ entry: "66666666", name: "Anna Druga" }],
        remove_mentions: [{ edge: "line", target: "list", reason: "Inna" }],
        remove_runs: [
          {
            edge: "namesake",
            target: "teryt9902",
            year: 2006,
            office: null,
            reason: "Imiennik. Inny wiek.",
          },
        ],
        set_elected: [{ edge: "won", target: "teryt9901", elected: false }],
        folds: [fold()],
      },
      { page: "jan", expect_link: null, unpublish: true },
    ],
    ...merge({
      expect: reviewed({}, { link: "https://rejestr.io/osoby/55555555" }),
      folds: [fold({ edge: "copy", into: "full" })],
      parties: ["PO", "Nowoczesna"],
    }),
  };
}

describe("the receipt and --undo", () => {
  it("puts back every kind of step", async () => {
    const plan = everyKind();
    const before = state();
    const report = await migrate(plan, "--commit");
    expect(report).toContain(
      "Wrote: 1 links, 1 birth dates, 1 new pages, 1 removals, 1 moves, " +
        "1 descriptions, 2 party lists, 1 mentions, 1 candidacies, 1 results, " +
        "2 copies folded, 1 pages merged, 2 drafts put up, 1 pages hidden. " +
        "Already done: 0. Skipped: 0.",
    );
    expect(report).toContain(`Receipt: ${receipts()[0]}`);
    const done = state();
    const left = Object.values(remaining(await migrate(plan)));
    expect(left.every((count) => count === 0)).toBe(true);

    const dry = await undo();
    expect(state()).toEqual(done);
    const back = await undo("--commit");
    expect(state()).toEqual(before);
    expect(dry).toContain("Skipped: 0.");
    const count = (report: string) => /back: \d+/.exec(report)![0];
    expect(count(back)).toBe(count(dry));
    // The night allows nothing public whose last row says it was taken down.
    const rows = paths("audit/").map((path) => read(path)!.action);
    expect(rows).not.toContain("unpublish");

    // Nothing is left to put back, and the plan can go again.
    const commitsSoFar = commits;
    await undo("--commit");
    expect(commits).toBe(commitsSoFar);
    expect(state()).toEqual(before);
    expect(await migrate(plan)).toContain("1 pages merged, 2 drafts put up");
  });

  it("is on the disk before the commit it is of, and only then", async () => {
    run("anna", "won", { elected: true });
    failFrom = 1;
    const result = { edge: "won", target: "teryt9901", elected: false };
    const plan = page({ set_elected: [result] });
    await migrate(plan);
    expect(receipts()).toEqual([]);

    await expect(migrate(plan, "--commit")).rejects.toThrow("connection lost");
    const [receipt] = receipts();
    expect(JSON.parse(readFileSync(receipt!, "utf8"))).toMatchObject({
      target: "emulator",
      pages: [
        {
          page: "anna",
          name: "Anna Zmyślona",
          documents: [
            { path: expect.stringMatching(/^revisions\//), before: null },
            {
              path: "edges/won",
              before: { elected: true },
              after: {
                elected: false,
                revision_id: { $ref: expect.any(String) },
              },
            },
            { path: expect.stringMatching(/^audit\//), before: null },
          ],
        },
      ],
    });
  });

  it("leaves alone what says something else since, with its revisions", async () => {
    const plan = everyKind();
    await migrate(plan, "--commit");
    const later = new Ref("revisions", "later");
    // Edited by hand; its result reviewed; and a page the run made, found by
    // the night.
    change("edges/named", { committee: "KWW Inny", revision_id: later });
    change((edge("won")!.revision_id as Ref).path, { status: "rejected" });
    const made = edge("moving")!.deleted && paths("nodes/new-")[0]!;
    run(String(made).split("/")[1]!, "found", {}, false);
    const named = [edge("named"), read("revisions/rev-named")];

    const report = await undo("--commit");

    expect(report).toContain("SKIP edges/named: changed since");
    expect(report).toContain("SKIP edges/won: changed since");
    expect(report).toContain(
      `SKIP ${made}: made by the run, and has relations since`,
    );
    expect(report).toContain("Skipped: 3.");
    expect([edge("named"), read("revisions/rev-named")]).toEqual(named);
    expect(edge("won")).toHaveProperty("elected", false);
    // The rest is back.
    expect(isUp("bare")).toBe(true);
    expect(node("anna-maria")).not.toHaveProperty("merged_into");
    // Nothing names a revision that is gone, a row of the audit log neither.
    for (const [path, { revision_id }] of stored) {
      if (!revision_id) continue;
      const id =
        typeof revision_id === "string" ? revision_id : (revision_id as Ref).id;
      if (id === "later") continue;
      expect(stored.has(`revisions/${id}`), path).toBe(true);
    }
  });

  it("puts no relation up on a page that stays hidden", async () => {
    person("jan", "Jan Zmyślony", { content: "Z listy." });
    run("jan", "shown");
    const own = { expect_content: "Z listy.", set_content: "" };
    const down = { page: "jan", expect_link: null, ...own, unpublish: true };
    await migrate({ pages: [down] }, "--commit");
    expect(isUp("shown")).toBe(false);
    change("nodes/jan", { content: "Radny.", revision_id: "later" });

    expect(await undo("--commit")).toContain("SKIP nodes/jan: changed since");
    expect(node("jan")).toHaveProperty("published", false);
    expect(isUp("shown")).toBe(false);
  });

  it("puts a merge back whole or not at all, with what was done before it", async () => {
    const plan = everyKind();
    run("anna-maria", "off", { target: "teryt9902", start_date: "2006-01-01" });
    const pages = plan.pages as Doc[];
    pages.push({
      page: "anna-maria",
      expect_link: null,
      remove_runs: [
        {
          edge: "off",
          target: "teryt9902",
          year: "2006",
          office: null,
          reason: "Imiennik. Inny wiek.",
        },
      ],
    });
    const before = state();
    await migrate(plan, "--commit");
    expect(edge("off")).toHaveProperty("source", "anna");
    // The night learns something of the page that stays.
    const night = { revision_id: new Ref("revisions", "later") };
    change("nodes/anna", night);
    const merged = ["nodes/anna", "nodes/anna-maria", "edges/own", "edges/off"];
    const left = merged.map(read);

    const report = await undo("--commit");

    expect(report).toContain(
      "SKIP nodes/anna-maria: a merge goes back whole, and nodes/anna changed since",
    );
    expect(report).toContain(
      "SKIP nodes/anna-maria: still merged into another page",
    );
    expect(merged.map(read)).toEqual(left);
    // Nor is the copy it folded back, on a page nobody can open.
    expect(edge("copy")).toHaveProperty("deleted", true);
    expect(isUp("full")).toBe(true);
    // The other steps are back.
    expect(isUp("shown")).toBe(true);
    expect(isUp("bare")).toBe(true);

    // With the page as the run left it, the rest goes back too.
    const { revision_id } = JSON.parse(readFileSync(receipts()[0]!, "utf8"))
      .pages.at(-1)
      .documents.find(({ path }: Doc) => path === "nodes/anna").after as {
      revision_id: { $ref: string };
    };
    const [collection, id] = revision_id.$ref.split("/") as [string, string];
    change("nodes/anna", { revision_id: new Ref(collection, id) });
    expect(await undo("--commit")).toContain("Skipped: 0.");
    expect(state()).toEqual(before);
  });

  it("passes over what only the site's own triggers changed", async () => {
    const plan = everyKind();
    await migrate(plan, "--commit");
    change("nodes/anna", {
      stats: { isApproved: true, nodeGroupSize: 9, factsCount: 0 },
      content_changed_at: "2026-12-29T13:00:00.000Z",
      nameChunksLower: ["ann"],
    });

    expect(await undo("--commit")).toContain("Skipped: 0.");
    expect(node("anna")).toMatchObject({
      parties: ["PO", "PSL"],
      stats: { isApproved: true, nodeGroupSize: 9, factsCount: 0 },
      content_changed_at: "2026-12-29T13:00:00.000Z",
      nameChunksLower: ["ann"],
    });
    expect(node("anna-maria")!.stats).toEqual({
      isApproved: true,
      queueTier: 2,
      factsCount: 4,
    });
  });
});

describe("the command", () => {
  it("keeps the plan and the receipt out of the repository", async () => {
    await expect(command("--input", "package.json")).rejects.toThrow(
      "out of the repository",
    );
  });

  it("stops at an option it does not know, and reads one written with =", async () => {
    person("ewa", "Ewa Inna");
    const drop = { expect_link: null, drop_parties: ["PO"] };
    const plan = {
      pages: ["anna", "ewa"].map((id) => ({ ...drop, page: id })),
    };
    for (const slip of ["--limt", "--only"]) {
      await expect(migrate(plan, slip, "anna", "--commit")).rejects.toThrow(
        slip,
      );
    }
    expect(commits).toBe(0);

    await migrate(plan, "--limit=1", "--commit");
    expect(node("anna")!.parties).toEqual([]);
    expect(node("ewa")!.parties).toEqual(["PO"]);
  });

  it("takes an emulator address set to nothing for none given", async () => {
    // The admin SDK takes an empty one for production.
    vi.stubEnv("FIRESTORE_EMULATOR_HOST", "");
    await migrate(page({ drop_parties: ["PO"] }));
    expect(process.env.FIRESTORE_EMULATOR_HOST).toBe("127.0.0.1:8080");
  });

  it("writes nothing over what somebody changes between its readings", async () => {
    const plan = page({ drop_parties: ["PO"] });
    /** Runs it with a list set by hand right after a reading of the page. */
    const changedAfter = async (reading: number) => {
      person("anna", "Anna Zmyślona");
      let readings = 0;
      afterRead = (path) => {
        if (path !== "nodes/anna" || ++readings !== reading) return;
        change(path, { parties: ["PSL", "PO"] });
      };
      return { report: await migrate(plan, "--commit"), readings };
    };
    // The last reading is the one right before the commit.
    const { readings } = await changedAfter(0);
    expect(readings).toBeGreaterThan(2);
    let refused = 0;
    for (let reading = 1; reading < readings; reading++) {
      const { report } = await changedAfter(reading);
      const late = report.includes("nodes/anna: parties changed just now");
      refused += Number(late);
      expect(report).toContain(`Skipped: ${Number(late)}.`);
      expect(node("anna")!.parties).toEqual(late ? ["PSL", "PO"] : ["PSL"]);
    }
    expect(refused).toBeGreaterThan(0);
  });

  it("writes nothing at night, and stops once an import starts", async () => {
    run("anna", "won", { elected: true });
    const result = { edge: "won", target: "teryt9901", elected: false };
    const plan = page({ set_elected: [result] });
    vi.setSystemTime(new Date("2026-12-29T02:00:00Z"));
    await expect(migrate(plan, "--commit")).rejects.toThrow("Not now");

    vi.setSystemTime(new Date("2026-12-29T11:00:00Z"));
    importRunning.mockResolvedValueOnce(false).mockResolvedValue(true);
    expect(await migrate(plan, "--commit")).toContain(
      "Stopped: a people import is running",
    );
    expect(edge("won")).toHaveProperty("elected", true);
  });

  it("takes a merge with either of its pages and the steps of both", async () => {
    person("anna-maria", "Anna Maria Zmyślona", { parties: ["PSL"] });
    person("ewa", "Ewa Inna");
    const drop = { expect_link: null, drop_parties: ["PO", "PSL"] };
    const plan = {
      pages: ["anna", "anna-maria", "ewa"].map((id) => ({ ...drop, page: id })),
      ...merge({
        expect: reviewed({ parties: [] }, { parties: [] }),
        parties: [],
      }),
    };
    for (const id of ["anna", "anna-maria"]) {
      const counts = remaining(await migrate(plan, "--page", id));
      expect(counts).toMatchObject({ parties: 2, merges: 1 });
    }
    const alone = remaining(await migrate(plan, "--page", "ewa"));
    expect(alone).toMatchObject({ parties: 1, merges: 0 });
  });

  it("counts merges after pages, and undoes only whole receipts", async () => {
    person("anna-maria", "Anna Maria Zmyślona", { parties: ["PSL"] });
    const both = { ...page({ drop_parties: ["PO"] }), ...merge() };
    expect(remaining(await migrate(both, "--limit", "1")).merges).toBe(0);
    await migrate(merge(), "--commit");
    await expect(undo("--page", "anna")).rejects.toThrow("whole receipt");
  });
});
