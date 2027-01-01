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
  isWider,
  main,
  parseArguments,
  parseHalves,
  parseRows,
  resolveRegionId,
  seatPlan,
} from "../../scripts/migrate/fix-stale-seats";
import { emptyDatabase, next, Ref, stored, type Doc } from "./firestoreDouble";

// The regions and the companies of the runs here are made up.

vi.mock("firebase-admin/firestore", () => vi.importActual("./firestoreDouble"));
vi.mock("firebase-admin/app", () => ({ initializeApp: vi.fn() }));

describe("parseRows", () => {
  it("reads a CompaniesPayloads dump", () => {
    const dump = [
      '{"krs": "0000205643", "name": "ELZAT", "teryt_code": "2469", "categories": []}',
      '{"krs": "0000445779", "name": "Centrum Medyczne Żelazna", "teryt_code": "1465"}',
    ].join("\n");
    expect(parseRows(dump)).toEqual([
      { krs: "0000205643", teryt: "2469" },
      { krs: "0000445779", teryt: "1465" },
    ]);
  });

  it("survives the progress bars koryta writes to the same stream", () => {
    // `--output stderr` puts the rows on the stream tqdm draws on, so a real
    // dump is payloads interleaved with hundreds of these, ending in \r.
    const dump =
      "Downloading files: 4it [00:00, 5.23it/s]\r" +
      '{"krs": "205643", "teryt_code": "2469"}\r' +
      "Downloading files: 8it [00:01, 5.01it/s]\r" +
      "=== Started pipeline CompaniesPayloads ===\n" +
      '{"krs": "445779", "teryt_code": "1465"}\n';
    expect(parseRows(dump)).toEqual([
      { krs: "0000205643", teryt: "2469" },
      { krs: "0000445779", teryt: "1465" },
    ]);
  });

  it("pads a KRS the dump wrote as a number", () => {
    expect(parseRows('{"krs": 205643, "teryt_code": "2469"}')).toEqual([
      { krs: "0000205643", teryt: "2469" },
    ]);
  });

  it("unwraps a row that carries its payload as a string", () => {
    // The shape `RegionPayloads` uses; accepted so a hand-made file works.
    const dump =
      '{"entity_id": "x", "payload": "{\\"krs\\": \\"0000205643\\", \\"teryt\\": \\"2469\\"}"}';
    expect(parseRows(dump)).toEqual([{ krs: "0000205643", teryt: "2469" }]);
  });

  it("takes the first of a company stated twice", () => {
    // A dump re-run into the same file states each company twice. Taking both
    // would plan the same move a second time.
    const dump = [
      '{"krs": "0000205643", "teryt_code": "2469"}',
      '{"krs": "0000205643", "teryt_code": "2469"}',
    ].join("\n");
    expect(parseRows(dump)).toHaveLength(1);
  });

  it("skips a row with nothing to say about a seat", () => {
    const dump = [
      '{"krs": "0000205643"}',
      '{"krs": "0000205643", "teryt_code": ""}',
      '{"krs": "0000205643", "teryt_code": "   "}',
      '{"teryt_code": "2469"}',
      '{"half": "teryt9901014"}',
      "not json at all",
      "",
    ].join("\n");
    expect(parseRows(dump)).toEqual([]);
  });
});

