import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  checkEdge,
  main,
  ofTiers,
  planSchema,
} from "../../scripts/migrate/remove-namesake-jobs";

// The people and places here are made up.

type Data = Record<string, unknown>;

/** The database: each document by its path. */
let stored: Map<string, Data>;
let made = 0;

/** The part of Firestore a removal uses. A batch writes at its commit. */
const db = {
  collection: (name: string) => ({
    doc: (id = `made-${++made}`) => {
      const path = `${name}/${id}`;
      const data = () => stored.get(path);
      const get = async () => ({ id, exists: stored.has(path), data });
      return { id, path, parent: { id: name }, get };
    },
    where: (field: string, _op: string, value: unknown) => ({
      get: async () => ({
        docs: [...stored]
          .filter(([path]) => path.startsWith(`${name}/`))
          .filter(([, data]) => data[field] === value)
          .map(([path, data]) => ({
            id: path.slice(name.length + 1),
            data: () => data,
          })),
      }),
    }),
  }),
  batch: () => {
    const writes: [string, Data][] = [];
    return {
      set: (to: { path: string }, data: Data) => writes.push([to.path, data]),
      commit: async () =>
        writes.forEach(([path, data]) => stored.set(path, data)),
    };
  },
};

vi.mock("firebase-admin/app", () => ({ initializeApp: vi.fn() }));
vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => db,
  // All that is asked of it is its `now`.
  Timestamp: Date,
  FieldValue: {},
}));

const AUTHOR = "migration:remove-namesake-jobs";
const REASON = "Imiennik. Kandydat jest o dziesięć lat starszy.";

/** A candidacy as a plan lists it. */
const listed = (edge: string, overrides: Data = {}) => ({
  edge,
  target: "teryt9901",
  year: "2014",
  office: "Rada gminy",
  reason: REASON,
  ...overrides,
});

/** A plan taking these candidacies off one page. */
const plan = (...remove_runs: Data[]) => ({
  pages: [{ page: "page1", expect_link: null, remove_runs }],
});

/** The same candidacy as an upload stored it. */
function store(edge: string, overrides: Data = {}) {
  stored.set(`edges/${edge}`, {
    type: "election",
    source: "page1",
    target: "teryt9901",
    position: "Rada gminy",
    start_date: "2014-01-01",
    published: true,
    ...overrides,
  });
  stored.set(`revisions/upload-${edge}`, {
    node_id: edge,
    update_automatic: true,
    update_user: "uploader",
  });
}

function edge(id: string) {
  return stored.get(`edges/${id}`);
}

/** What the migration wrote in a collection. */
function filed(collection: string) {
  return [...stored]
    .filter(([path]) => path.startsWith(`${collection}/made-`))
    .map(([, data]) => data);
}

let folder: string;
const argv = process.argv;
const info = console.info;

/** Runs the migration as a person does, and returns its report. */
async function migrate(input: Data, ...flags: string[]): Promise<string> {
  const file = join(folder, "plan.json");
  writeFileSync(file, JSON.stringify(input));
  process.argv = ["node", "test", "--input", file, ...flags];
  const log = vi.spyOn(console, "log").mockImplementation(() => {});
  log.mockClear();
  await main();
  return log.mock.calls.map(([line]) => String(line)).join("\n");
}

beforeEach(() => {
  // By day: nothing is written while the night's import may be running.
  vi.useFakeTimers({ now: new Date("2026-12-29T11:00:00Z"), toFake: ["Date"] });
  vi.stubEnv("FIRESTORE_EMULATOR_HOST", "nowhere");
  folder = mkdtempSync(join(tmpdir(), "namesake-candidacies-"));
  stored = new Map<string, Data>([
    ["nodes/page1", { type: "person", name: "Ambroży Zmyślony" }],
  ]);
});

