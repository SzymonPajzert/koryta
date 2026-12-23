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
import {
  main,
  removalReason,
} from "../../scripts/migrate/take-powiat-owners-off";
import { findEdge } from "../../server/utils/edges";

// The places and companies here are made up.

const { FakeTimestamp, GONE, database } = vi.hoisted(() => {
  class FakeTimestamp {
    constructor(
      public seconds: number,
      public nanoseconds: number,
    ) {}
    isEqual(other: unknown) {
      return JSON.stringify(other) === JSON.stringify(this);
    }
    static now = () => new FakeTimestamp(1_798_000_000, 5);
  }
  return {
    FakeTimestamp,
    GONE: { gone: true },
    database: { current: null as unknown },
  };
});

vi.mock("firebase-admin/firestore", () => ({
  Timestamp: FakeTimestamp,
  FieldValue: Object.assign(vi.fn(), { delete: () => GONE }),
  getFirestore: () => database.current,
}));
vi.mock("firebase-admin/app", () => ({ initializeApp: vi.fn() }));

type Doc = Record<string, unknown>;

const AUTHOR = "migration:take-powiat-owners-off";

/** Firestore over a map, so that what is checked is the documents a run
 * leaves. A batch applies whole or not at all. */
let stored: Map<string, Doc>;
let ids: number;
/** Makes the commits fail from this one on, as a lost connection would. */
let failFrom: number;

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
  getAll: async (...refs: Ref[]) => Promise.all(refs.map((ref) => ref.get())),
  batch: () => {
    const writes: (() => void)[] = [];
    return {
      set: ({ path }: Ref, data: Doc) =>
        writes.push(() => stored.set(path, { ...data })),
      update: ({ path }: Ref, data: Doc) =>
        writes.push(() => {
          const next = { ...stored.get(path), ...data };
          stored.set(
            path,
            Object.fromEntries(
              Object.entries(next).filter(([, value]) => value !== GONE),
            ),
          );
        }),
      delete: ({ path }: Ref) => writes.push(() => stored.delete(path)),
      commit: async () => {
        if (--failFrom < 1) throw new Error("connection lost");
        for (const write of writes) write();
      },
    };
  },
};

const region = (teryt: string, name: string, own: Doc = {}) =>
  stored.set(`nodes/teryt${teryt}`, {
    type: "region",
    teryt,
    name,
    published: true,
    ...own,
  });

const company = (id: string, name: string) =>
  stored.set(`nodes/${id}`, {
    type: "place",
    name,
    isPublic: true,
    published: true,
  });

const edgeId = (teryt: string, page: string, type = "owns") =>
  `edge_teryt${teryt}_${page}_${type}`;

/** A link as the import writes it. */
function link(teryt: string, page: string, own: Doc = {}, type = "owns") {
  const id = edgeId(teryt, page, type);
  const data = { source: `teryt${teryt}`, target: page, type };
  stored.set(`edges/${id}`, {
    ...data,
    published: true,
    revision_id: new Ref("revisions", `rev-${id}`),
    ...own,
  });
  stored.set(`revisions/rev-${id}`, {
    node_id: id,
    collection: "edges",
    data,
    status: "approved",
    update_user: "pipeline-people-import",
    update_automatic: true,
  });
}

const edge = (teryt: string, page: string, type?: string) =>
  stored.get(`edges/${edgeId(teryt, page, type)}`)!;

const row = (teryt: string, page: string, ...gminy: string[]) => ({
  page,
  edge: edgeId(teryt, page),
  region: `teryt${teryt}`,
  gminy,
});

const WATER = [row("9901", "water", "9901012")];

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

const receipts = () =>
  readdirSync(folder)
    .filter((name) => name.includes("receipt"))
    .map((name) => join(folder, name));

const undo = (...flags: string[]) => run("--undo", receipts()[0]!, ...flags);

const remaining = (report: string) =>
  JSON.parse(/^Remaining to migrate: (.*)$/m.exec(report)![1]!) as Doc;