describe("parseArguments", () => {
  const none = { undo: undefined, skip: new Set(), prod: false, commit: false };

  it("reads the list with no company left out", () => {
    expect(parseArguments(["c.jsonl", "--prod", "--commit"])).toEqual({
      ...none,
      list: "c.jsonl",
      prod: true,
      commit: true,
    });
  });

  it.each([
    [["c.jsonl", "--skip", "0000445779,205643"]],
    [["--skip", "445779, 0000205643", "c.jsonl"]],
  ])("pads the numbers to skip and takes none for the list: %j", (args) => {
    expect(parseArguments(args)).toEqual({
      ...none,
      list: "c.jsonl",
      skip: new Set(["0000445779", "0000205643"]),
    });
  });

  it.each([
    [["c.jsonl", "--skip"]],
    [["c.jsonl", "--skip", "--commit"]],
    [["d.jsonl", "--skip", "c.jsonl"]],
  ])("refuses a --skip with no number after it: %j", (args) => {
    expect(() => parseArguments(args)).toThrow("--skip");
  });

  it.each([
    ["no list", ["--prod"]],
    ["two lists", ["a.jsonl", "b.jsonl"]],
    ["a list and a receipt", ["a.jsonl", "--undo", "r.json"]],
  ])("refuses %s", (_what, args) => {
    expect(() => parseArguments(args)).toThrow("Name one list");
  });
});

describe("resolveRegionId", () => {
  const has = (ids: string[]) => (id: string) => ids.includes(id);
  const none = () => undefined;

  it("takes the exact code when a node carries it", () => {
    expect(resolveRegionId("2469", has(["teryt2469"]), none)).toBe("teryt2469");
  });

  it("falls through to the powiat, which is where a seat is recorded", () => {
    // A seat is six digits (WOJ+POW+GMI, no RODZ), which matches no gmina
    // node - `Regions` mints those as WOJ+POW+GMI+RODZ.
    expect(resolveRegionId("246901", has(["teryt2469"]), none)).toBe(
      "teryt2469",
    );
  });

  it("prefers the exact code over the powiat above it", () => {
    expect(
      resolveRegionId("2469011", has(["teryt2469011", "teryt2469"]), none),
    ).toBe("teryt2469011");
  });

  it("finds a region stored under a different id by its teryt field", () => {
    expect(
      resolveRegionId("2469", has([]), (code) =>
        code === "2469" ? "some-legacy-id" : undefined,
      ),
    ).toBe("some-legacy-id");
  });

  it("answers null rather than guessing when nothing has that code", () => {
    // Reported and skipped by the caller: inventing a region here would seat a
    // company somewhere nobody said it was.
    expect(resolveRegionId("2469", has([]), none)).toBeNull();
  });
});

describe("seatPlan", () => {
  const edge = (id: string) => ({ id, source: "teryt1263", target: "elzat" });

  it("leaves a seat the register agrees with alone", () => {
    expect(seatPlan(edge("anything"), "teryt1263")).toEqual({
      action: "agrees",
    });
  });

  it("updates a random-id seat in place", () => {
    // Nothing reads an edge's id - `findEdge` queries on (source, target,
    // type) - so the document keeps its revision pointer and `published` flag.
    expect(seatPlan(edge("Twm20atuwEHkzrNq8hMe"), "teryt2469")).toEqual({
      action: "update",
      to: "teryt2469",
    });
  });

  it("moves a derived-id seat to the id its new source implies", () => {
    // Left where it is, the document sits at an id naming the old region, and
    // `createEdge` for that region would compute the same id and `batch.set`
    // straight over this seat.
    expect(seatPlan(edge("edge_teryt1263_elzat_seat"), "teryt2469")).toEqual({
      action: "move",
      to: "teryt2469",
      newId: "edge_teryt2469_elzat_seat",
    });
  });

  it("does not mistake an id that merely looks derived", () => {
    // The id has to be the one THIS edge's source and target derive, or the
    // move would be to an id nothing would have collided with anyway.
    expect(seatPlan(edge("edge_teryt9999_elzat_seat"), "teryt2469")).toEqual({
      action: "update",
      to: "teryt2469",
    });
  });
});

describe("isWider", () => {
  it("is a województwo against a powiat, whichever it is", () => {
    expect(isWider("24", "2417")).toBe(true);
    expect(isWider("24", "1263")).toBe(true);
  });

  it("is not a region of the same size, or a smaller one", () => {
    expect(isWider("2469", "1263")).toBe(false);
    expect(isWider("2469", "24")).toBe(false);
    expect(isWider("2469011", "2469")).toBe(false);
  });
});