afterEach(() => {
  rmSync(folder, { recursive: true });
  process.argv = argv;
  console.info = info;
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("planSchema's candidacies", () => {
  it("reads a page with none as leaving them alone", () => {
    const { pages } = planSchema.parse({
      pages: [{ page: "page1", expect_link: null }],
    });
    expect(pages[0]!.remove_runs).toEqual([]);
  });

  it("takes a year as text or a number, and one with no office or tier", () => {
    expect(() =>
      planSchema.parse(
        plan(
          listed("run1", { tier: 2 }),
          listed("run2", { year: 2014, office: "" }),
          listed("run3", { office: null }),
        ),
      ),
    ).not.toThrow();
  });

  it("refuses a reason the night would not read as a namesake's", () => {
    // „Duplikat” does not say whose the candidacy is, so the night would go
    // on giving the person that PKW record.
    expect(() =>
      planSchema.parse(plan(listed("run1", { reason: "Duplikat" }))),
    ).toThrow("Imiennik.");
  });
});

describe("checkEdge on a candidacy", () => {
  const upload = [{ update_automatic: true, update_user: "uploader" }];
  const relation = (type: string) => ({
    type,
    source: "page1",
    target: "teryt9901",
  });

  it("takes a candidacy, and nothing else, when asked for one", () => {
    const check = (type: string) =>
      checkEdge(relation(type), "page1", "teryt9901", upload, "election");
    expect(check("election")).toEqual({ act: true });
    expect(check("employed")).toMatchObject({ act: false, done: false });
    expect(check("mentions")).toMatchObject({ act: false, done: false });
  });
});

describe("ofTiers", () => {
  const [step] = planSchema.parse(
    plan(
      listed("first", { tier: 1 }),
      listed("third", { tier: 3 }),
      listed("untiered"),
    ),
  ).pages;
  const left = (tiers?: number[]) =>
    ofTiers(step!, tiers).remove_runs.map((run) => run.edge);

  it("leaves every candidacy where no tiers are named", () => {
    expect(left()).toEqual(["first", "third", "untiered"]);
  });

  it("leaves only those of a named tier", () => {
    expect(left([1])).toEqual(["first"]);
    expect(left([1, 2, 3])).toEqual(["first", "third"]);
  });
});

describe("the migration", () => {
  it("takes a candidacy off as an administrator's removal does", async () => {
    store("run1");
    const report = await migrate(plan(listed("run1")), "--commit");

    expect(edge("run1")).toMatchObject({
      position: "Rada gminy",
      deleted: true,
      delete_reason: REASON,
      published: false,
    });
    expect(filed("revisions")).toMatchObject([
      { node_id: "run1", status: "approved", update_user: AUTHOR },
    ]);
    expect(filed("audit")).toMatchObject([
      { action: "delete", target_id: "run1", user: AUTHOR, reason: REASON },
    ]);
    expect(report).toContain("remove the candidacy run1 (2014 Rada gminy)");
    expect(report).toContain("Wrote: ");
    expect(report).toContain(" 1 candidacies,");
  });

  it("says what it would take off on a dry run, and writes nothing", async () => {
    store("run1");
    const before = new Map(stored);
    const report = await migrate(plan(listed("run1")));

    expect(stored).toEqual(before);
    expect(report).toContain("Would write: ");
    expect(report).toContain('"candidacies":1');
  });

  it("logs each removal under --verbose", async () => {
    store("run1");
    const logged = vi.spyOn(console, "info").mockImplementation(() => {});
    await migrate(plan(listed("run1")), "--verbose");

    expect(logged).toHaveBeenCalledWith(
      expect.stringContaining("Audit delete edges/run1"),
    );
  });

  it("counts a candidacy already removed as done", async () => {
    store("run1");
    await migrate(plan(listed("run1")), "--commit");
    const once = new Map(stored);
    const report = await migrate(plan(listed("run1")), "--commit");

    expect(stored).toEqual(once);
    expect(report).toContain(" 0 candidacies,");
    expect(report).toContain("Already done: 1. Skipped: 0.");
  });

  it("leaves what is not the candidacy the review saw", async () => {
    store("moved", { source: "page2" });
    store("elsewhere", { target: "teryt9902" });
    store("job", { type: "employed" });
    store("edited");
    stored.set("revisions/edit", {
      node_id: "edited",
      update_automatic: false,
      update_user: "reviewer",
    });
    const before = new Map(stored);
    const report = await migrate(
      plan(...["moved", "elsewhere", "job", "edited"].map((id) => listed(id))),
      "--commit",
    );

    expect(stored).toEqual(before);
    expect(report).toContain("Already done: 0. Skipped: 4.");
  });

  it("takes one a person wrote only where the plan names them", async () => {
    store("run1");
    stored.set("revisions/edit", {
      node_id: "run1",
      update_automatic: false,
      update_user: "migration:another",
    });
    const named = (written_by?: string) =>
      migrate(plan(listed("run1", { written_by })), "--commit");

    expect(await named()).toContain("Already done: 0. Skipped: 1.");
    expect(await named("reviewer")).toContain("Skipped: 1.");
    expect(await named("migration:another")).toContain(" 1 candidacies,");
    expect(edge("run1")).toHaveProperty("deleted", true);
  });

  it("takes a mention off alike", async () => {
    store("mention1", { type: "mentions", target: "list1" });
    const mention = { edge: "mention1", target: "list1", reason: "Imiennik" };
    const [page] = plan().pages;
    const report = await migrate(
      { pages: [{ ...page, remove_mentions: [mention] }] },
      "--commit",
    );

    expect(edge("mention1")).toHaveProperty("deleted", true);
    expect(report).toContain(" 1 mentions, 0 candidacies,");
  });

  it("counts the candidacies of a page it refuses as skipped", async () => {
    store("run1");
    stored.set("nodes/page1", {
      ...stored.get("nodes/page1"),
      rejestrIo: "https://rejestr.io/osoby/99999999",
    });
    const report = await migrate(plan(listed("run1")), "--commit");

    expect(edge("run1")).not.toHaveProperty("deleted");
    expect(report).toContain("Skipped: 1.");
  });

  it("takes off only the tiers --tiers names", async () => {
    for (const id of ["first", "second", "third", "untiered"]) store(id);
    const report = await migrate(
      plan(
        listed("first", { tier: 1 }),
        listed("second", { tier: 2 }),
        listed("third", { tier: 3 }),
        listed("untiered"),
      ),
      "--commit",
      "--tiers",
      "1,2",
    );

    expect(edge("first")).toHaveProperty("deleted", true);
    expect(edge("second")).toHaveProperty("deleted", true);
    expect(edge("third")).not.toHaveProperty("deleted");
    expect(edge("untiered")).not.toHaveProperty("deleted");
    expect(report).toContain(" 2 candidacies,");
    expect(report).toContain("Left out by --tiers: 2.");
  });

  it.each([{ after: [] }, { after: ["--commit"] }, { after: ["first"] }])(
    "stops where --tiers names no tier: $after",
    async ({ after }) => {
      store("run1");
      vi.spyOn(console, "error").mockImplementation(() => {});
      vi.spyOn(process, "exit").mockImplementation(() => {
        throw new Error("stopped");
      });

      await expect(
        migrate(plan(listed("run1")), "--tiers", ...after),
      ).rejects.toThrow(/stopped|--tiers/);
      expect(edge("run1")).not.toHaveProperty("deleted");
    },
  );
});