beforeEach(() => {
  vi.stubEnv("FIRESTORE_EMULATOR_HOST", "nowhere");
  folder = mkdtempSync(join(tmpdir(), "powiat-owners-"));
  database.current = db;
  stored = new Map();
  ids = 0;
  failFrom = Number.POSITIVE_INFINITY;
  region("9901", "Powiat zmyślony");
  region("9901012", "Gmina Zmyślona");
  region("9901022", "Gmina Wymyślona");
  company("water", "WODOCIĄGI ZMYŚLONE");
  link("9901", "water");
  link("9901", "water", {}, "seat");
  link("9901012", "water");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true });
});

describe("take-powiat-owners-off", () => {
  it("takes the powiat off once the gmina is there, as the admin's button does", async () => {
    const before = new Map(stored);

    const report = await migrate(WATER, "--commit");

    expect(edge("9901", "water")).toMatchObject({
      source: "teryt9901",
      target: "water",
      type: "owns",
      published: false,
      deleted: true,
      delete_reason: "Właścicielem jest Gmina Zmyślona, nie Powiat zmyślony.",
    });
    const revision = edge("9901", "water").revision_id as Ref;
    expect(stored.get(revision.path)).toMatchObject({
      status: "approved",
      update_user: AUTHOR,
      data: { deleted: true },
    });
    const rows = [...stored].filter(([path]) => path.startsWith("audit/"));
    expect(rows.map(([, data]) => data)).toMatchObject([
      { action: "delete", user: AUTHOR, revision_id: revision.id },
    ]);
    // The gmina, the seat and the company say what they said.
    for (const path of [
      `edges/${edgeId("9901012", "water")}`,
      `edges/${edgeId("9901", "water", "seat")}`,
      "nodes/water",
    ]) {
      expect(stored.get(path)).toBe(before.get(path));
    }
    expect(report).toContain("Took off: 1 links on 1 pages.");
  });

  it("writes nothing on a dry run, and has nothing left after the run", async () => {
    const before = new Map(stored);

    expect(remaining(await migrate(WATER))).toEqual({ links: 1 });
    expect(stored).toEqual(before);
    expect(receipts()).toEqual([]);

    await migrate(WATER, "--commit");
    const after = await migrate(WATER);
    expect(remaining(after)).toEqual({ links: 0 });
    expect(after).toContain("Already done: 1. Left alone: 0.");
  });

  it.each([
    ["has no link", () => stored.delete(`edges/${edgeId("9901012", "water")}`)],
    ["has a draft link", () => link("9901012", "water", { published: false })],
    ["had its link removed", () => link("9901012", "water", { deleted: true })],
    ["is itself a draft", () => region("9901012", "Z", { published: false })],
    [
      "is only the seat",
      () => {
        stored.delete(`edges/${edgeId("9901012", "water")}`);
        link("9901012", "water", {}, "seat");
      },
    ],
  ])("leaves the page alone while the gmina %s", async (_what, arrange) => {
    arrange();
    const before = new Map(stored);

    const report = await migrate(WATER, "--commit");

    expect(stored).toEqual(before);
    expect(report).toContain("WODOCIĄGI ZMYŚLONE: 9901012 not an owner there");
    expect(remaining(await migrate(WATER))).toEqual({ links: 0 });
  });

  it("leaves a page whole while one of its gminy is missing", async () => {
    region("9902", "Powiat wymyślony");
    link("9902", "water");
    const list = [...WATER, row("9902", "water", "9902033")];

    expect(await migrate(list, "--commit")).toContain("Left alone: 1.");
    expect(edge("9901", "water").deleted).toBeUndefined();

    region("9902033", "Gmina Zmyślna");
    link("9902033", "water");
    expect(await migrate(list, "--commit")).toContain(
      "Took off: 2 links on 1 pages.",
    );
  });

  it("wants every gmina of the powiat, and names them all", async () => {
    const list = [row("9901", "water", "9901012", "9901022")];
    expect(await migrate(list, "--commit")).toContain("9901022 not an owner");

    link("9901022", "water");
    await migrate(list, "--commit");
    expect(edge("9901", "water").delete_reason).toBe(
      "Właścicielami są Gmina Zmyślona i Gmina Wymyślona, nie Powiat zmyślony.",
    );
  });

  it.each([
    ["another region", { region: "teryt9902" }],
    ["another page", { page: "bakery" }],
    ["a seat", { edge: edgeId("9901", "water", "seat") }],
  ])("leaves a link that is of %s", async (_what, own) => {
    const before = new Map(stored);
    const report = await migrate([{ ...WATER[0], ...own }], "--commit");

    expect(stored).toEqual(before);
    expect(report).toMatch(/is not a link of teryt990\d to this page/);
  });

  it("leaves a link the import then finds, so it draws no other", async () => {
    await migrate(WATER, "--commit");

    const powiat = { source: "teryt9901", target: "water", type: "owns" };
    expect(await findEdge(db as never, powiat as never)).toBe(
      edgeId("9901", "water"),
    );
  });

  it.each([
    ["the same link twice", [...WATER, ...WATER], "Two rows are the same link"],
    ["a powiat for a gmina", [row("9901", "water", "9901")], "TERYT code"],
    ["no gmina", [row("9901", "water")], "0.gminy"],
  ])("refuses a list with %s", async (_what, list, message) => {
    await expect(migrate(list)).rejects.toThrow(message);
  });
});