const BANK = "0000000101";
const WATER = "0000000102";

const region = (teryt: string, name: string, own: Doc = {}) =>
  stored.set(`nodes/teryt${teryt}`, {
    type: "region",
    teryt,
    name,
    published: true,
    stats: { isApproved: true },
    ...own,
  });

const company = (id: string, krsNumber: string, name: string, own: Doc = {}) =>
  stored.set(`nodes/${id}`, {
    type: "place",
    krsNumber,
    name,
    published: true,
    ...own,
  });

/** A relation and the revision it was approved by. */
function link(id: string, data: Doc, own: Doc = {}) {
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
  });
}

const seat = (teryt: string, page: string, id?: string, own: Doc = {}) =>
  link(
    id ?? `edge_teryt${teryt}_${page}_seat`,
    { source: `teryt${teryt}`, target: page, type: "seat" },
    own,
  );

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

function migrate(list: object[], ...flags: string[]): Promise<string> {
  const file = join(folder, "list.jsonl");
  writeFileSync(file, list.map((row) => JSON.stringify(row)).join("\n"));
  return run(file, ...flags);
}

const receipts = () =>
  readdirSync(folder)
    .filter((name) => name.includes("receipt"))
    .map((name) => join(folder, name));

const undo = (...flags: string[]) => run("--undo", receipts()[0]!, ...flags);

const remaining = (report: string) =>
  JSON.parse(/^Remaining to migrate: (.*)$/m.exec(report)![1]!) as Doc;

/** The bank stands in 9802, and the register says 9901. */
const LIST = [{ krs: BANK, teryt: "990101", from: "teryt9802" }];

beforeEach(() => {
  vi.stubEnv("FIRESTORE_EMULATOR_HOST", "nowhere");
  folder = mkdtempSync(join(tmpdir(), "stale-seats-"));
  emptyDatabase();
  region("99", "Zmyślone");
  region("9901", "Powiat zmyślony");
  region("9802", "Powiat daleki");
  company("bank", BANK, "BANK ZMYŚLONY");
  company("water", WATER, "WODOCIĄGI ZMYŚLONE");
  seat("9802", "bank");
  seat("9901", "water");
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(folder, { recursive: true });
});

