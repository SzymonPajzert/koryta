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
import { main } from "../../scripts/migrate/add-agency-posts";
import { edgeDocumentId } from "../../server/utils/edges";

// The people, offices and articles here are made up.

const { FakeTimestamp, database } = vi.hoisted(() => {
  class FakeTimestamp {
    constructor(
      public seconds: number,
      public nanoseconds: number,
    ) {}
    isEqual(other: unknown) {
      return JSON.stringify(other) === JSON.stringify(this);
    }
    static now = () => new FakeTimestamp(1_798_000_000, 5);
    static fromDate = (date: Date) =>
      new FakeTimestamp(Math.floor(date.getTime() / 1000), 0);
  }
  return { FakeTimestamp, database: { current: null as unknown } };
});

vi.mock("firebase-admin/firestore", () => ({
  Timestamp: FakeTimestamp,
  FieldValue: Object.assign(vi.fn(), { delete: vi.fn() }),
  getFirestore: () => database.current,
}));
vi.mock("firebase-admin/app", () => ({ initializeApp: vi.fn() }));

type Doc = Record<string, unknown>;

const AUTHOR = "migration:add-agency-posts";

/** Firestore over a map, so that what is checked is the documents a run
 * leaves. */
let stored: Map<string, Doc>;
let ids: number;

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
    return { id: this.id, ref: this, data: () => data && { ...data } };
  }
}

type Fits = (data: Doc) => boolean;