describe("--undo", () => {
  it("puts the pages of the receipt back as they were", async () => {
    const before = new Map(stored);
    const report = await migrate(WATER, "--commit");
    expect(report).toContain(`Receipt: ${receipts()[0]}`);

    expect(remaining(await undo())).toEqual({ links: 1 });
    await undo("--commit");

    expect(stored).toEqual(before);
    expect(remaining(await undo())).toEqual({ links: 0 });
    expect(remaining(await migrate(WATER))).toEqual({ links: 1 });
  });

  it("leaves a link somebody has settled since", async () => {
    await migrate(WATER, "--commit");
    const revision_id = new Ref("revisions", "by-hand");
    link("9901", "water", { revision_id });

    expect(await undo("--commit")).toContain("changed since");
    expect(edge("9901", "water")).toMatchObject({ revision_id });
  });

  it("has every page a run broken off had written", async () => {
    company("heat", "CIEPŁO ZMYŚLONE");
    link("9901", "heat");
    link("9901012", "heat");
    const before = new Map(stored);
    failFrom = 2;

    const list = [...WATER, row("9901", "heat", "9901012")];
    await expect(migrate(list, "--commit")).rejects.toThrow("connection lost");
    expect(edge("9901", "water").deleted).toBe(true);
    expect(edge("9901", "heat").deleted).toBeUndefined();

    failFrom = Number.POSITIVE_INFINITY;
    expect(await undo("--commit")).toContain("Put back: 1 links on 1 pages.");
    expect(stored).toEqual(before);
  });

  it("refuses the receipt of another database", async () => {
    await migrate(WATER, "--commit");
    const [file] = receipts();
    const receipt = JSON.parse(readFileSync(file!, "utf8")) as Doc;
    writeFileSync(file!, JSON.stringify({ ...receipt, target: "PRODUCTION" }));

    await expect(undo()).rejects.toThrow("That receipt is from PRODUCTION");
  });
});

describe("removalReason", () => {
  it("lists more than two gminy as a sentence does", () => {
    expect(removalReason(["Gmina A", "Gmina B", "Gmina C"], "Powiat x")).toBe(
      "Właścicielami są Gmina A, Gmina B i Gmina C, nie Powiat x.",
    );
  });

  it("calls a city with powiat rights the same place, not another owner", () => {
    expect(removalReason(["Gmina Miasto"], "Miasto")).toBe(
      "To samo miasto co Gmina Miasto.",
    );
  });
});