describe("fix-stale-seats", () => {
  it("moves a seat and its revisions to the id of the region it goes to", async () => {
    const before = new Map(stored);
    const was = stored.get("edges/edge_teryt9802_bank_seat")!;

    const report = await migrate(LIST, "--commit");

    const id = "edge_teryt9901_bank_seat";
    expect(stored.get(`edges/${id}`)).toEqual({ ...was, source: "teryt9901" });
    expect(stored.has("edges/edge_teryt9802_bank_seat")).toBe(false);
    expect(stored.get("revisions/rev-edge_teryt9802_bank_seat")).toMatchObject({
      node_id: id,
      data: { source: "teryt9901", target: "bank", type: "seat" },
      status: "approved",
    });
    // Nothing else is written.
    expect(stored.size).toBe(before.size);
    expect(stored.get("nodes/bank")).toBe(before.get("nodes/bank"));
    expect(report).toContain("BANK ZMYŚLONY: Powiat daleki -> Powiat zmyślony");
    expect(report).toContain("Moved: 1 seats, and 0 halves of gminy merged.");
  });

  it("keeps the id of a seat from before ids were derived", async () => {
    company("mill", "0000000103", "MŁYN ZMYŚLONY");
    seat("9802", "mill", "by-hand");

    await migrate([{ krs: "0000000103", teryt: "9901" }], "--commit");

    expect(stored.get("edges/by-hand")).toMatchObject({ source: "teryt9901" });
    expect(stored.get("revisions/rev-by-hand")).toMatchObject({
      node_id: "by-hand",
      data: { source: "teryt9901" },
    });
  });

  it("writes nothing on a dry run, and has nothing left after the run", async () => {
    const before = new Map(stored);
    expect(remaining(await migrate(LIST))).toEqual({ seats: 1, halves: 0 });
    expect(stored).toEqual(before);
    expect(receipts()).toEqual([]);

    await migrate(LIST, "--commit");
    const after = await migrate(LIST);
    expect(remaining(after)).toEqual({ seats: 0, halves: 0 });
    expect(after).toContain("1 seated there already: BANK ZMYŚLONY");
  });

  it.each([
    ["no page", () => stored.delete("nodes/bank")],
    ["no page", () => company("bank", BANK, "B", { deleted: true })],
    ["no seat", () => stored.delete("edges/edge_teryt9802_bank_seat")],
    ["no seat", () => seat("9802", "bank", undefined, { deleted: true })],
    ["more than one seat", () => seat("99", "bank")],
    ["no region of that code", () => stored.delete("nodes/teryt9901")],
    [
      "seated elsewhere since the list was made",
      () => {
        region("9803", "Powiat trzeci");
        stored.delete("edges/edge_teryt9802_bank_seat");
        seat("9803", "bank");
      },
    ],
    [
      "another relation has the id edge_teryt9901_bank_seat",
      () => seat("9901", "bank", undefined, { deleted: true }),
    ],
  ])("leaves the company alone: %s", async (why, arrange) => {
    arrange();
    const before = new Map(stored);

    expect(await migrate(LIST, "--commit")).toContain(`1 ${why}`);
    expect(stored).toEqual(before);
    expect(remaining(await migrate(LIST))).toEqual({ seats: 0, halves: 0 });
  });

  it("does not move a seat to the region around the one it has", async () => {
    const report = await migrate([{ krs: WATER, teryt: "99" }], "--commit");
    expect(report).toContain("1 the list names only a wider region");
    expect(stored.has("edges/edge_teryt9901_water_seat")).toBe(true);
  });

  it("leaves the companies named with --skip", async () => {
    const before = new Map(stored);
    const report = await migrate(LIST, "--commit", "--skip", BANK);
    expect(report).toContain(`Skipped: ${BANK}`);
    expect(stored).toEqual(before);
  });

  it("leaves a seat somebody writes while it runs", async () => {
    const edge = "edges/edge_teryt9802_bank_seat";
    const get = Ref.prototype.get;
    vi.spyOn(Ref.prototype, "get").mockImplementation(async function (
      this: Ref,
    ) {
      const found = await get.call(this);
      // Read once for the plan; written before the commit reads it again.
      if (this.path === edge) {
        stored.set(edge, { ...stored.get(edge), published: false });
      }
      return found;
    });

    expect(await migrate(LIST, "--commit")).toContain("1 written meanwhile");
    expect(stored.get(edge)).toMatchObject({ source: "teryt9802" });
  });
});