const query = (name: string, filters: Fits[]) => ({
  where: (field: string, op: string, value: unknown) =>
    query(name, [
      ...filters,
      (data) =>
        op === "array-contains"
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

const db = {
  collection: (name: string) => ({
    ...query(name, []),
    doc: (id?: string) => new Ref(name, id ?? `new-${++ids}`),
  }),
  batch: () => {
    const writes: (() => void)[] = [];
    return {
      set: ({ path }: Ref, data: Doc) =>
        writes.push(() => stored.set(path, { ...data })),
      update: ({ path }: Ref, data: Doc) =>
        writes.push(() => stored.set(path, { ...stored.get(path), ...data })),
      delete: ({ path }: Ref) => writes.push(() => stored.delete(path)),
      commit: async () => writes.forEach((write) => write()),
    };
  },
};

const person = (id: string, name: string, own: Doc = {}) =>
  stored.set(`nodes/${id}`, { type: "person", name, published: true, ...own });

const PRESS = "https://gazeta.example/nowy-dyrektor";
const STAFF = "https://agencja.example/kierownictwo";

const HALLS_REGON = "000000017";

const post = (own: Doc = {}) => ({
  office: "north",
  role: "dyrektor",
  start_date: "2024-03",
  sources: [PRESS],
  ...own,
});

const JAN = { n: 1, page: "jan", name: "Jan Przykładowy", posts: [post()] };
const EWA = {
  n: 2,
  page: "ewa",
  name: "Ewa Zmyślona",
  posts: [post({ role: "zastępca dyrektora", start_date: undefined })],
};

const AT_HALL = { ...JAN, posts: [post({ office: "hall" })] };

const listOf = (...rows: unknown[]) => ({
  offices: [
    { id: "agency", name: "Agencja Zmyślona", aliases: [], owner: "ministry" },
    {
      id: "north",
      name: "Agencja Zmyślona, oddział północny",
      aliases: ["AZ Północ"],
      owner: "agency",
    },
    { id: "south", name: "Fundusz Zmyślony", aliases: [] },
    {
      id: "hall",
      name: "Urząd Gminy Zmyślona",
      aliases: [],
      regon: HALLS_REGON,
      region: "gmina",
    },
  ],
  articles: [
    { url: PRESS, name: "Agencja ma nowego dyrektora", date: "2024-03-12" },
    { url: STAFF, name: "Kierownictwo agencji", date: "2026-12-24" },
  ],
  rows,
});

const idOf = (page: string, name: string, start_date?: string) =>
  edgeDocumentId({
    source: page,
    target: "north",
    type: "employed",
    name,
    start_date,
  });

const JANS = idOf("jan", "dyrektor", "2024-03");
const EWAS = idOf("ewa", "zastępca dyrektora");
const edge = (id: string) => stored.get(`edges/${id}`)!;
const articles = () =>
  [...stored.entries()].filter(([, { type }]) => type === "article");

let folder: string;
const { info } = console;

/** Runs the script as a person does, and returns what it printed. */
async function run(...flags: string[]): Promise<string> {
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  log.mockClear();
  try {
    await main(flags);
  } finally {
    console.info = info;
  }
  return log.mock.calls.map(([line]) => String(line)).join("\n");
}

function migrate(list: unknown, ...flags: string[]): Promise<string> {
  const file = join(folder, "list.json");
  writeFileSync(file, JSON.stringify(list));
  return run("--input", file, ...flags);
}

/** Writes the numbers struck out into the file beside the list. */
const strike = (numbers: string) =>
  writeFileSync(join(folder, "list-struck.txt"), numbers);

const receipts = () =>
  readdirSync(folder)
    .filter((name) => name.includes("receipt"))
    .map((name) => join(folder, name));

const undo = (...flags: string[]) => run("--undo", receipts()[0]!, ...flags);

const remaining = (report: string) =>
  JSON.parse(/^Remaining to migrate: (.*)$/m.exec(report)![1]!) as Doc;

beforeEach(() => {
  vi.stubEnv("FIRESTORE_EMULATOR_HOST", "nowhere");
  folder = mkdtempSync(join(tmpdir(), "agency-posts-"));
  strike("");
  database.current = db;
  stored = new Map();
  ids = 0;
  stored.set("nodes/ministry", {
    type: "place",
    name: "Ministerstwo Zmyślone",
    published: true,
  });
  stored.set("nodes/gmina", { type: "region", name: "Zmyślona" });
  person("jan", "Jan Przykładowy");
  person("ewa", "Ewa Zmyślona", { published: false });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true });
});

describe("add-agency-posts", () => {
  it("puts a post up on a public page, with its office and its article", async () => {
    const report = await migrate(listOf(JAN), "--commit");

    const [[path, article]] = articles() as [[string, Doc]];
    expect(edge(JANS)).toMatchObject({
      source: "jan",
      target: "north",
      type: "employed",
      name: "dyrektor",
      start_date: "2024-03",
      references: [path.split("/")[1]],
      published: true,
    });
    expect(article).toMatchObject({ sourceURL: PRESS, published: true });
    expect(stored.get("nodes/north")).toMatchObject({
      type: "place",
      name: "Agencja Zmyślona, oddział północny",
      aliases: ["AZ Północ"],
      isPublic: true,
      isPublicSource: "manual",
      nameSource: "manual",
      published: true,
    });
    for (const [owner, office] of [
      ["ministry", "agency"],
      ["agency", "north"],
    ]) {
      expect(edge(`edge_${owner}_${office}_owns`)).toMatchObject({
        source: owner,
        target: office,
        published: true,
      });
    }
    // An office nobody of the run is at gets no page.
    expect(stored.has("nodes/south")).toBe(false);
    expect(report).toContain("Added: 1 posts and 2 offices.");
  });

  it("makes an office under no page without an owner", async () => {
    // An article may be called what the office is.
    stored.set("nodes/news", { type: "article", name: "Fundusz Zmyślony" });
    const at = { ...JAN, posts: [post({ office: "south" })] };
    await migrate(listOf(at), "--commit");

    expect(stored.get("nodes/south")).toMatchObject({ published: true });
    expect(stored.get("nodes/south")).not.toHaveProperty("aliases");
    expect([...stored.values()].some(({ type }) => type === "owns")).toBe(
      false,
    );
  });

  it("gives an office its REGON and its region", async () => {
    await migrate(listOf(AT_HALL), "--commit");

    expect(stored.get("nodes/hall")).toMatchObject({
      regonNumber: HALLS_REGON,
      published: true,
    });
    expect(edge("edge_gmina_hall_seat")).toMatchObject({
      source: "gmina",
      target: "hall",
      type: "seat",
      published: true,
    });
  });

  it.each([
    [
      "has a page under another name",
      () =>
        stored.set("nodes/proposed", {
          type: "place",
          name: "Gmina Zmyślona, urząd",
          regonNumber: HALLS_REGON,
        }),
      "has a page: proposed",
    ],
    [
      "is in no region of the site",
      () => stored.delete("nodes/gmina"),
      "no region gmina",
    ],
  ])("makes no office that %s", async (_what, arrange, why) => {
    arrange();
    const before = new Map(stored);

    expect(await migrate(listOf(AT_HALL), "--commit")).toContain(why);
    expect(stored).toEqual(before);
  });

  it("files the post as one entered by hand, and its going up", async () => {
    await migrate(listOf(JAN), "--commit");

    const revision = edge(JANS).revision_id as Ref;
    // The night lets only a post entered by hand have no start.
    expect(stored.get(revision.path)).toMatchObject({
      status: "approved",
      update_user: AUTHOR,
      update_automatic: false,
    });
    const audit = [...stored].filter(([path]) => path.startsWith("audit/"));
    expect(audit.map(([, row]) => row)).toMatchObject([
      { action: "publish", target_id: JANS, revision_id: revision.id },
    ]);
  });

  it("writes nothing of a person whose page is a draft until it is public", async () => {
    // The page of the office would name her, and so would the source.
    const before = new Map(stored);
    const report = await migrate(listOf(EWA), "--commit");
    expect(stored).toEqual(before);
    expect(report).toContain("Waiting for a public page: 1.");

    person("ewa", "Ewa Zmyślona");
    const later = await migrate(listOf(EWA), "--commit");
    expect(later).toContain("Added: 1 posts and 2 offices.");
    expect(edge(EWAS)).toMatchObject({ published: true });
    expect(edge(EWAS)).not.toHaveProperty("start_date");
  });

  it("writes nothing on a dry run, and has nothing left after the run", async () => {
    person("ewa", "Ewa Zmyślona");
    const before = new Map(stored);

    const first = await migrate(listOf(JAN, EWA));
    expect(remaining(first)).toEqual({ posts: 2, offices: 2 });
    expect(stored).toEqual(before);
    expect(receipts()).toEqual([]);

    await migrate(listOf(JAN, EWA), "--commit");
    expect(articles()).toHaveLength(1);
    const after = await migrate(listOf(JAN, EWA));
    expect(remaining(after)).toEqual({ posts: 0, offices: 0 });
    expect(after).toContain("Already there: 2. Left alone: 0.");
  });

  it("cites an article the site has, whatever way its address is written", async () => {
    stored.set("nodes/known", {
      type: "article",
      sourceURL: "http://www.gazeta.example/nowy-dyrektor/",
    });
    await migrate(listOf(JAN), "--commit");

    expect(edge(JANS).references).toEqual(["known"]);
    expect(articles()).toHaveLength(1);
  });

  it("keeps two terms at one office apart", async () => {
    const terms = [
      post({ start_date: "2015", end_date: "2019" }),
      post({ start_date: "2024-03" }),
    ];
    await migrate(listOf({ ...JAN, posts: terms }), "--commit");

    expect(edge(idOf("jan", "dyrektor", "2015")).end_date).toBe("2019");
    expect(edge(JANS)).not.toHaveProperty("end_date");
  });

  it.each([
    ["is gone", () => stored.delete("nodes/jan"), "no person's page"],
    [
      "was merged away",
      () => person("jan", "Jan Przykładowy", { merged_into: "other" }),
      "merged into another page",
    ],
    [
      "was removed",
      () => person("jan", "Jan Przykładowy", { deleted: true }),
      "removed",
    ],
    [
      "is of two people",
      () => person("jan", "Jan Przykładowy", { needs_split: "2 osoby" }),
      "marked as two people",
    ],
    [
      "has another name",
      () => person("jan", "Jan Inny"),
      "its name is Jan Inny now",
    ],
    [
      "has a post at the office",
      () =>
        stored.set("edges/by-hand", {
          source: "jan",
          target: "north",
          type: "employed",
          name: "p.o. dyrektora",
          published: true,
        }),
      "has a post there already: p.o. dyrektora",
    ],
    [
      "had the post removed",
      () => stored.set(`edges/${JANS}`, { source: "jan", deleted: true }),
      "the post is there, not public",
    ],
    [
      "had the post taken off the site",
      () => stored.set(`edges/${JANS}`, { source: "jan", published: false }),
      "the post is there, not public",
    ],
    [
      "waits on an office somebody else made",
      () =>
        stored.set("nodes/hand-made", {
          type: "place",
          name: "Agencja Zmyślona, oddział północny",
        }),
      "has a page: hand-made",
    ],
    [
      "waits on an office that is a draft",
      () =>
        stored.set("nodes/north", { type: "place", name: "Agencja północna" }),
      "Agencja północna is no office with a public page",
    ],
    [
      "waits on an office under no page",
      () => stored.delete("nodes/ministry"),
      "no page ministry",
    ],
  ])("leaves a person alone whose page %s", async (_what, arrange, why) => {
    arrange();
    const before = new Map(stored);

    const report = await migrate(listOf(JAN), "--commit");

    expect(stored).toEqual(before);
    expect(report).toContain(why);
    expect(report).toContain("Left alone: 1.");
  });

  it("leaves out the numbers struck out, run after run, and what only they need", async () => {
    const list = listOf(JAN, {
      ...EWA,
      posts: [post({ office: "south", sources: [STAFF] })],
    });
    strike("2, 7");
    await expect(migrate(list)).rejects.toThrow("„7”");

    strike("2\n");
    expect(await migrate(list, "--commit")).toContain("Struck out: 1.");
    person("ewa", "Ewa Zmyślona");
    expect(await migrate(list, "--commit")).toContain("Added: 0 posts");
    expect(stored.has("nodes/south")).toBe(false);
    expect([...stored.values()].some(({ source }) => source === "ewa")).toBe(
      false,
    );
  });

  it("does not run without the file of the numbers struck out", async () => {
    rmSync(join(folder, "list-struck.txt"));
    await expect(migrate(listOf(JAN))).rejects.toThrow("list-struck.txt");
  });

  it.each([
    ["one number twice", listOf(JAN, { ...EWA, n: 1 }), "the same n"],
    ["one page twice", listOf(JAN, { ...EWA, page: "jan" }), "the same page"],
    [
      "an end without a start",
      listOf({
        ...JAN,
        posts: [post({ start_date: undefined, end_date: "2025" })],
      }),
      "an end needs a start",
    ],
    [
      "a source that is no article of it",
      listOf({ ...JAN, posts: [post({ sources: ["https://b.example"] })] }),
      "Row 1: https://b.example is no article",
    ],
    [
      "a slip in a REGON",
      {
        ...listOf(JAN),
        offices: [
          { id: "hall", name: "Urząd", aliases: [], regon: "000000018" },
        ],
      },
      "offices.0.regon: a REGON",
    ],
  ])("refuses a list with %s", async (_what, list, message) => {
    await expect(migrate(list)).rejects.toThrow(message);
  });
});

describe("--undo", () => {
  it("takes back all the run made", async () => {
    person("ewa", "Ewa Zmyślona");
    const before = new Map(stored);
    await migrate(listOf(JAN, EWA), "--commit");

    expect(remaining(await undo())).toEqual({ documents: 7 });
    await undo("--commit");

    expect(stored).toEqual(before);
    expect(remaining(await undo())).toEqual({ documents: 0 });
  });

  it("sweeps up what the site leaves of a page it took away", async () => {
    const before = new Map(stored);
    await migrate(listOf(JAN), "--commit");
    expect(await undo("--commit")).toContain("Run it again in a minute");
    // functions/src/revisions.ts, once the last revision of the page is gone.
    stored.set("nodes/north", { revisions: null });

    const second = await undo("--commit");

    expect(second).toContain("Took back: 1 documents.");
    expect(second).toContain("Left alone: 0.");
    expect(stored).toEqual(before);
  });

  it("does not take what is left of an office for its page", async () => {
    stored.set("nodes/north", { revisions: null });
    await migrate(listOf(JAN), "--commit");

    expect(stored.get("nodes/north")).toMatchObject({ type: "place" });
    expect(edge(JANS)).toMatchObject({ published: true });
  });

  it("takes back a later run first, and then nothing is left", async () => {
    const before = new Map(stored);
    vi.useFakeTimers({ now: new Date("2026-12-28T10:00:00Z") });
    await migrate(listOf(JAN, EWA), "--commit");
    person("ewa", "Ewa Zmyślona");
    vi.setSystemTime(new Date("2027-01-05T10:00:00Z"));
    await migrate(listOf(JAN, EWA), "--commit");
    vi.useRealTimers();

    const [first, second] = receipts().sort();
    await run("--undo", second!, "--commit");
    expect(stored.has(`edges/${EWAS}`)).toBe(false);
    expect(edge(JANS)).toMatchObject({ published: true });
    person("ewa", "Ewa Zmyślona", { published: false });
    await run("--undo", first!, "--commit");

    expect(stored).toEqual(before);
  });

  it("leaves an office somebody has a post at since", async () => {
    await migrate(listOf(JAN), "--commit");
    stored.set("edges/by-hand", {
      source: "ewa",
      target: "north",
      type: "employed",
      name: "rzecznik",
    });

    expect(await undo("--commit")).toContain("has relations since");
    expect(stored.has(`edges/${JANS}`)).toBe(false);
    expect(stored.has("nodes/north")).toBe(true);
  });

  it("leaves an article another relation cites since", async () => {
    await migrate(listOf(JAN), "--commit");
    const [[path]] = articles() as [[string, Doc]];
    stored.set("edges/by-hand", {
      source: "ewa",
      target: "ministry",
      type: "employed",
      name: "rzecznik",
      references: [path.split("/")[1]],
    });

    expect(await undo("--commit")).toContain(`${path} made by the run`);
    expect(stored.has(`edges/${JANS}`)).toBe(false);
    expect(stored.has("nodes/north")).toBe(false);
    expect(articles()).toHaveLength(1);
  });

  it("leaves a post changed since whole, with its office and its article", async () => {
    await migrate(listOf(JAN), "--commit");
    const revision_id = new Ref("revisions", "by-hand");
    const changed = { ...edge(JANS), end_date: "2026-11", revision_id };
    stored.set(`edges/${JANS}`, changed);

    expect(await undo("--commit")).toContain("changed since");
    expect(edge(JANS)).toEqual(changed);
    expect(stored.has("nodes/north")).toBe(true);
    expect(articles()).toHaveLength(1);
  });

  it("refuses the receipt of another database", async () => {
    await migrate(listOf(JAN), "--commit");
    const [file] = receipts();
    const receipt = JSON.parse(readFileSync(file!, "utf8")) as Doc;
    writeFileSync(file!, JSON.stringify({ ...receipt, target: "PRODUCTION" }));

    await expect(undo()).rejects.toThrow("That receipt is from PRODUCTION");
  });
});