describe("a half of a gmina", () => {
  const HALF = [{ half: "teryt9901014" }];

  beforeEach(() => {
    region("9901013", "Gmina Zmyślona");
    region("9901014", "Miasto Zmyślone", { user: "by-hand" });
    const owns = (source: string, target: string) => ({
      source,
      target,
      type: "owns",
    });
    link("edge_teryt9901_teryt9901013_owns", owns("teryt9901", "teryt9901013"));
    link("above", owns("teryt99", "teryt9901014"));
    link("mayor", {
      source: "person",
      target: "teryt9901014",
      type: "employed",
      name: "burmistrz",
    });
    link("article", {
      source: "article",
      target: "teryt9901014",
      type: "mentions",
    });
  });

  it("merges into the gmina, which keeps the powiat above it", async () => {
    const gmina = stored.get("nodes/teryt9901013");

    const report = await migrate(HALF, "--commit");

    for (const id of ["mayor", "article"]) {
      expect(stored.get(`edges/${id}`)).toMatchObject({
        target: "teryt9901013",
        published: true,
      });
    }
    expect(stored.get("edges/above")).toMatchObject({
      target: "teryt9901014",
      deleted: true,
      published: false,
    });
    expect(stored.get("nodes/teryt9901014")).toMatchObject({
      deleted: true,
      published: false,
      merged_into: "teryt9901013",
    });
    expect(stored.get("nodes/teryt9901013")).toBe(gmina);
    expect(report).toContain("Miasto Zmyślone: into its gmina");
    expect(report).toContain("Moved: 0 seats, and 1 halves of gminy merged.");
    expect(await migrate(HALF)).toContain("1 merged already: Miasto Zmyślone");
  });

  it.each([
    ["Nie ma strony o id", () => stored.delete("nodes/teryt9901013")],
    ["taken down", () => region("9901013", "Gmina", { deleted: true })],
    ["taken down", () => region("9901014", "Miasto", { deleted: true })],
  ])("stays as it is where a page is missing: %s", async (why, arrange) => {
    arrange();
    const before = new Map(stored);

    expect(await migrate(HALF, "--commit")).toContain(why);
    expect(stored).toEqual(before);
  });

  it("is the town or the villages, and nothing else", () => {
    expect(parseHalves('{"half": "teryt9901015"}\n{"krs": "1"}')).toEqual([
      "teryt9901015",
    ]);
    expect(() => parseHalves('{"half": "teryt9901013"}')).toThrow("no half");
  });
});

describe("--undo", () => {
  it("puts back the seats and the half of the receipt as they were", async () => {
    region("9901013", "Gmina Zmyślona");
    region("9901014", "Miasto Zmyślone");
    link("mayor", {
      source: "person",
      target: "teryt9901014",
      type: "employed",
      name: "burmistrz",
    });
    const before = new Map(stored);
    const list = [...LIST, { half: "teryt9901014" }];
    const report = await migrate(list, "--commit");
    expect(report).toContain(`Receipt: ${receipts()[0]}`);
    expect(stored).not.toEqual(before);

    expect(remaining(await undo())).toEqual({ pages: 2 });
    await undo("--commit");

    // The merge's row in the audit log stays, as the site keeps those.
    for (const path of stored.keys()) {
      if (path.startsWith("audit/")) stored.delete(path);
    }
    expect(stored).toEqual(before);
    expect(remaining(await undo())).toEqual({ pages: 0 });
    expect(remaining(await migrate(list))).toEqual({ seats: 1, halves: 1 });
  });

  it("leaves a seat somebody has written to since, and puts no other", async () => {
    await migrate(LIST, "--commit");
    const path = "edges/edge_teryt9901_bank_seat";
    stored.set(path, { ...stored.get(path), source: "teryt99" });
    const before = new Map(stored);

    const report = await undo("--commit");
    expect(report).toContain(`left alone, ${path} changed since`);
    expect(report).toContain("Put back: 0.");
    expect(stored).toEqual(before);
  });

  it("has every seat a run broken off had moved", async () => {
    seat("9802", "water", "edge_teryt9802_water_seat");
    stored.delete("edges/edge_teryt9901_water_seat");
    stored.delete("revisions/rev-edge_teryt9901_water_seat");
    const before = new Map(stored);
    next.failFrom = 2;

    const list = [...LIST, { krs: WATER, teryt: "9901" }];
    await expect(migrate(list, "--commit")).rejects.toThrow("connection lost");
    expect(stored.has("edges/edge_teryt9901_bank_seat")).toBe(true);
    expect(stored.has("edges/edge_teryt9802_water_seat")).toBe(true);

    next.failFrom = Number.POSITIVE_INFINITY;
    await undo("--commit");
    expect(stored).toEqual(before);
  });

  it("refuses the receipt of another database", async () => {
    await migrate(LIST, "--commit");
    const [file] = receipts();
    const receipt = JSON.parse(readFileSync(file!, "utf8")) as Doc;
    writeFileSync(file!, JSON.stringify({ ...receipt, target: "PRODUCTION" }));

    await expect(undo()).rejects.toThrow("That receipt is from PRODUCTION");
  });
});
