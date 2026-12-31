import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import {
  parsePlan,
  parseReceipt,
  pickPages,
  publishRuns,
  report,
  undoRuns,
  type PlanPage,
  type ReceiptPage,
} from "../../scripts/ops/publish-runs";
import { updated } from "../server/updated";

/**
 * A Firestore double over an in-memory map. What a run writes comes from the
 * site's own helpers, not from mocks of them, so what is checked is the
 * documents it leaves. A batch applies whole or not at all.
 */
const { DELETE, FakeTimestamp, importRunning } = vi.hoisted(() => {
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
    DELETE: Symbol("delete"),
    FakeTimestamp,
    importRunning: vi.fn(async () => false),
  };
});

vi.mock("firebase-admin/firestore", () => ({
  Timestamp: FakeTimestamp,
  FieldValue: { delete: () => DELETE },
  getFirestore: vi.fn(),
}));
vi.mock("firebase-admin/app", () => ({ getApp: vi.fn() }));
vi.mock("../../server/utils/jobs", () => ({
  peopleImportRunning: importRunning,
}));

type Doc = Record<string, unknown>;

const SIGNATURE = "migration:publish-own-candidacies";
let stored: Map<string, Doc>;
let ids: number;
let commits: number;
/** Makes the commits fail from this one on, as a lost connection would. */
let failFrom: number;
let printed: string[];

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
  async get() {
    return snapshot(this);
  }
}

/** The document as it is now, whatever is written after. */
const snapshot = ({ id, path }: Ref) => {
  const data = stored.get(path);
  return { id, exists: !!data, data: () => data && { ...data } };
};

const collection = (name: string) => ({
  doc: (id?: string) => new Ref(name, id ?? `new-${++ids}`),
  where: (field: string, op: string, value: unknown) => ({
    get: async () => ({
      docs: [...stored]
        .filter(([path]) => path.startsWith(`${name}/`))
        .filter(([, data]) =>
          op === "in"
            ? (value as unknown[]).includes(data[field])
            : data[field] === value,
        )
        .map(([path]) => snapshot(new Ref(name, path.split("/")[1]!))),
    }),
  }),
});

const batch = () => {
  const writes: (() => void)[] = [];
  return {
    set: ({ path }: Ref, data: Doc) =>
      writes.push(() => stored.set(path, { ...data })),
    update: ({ path }: Ref, data: Doc) =>
      writes.push(() =>
        stored.set(path, updated(stored.get(path)!, data, DELETE)),
      ),
    delete: ({ path }: Ref) => writes.push(() => stored.delete(path)),
    commit: async () => {
      if (++commits >= failFrom) throw new Error("connection lost");
      for (const write of writes) write();
    },
  };
};

const db = {
  collection,
  getAll: async (...refs: Ref[]) => refs.map(snapshot),
  batch,
} as unknown as Firestore;

const read = (path: string) => stored.get(path);
/** Every document; a write replaces one and changes none in place. */
const state = () => Object.fromEntries(stored);
const isUp = (path: string) => read(path)?.published === true;
const paths = (start: string) =>
  [...stored.keys()].filter((path) => path.startsWith(start));

function change(path: string, fields: Doc) {
  stored.set(path, { ...stored.get(path), ...fields });
}

function person(id: string, name: string, own: Doc = {}): PlanPage {
  const data = { type: "person", name, parties: ["PO"] };
  stored.set(`nodes/${id}`, {
    ...data,
    published: true,
    revision_id: new Ref("revisions", `rev-${id}`),
    stats: { nodeGroupSize: 0, isApproved: true, factsCount: 0 },
    ...own,
  });
  stored.set(`revisions/rev-${id}`, { node_id: id, data, status: "approved" });
  return { page: id, name, born: null, link: null, runs: [] };
}

/** A draft run of the page's in powiat 0217, waiting for its first review, and
 * the plan's line about it. */
function run(plan: PlanPage, id: string, year: string, own: Doc = {}): void {
  const data = {
    type: "election",
    name: "kandydatura",
    source: plan.page,
    target: "teryt0217",
    position: "Rada powiatu",
    committee: "KWW Razem dla Powiatu",
    start_date: `${year}-01-01`,
    ...own,
  };
  stored.set(`edges/${id}`, { ...data, published: false });
  stored.set(`revisions/rev-${id}`, revision(id, data));
  plan.runs.push({
    edge: id,
    target: data.target,
    year,
    office: data.position,
    committee: data.committee,
    elected: (own.elected as boolean | undefined) ?? false,
  });
}

const revision = (id: string, data: Doc, own: Doc = {}): Doc => ({
  node_id: id,
  collection: "edges",
  data,
  status: "pending",
  update_user: "pipeline-people-import",
  update_automatic: true,
  update_time: "2026-12-01T03:00:00.000Z",
  ...own,
});

let anna: PlanPage;
let ewa: PlanPage;
let receipt: ReceiptPage[];

const publish = (plan: readonly PlanPage[], commit = true) =>
  publishRuns(db, plan, commit, (page) => receipt.push(page));

/** Undoes what the receipt says once it has been to the disk and back. */
const undo = (commit = true) => {
  const at = new Date().toISOString();
  const saved = { target: "emulator", at, pages: receipt };
  return undoRuns(db, parseReceipt(JSON.stringify(saved)), commit);
};

const reasons = (outcome: { refused: { run: string; why: string }[] }) =>
  outcome.refused.map(({ run, why }) => `${run}: ${why}`);

beforeEach(() => {
  vi.useFakeTimers({ now: new Date("2026-12-29T11:00:00Z"), toFake: ["Date"] });
  printed = [];
  vi.spyOn(console, "log").mockImplementation((line) => printed.push(line));
  vi.spyOn(console, "info").mockImplementation(() => {});
  importRunning.mockReset().mockResolvedValue(false);
  stored = new Map();
  ids = 0;
  commits = 0;
  failFrom = Infinity;
  receipt = [];
  for (const id of ["teryt0217", "teryt02", "teryt1405"]) {
    stored.set(`nodes/${id}`, { type: "region", name: id, published: true });
  }
  anna = person("anna", "Anna Zmyślona");
  run(anna, "anna-2018", "2018", { elected: true });
  run(anna, "anna-2024", "2024", { party: "PSL" });
  ewa = person("ewa", "Ewa Zmyślona");
  run(ewa, "ewa-2024", "2024");
});

describe("publishing a plan", () => {
  it("puts a page's runs and their party up in one commit, signed as a migration", async () => {
    run(anna, "anna-unlisted", "2010");
    anna.runs.pop();

    expect(await publish([anna])).toEqual({
      pages: 1,
      runs: 2,
      lists: 1,
      already: 0,
      refused: [],
      stopped: null,
    });

    expect(commits).toBe(1);
    for (const id of ["anna-2018", "anna-2024"]) {
      expect(read(`edges/${id}`)).toMatchObject({
        published: true,
        revision_id: { id: `rev-${id}` },
      });
      expect(read(`revisions/rev-${id}`)).toMatchObject({
        status: "approved",
        review_user: SIGNATURE,
      });
    }
    expect(isUp("edges/anna-unlisted")).toBe(false);
    expect(read("nodes/anna")).toMatchObject({
      parties: ["PO", "PSL"],
      published: true,
      revision_id: { id: "new-1" },
    });
    expect(read("revisions/new-1")).toMatchObject({
      status: "approved",
      update_user: SIGNATURE,
      update_automatic: true,
      data: { parties: ["PO", "PSL"] },
    });
    expect(paths("audit/")).toEqual([]);
  });

  it("leaves what somebody else writes on the page meanwhile", async () => {
    const meanwhile = {
      content: "radna",
      stats: { nodeGroupSize: 4, isApproved: true, factsCount: 2 },
    };

    await publishRuns(db, [anna], true, () => change("nodes/anna", meanwhile));

    expect(read("nodes/anna")).toMatchObject({
      ...meanwhile,
      parties: ["PO", "PSL"],
    });
  });

  it.each<[string, Doc]>([
    ["has set the parties", { parties: ["PSL"], partiesSource: "manual" }],
    ["has hidden the page", { published: false }],
  ])("puts nothing up where somebody %s meanwhile", async (_what, fields) => {
    let reads = 0;
    vi.spyOn(Ref.prototype, "get").mockImplementation(async function (
      this: Ref,
    ) {
      const found = snapshot(this);
      if (this.path === "nodes/anna" && ++reads === 1)
        change(this.path, fields);
      return found;
    });

    const outcome = await publish([anna]);

    expect(outcome.refused.map(({ why }) => why)).toEqual(
      Array(2).fill("somebody changed the page this minute"),
    );
    expect(commits).toBe(0);
    expect(receipt).toEqual([]);
    expect(read("nodes/anna")).toMatchObject(fields);
  });

  it("names „Inne” where the first run shows beside a paid public post", async () => {
    change("nodes/ewa", { parties: [] });
    stored.set("nodes/waterworks", { type: "place", isPublic: true });
    stored.set("edges/ewa-post", {
      type: "employed",
      source: "ewa",
      target: "waterworks",
      published: true,
    });

    expect(await publish([ewa])).toMatchObject({ runs: 1, lists: 1 });
    expect(read("nodes/ewa")?.parties).toEqual(["Inne"]);
  });

  it("leaves a list a person set as it is", async () => {
    change("nodes/anna", { partiesSource: "manual" });
    const before = read("nodes/anna");

    expect(await publish([anna])).toMatchObject({ runs: 2, lists: 0 });
    expect(read("nodes/anna")).toEqual(before);
    expect(receipt[0]!.parties).toBeNull();
  });

  it("writes nothing on a dry run, and finds nothing to do after a full run", async () => {
    const before = state();
    expect(await publish([anna, ewa], false)).toMatchObject({
      pages: 2,
      runs: 3,
      lists: 1,
    });
    expect(state()).toEqual(before);
    expect(receipt).toEqual([]);

    await publish([anna, ewa]);
    const after = state();
    for (const commit of [false, true]) {
      expect(await publish([anna, ewa], commit)).toMatchObject({
        pages: 0,
        runs: 0,
        lists: 0,
        already: 3,
        refused: [],
      });
    }
    expect(state()).toEqual(after);
    expect(receipt).toHaveLength(2);
  });

  it("points no run at a proposal it does not hold", async () => {
    const proposal = { ...read("revisions/rev-ewa-2024")!.data!, term: "VII" };
    stored.set(
      "revisions/later",
      revision("ewa-2024", proposal, {
        update_time: "2026-12-20T03:00:00.000Z",
      }),
    );

    await publish([ewa]);

    expect(read("edges/ewa-2024")?.revision_id).toMatchObject({
      id: "rev-ewa-2024",
    });
    expect(read("revisions/later")?.status).toBe("pending");
  });
});

describe("a run that is refused", () => {
  const edge = "edges/anna-2018";
  const cases: [why: string, wrong: () => unknown][] = [
    ["not a relation of the page", () => stored.delete(edge)],
    ["not a relation of the page", () => change(edge, { source: "ewa" })],
    ["removed", () => change(edge, { deleted: true })],
    ["not a candidacy", () => change(edge, { type: "employed" })],
    ["not as in the plan: place", () => change(edge, { target: "teryt1405" })],
    [
      "not as in the plan: year",
      () => change(edge, { start_date: "2014-01-01" }),
    ],
    ["not as in the plan: office", () => change(edge, { position: "Wójt" })],
    ["not as in the plan: committee", () => change(edge, { committee: "" })],
    ["not as in the plan: result", () => change(edge, { elected: false })],
    [
      "its region is not public",
      () => change("nodes/teryt0217", { published: false }),
    ],
    [
      "a revision of it was rejected",
      () =>
        stored.set(
          "revisions/no",
          revision("anna-2018", {}, { status: "rejected" }),
        ),
    ],
    [
      "a person's proposal waits",
      () =>
        stored.set(
          "revisions/mine",
          revision(
            "anna-2018",
            {},
            {
              update_user: "reader",
              update_automatic: false,
            },
          ),
        ),
    ],
    [
      "hidden by a person",
      () => {
        audit("publish", "owner", "2026-11-01");
        audit("unpublish", "owner", "2026-11-02");
      },
    ],
  ];

  function audit(action: string, user: string, at: string) {
    const row = { action, target_id: "anna-2018", user, at };
    stored.set(`audit/${paths("audit/").length}`, row);
  }

  it.each(cases)("%s", async (why, wrong) => {
    // The other run elsewhere, so that a region gone takes only this one.
    change("edges/anna-2024", { target: "teryt02" });
    anna.runs[1]!.target = "teryt02";
    wrong();

    const outcome = await publish([anna]);

    expect(reasons(outcome)).toEqual([`2018 Rada powiatu: ${why}`]);
    expect(outcome.runs).toBe(1);
    expect(isUp(edge)).toBe(false);
    expect(isUp("edges/anna-2024")).toBe(true);
  });

  it("leaves a row where the last word on it was a script's take-down", async () => {
    // The night allows nothing public whose last row says it was taken down.
    audit("unpublish", "migration:some-repair", "2026-11-02");

    await publish([anna]);

    const rows = paths("audit/").map((path) => read(path)!);
    expect(rows.at(-1)).toMatchObject({ action: "publish", user: SIGNATURE });
    // The other run, which nobody took down, gets none.
    expect(new Set(rows.map((row) => row.target_id))).toEqual(
      new Set(["anna-2018"]),
    );
  });

  it("goes up where a script hid it, or somebody put it back since", async () => {
    audit("unpublish", "migration:some-repair", "2026-11-02");
    expect(await publish([anna], false)).toMatchObject({ runs: 2 });

    audit("unpublish", "owner", "2026-11-03");
    audit("publish", "owner", "2026-11-04");
    expect(await publish([anna], false)).toMatchObject({ runs: 2 });
  });

  it("takes no field missing for a change of an empty one", async () => {
    change("edges/ewa-2024", { position: "", committee: undefined });
    Object.assign(ewa.runs[0]!, { office: null, committee: null });

    expect(await publish([ewa], false)).toMatchObject({ runs: 1, refused: [] });
  });

  it.each([
    ["no person page there", () => stored.delete("nodes/anna")],
    ["no person page there", () => change("nodes/anna", { type: "place" })],
    ["no person page there", () => change("nodes/anna", { deleted: true })],
    [
      "no person page there",
      () => change("nodes/anna", { merged_into: "ewa" }),
    ],
    [
      "the page is not public",
      () => change("nodes/anna", { published: false }),
    ],
    [
      "the page is marked as two people",
      () => change("nodes/anna", { needs_split: true }),
    ],
    [
      "the page is not as in the plan: name, birth date, register link",
      () =>
        change("nodes/anna", {
          name: "Anna Inna",
          birthDate: "1970-07-07",
          rejestrIo: "https://rejestr.io/osoby/11111111",
        }),
    ],
  ])("with its whole page: %s", async (why, wrong) => {
    wrong();
    const before = read("edges/anna-2018");

    const outcome = await publish([anna, ewa]);

    expect(outcome).toMatchObject({ pages: 1, runs: 1 });
    expect(outcome.refused).toMatchObject([
      { page: "anna", run: "2018 Rada powiatu" },
      { page: "anna", run: "2024 Rada powiatu" },
    ]);
    for (const row of outcome.refused) expect(row.why).toContain(why);
    expect(read("edges/anna-2018")).toEqual(before);
  });
});

describe("the person of the plan", () => {
  it("is told by the number in the link, and no date from an empty one", async () => {
    const link = "https://rejestr.io/osoby/11111111";
    change("nodes/anna", { birthDate: "", rejestrIo: `${link}/anna-kowalska` });
    expect(await publish([{ ...anna, link }], false)).toMatchObject({
      runs: 2,
      refused: [],
    });
  });
});

describe("two places in one election", () => {
  const why = "would stand in two places at once";

  it("holds back a listed run that clashes with a live one", async () => {
    run(anna, "anna-far", "2024", { target: "teryt1405", party: "PSL" });
    anna.runs.pop();
    change("edges/anna-far", { published: true });

    const outcome = await publish([anna]);

    expect(reasons(outcome)).toEqual([`2024 Rada powiatu: ${why}`]);
    expect(isUp("edges/anna-2018")).toBe(true);
    expect(isUp("edges/anna-2024")).toBe(false);
    // Its party stays off the page with it.
    expect(read("nodes/anna")?.parties).toEqual(["PO"]);
  });

  it("holds back both of two listed runs that clash", async () => {
    run(anna, "anna-far", "2024", { target: "teryt1405", position: "Wójt" });

    const outcome = await publish([anna]);

    expect(reasons(outcome)).toEqual([
      `2024 Rada powiatu: ${why}`,
      `2024 Wójt: ${why}`,
    ]);
    expect(outcome.runs).toBe(1);
  });

  it("lets up a run of another year beside a clash that is live already", async () => {
    run(anna, "live-a", "2014");
    run(anna, "live-b", "2014", { target: "teryt1405" });
    anna.runs.splice(2);
    change("edges/live-a", { published: true });
    change("edges/live-b", { published: true });

    expect(await publish([anna])).toMatchObject({ runs: 2, refused: [] });
  });
});

describe("a run cut short", () => {
  it("leaves whole pages, each named in the receipt, and a rerun does the rest", async () => {
    failFrom = 2;
    const before = state();
    await expect(publish([ewa, anna])).rejects.toThrow("connection lost");

    expect(isUp("edges/ewa-2024")).toBe(true);
    for (const path of ["nodes/anna", "edges/anna-2018", "edges/anna-2024"]) {
      expect(read(path)).toEqual(before[path]);
    }
    expect(receipt.map(({ page }) => page)).toEqual(["ewa", "anna"]);

    failFrom = Infinity;
    expect(await publish([ewa, anna])).toMatchObject({
      pages: 1,
      runs: 2,
      lists: 1,
      already: 1,
    });
    expect(read("nodes/anna")?.parties).toEqual(["PO", "PSL"]);

    // Both receipts put together put everything back.
    await undo();
    expect(state()).toEqual(before);
  });

  it("stops before the next page once an import starts", async () => {
    importRunning.mockResolvedValueOnce(false).mockResolvedValue(true);

    expect(await publish([ewa, anna])).toMatchObject({
      pages: 1,
      stopped: "a people import is running",
    });
    expect(isUp("edges/anna-2018")).toBe(false);
    expect(await undo()).toMatchObject({
      pages: 0,
      stopped: "a people import is running",
    });
    expect(isUp("edges/ewa-2024")).toBe(true);
  });
});

describe("--undo", () => {
  it("puts back every field the run wrote, whatever was there", async () => {
    // Approved by an import before, so only its visibility changes.
    change("edges/anna-2018", {
      revision_id: new Ref("revisions", "rev-anna-2018"),
    });
    change("revisions/rev-anna-2018", {
      status: "approved",
      review_user: "pipeline-people-import",
      review_time: new FakeTimestamp(1_700_000_000, 123),
    });
    // From before revisions had a status.
    const { status: _status, ...old } = read("revisions/rev-anna-2024")!;
    stored.set("revisions/rev-anna-2024", old);
    // Reviewed, though the run never pointed at it.
    change("revisions/rev-ewa-2024", {
      status: "approved",
      review_user: "reader",
      review_time: new FakeTimestamp(1_600_000_000, 7),
      reject_reason: "wcześniej odrzucona",
    });
    change("nodes/ewa", { parties: ["Inne"], mainParty: "Inne" });
    change("edges/ewa-2024", { party: "PSL" });
    change("revisions/rev-ewa-2024", {
      data: { ...(old.data as Doc), ...read("edges/ewa-2024") },
    });
    const before = state();

    await publish([anna, ewa]);
    expect(read("nodes/ewa")).toMatchObject({ parties: ["PSL"] });
    expect(read("nodes/ewa")?.mainParty).toBe("");
    const after = state();

    const all = { pages: 2, runs: 3, lists: 2, refused: [], stopped: null };
    expect(await undo(false)).toMatchObject(all);
    expect(state()).toEqual(after);
    expect(await undo()).toMatchObject(all);
    expect(state()).toEqual(before);

    // Nobody hid them, so the plan can go up again.
    expect(await publish([anna, ewa], false)).toMatchObject({ runs: 3 });
    expect(await undo()).toMatchObject({ pages: 0, runs: 0, lists: 0 });
    expect(state()).toEqual(before);
  });

  it.each([
    [
      "not public any more",
      () => change("edges/anna-2024", { published: false }),
    ],
    [
      "not a relation of the page any more",
      () => change("edges/anna-2024", { source: "ewa" }),
    ],
    [
      "edited since",
      () =>
        change("edges/anna-2024", { revision_id: new Ref("revisions", "x") }),
    ],
    [
      "reviewed since",
      () => change("revisions/rev-anna-2024", { review_user: "reader" }),
    ],
  ])("leaves a run alone: %s", async (why, edit) => {
    await publish([anna]);
    edit();
    const left = read("edges/anna-2024");

    const outcome = await undo();

    expect(reasons(outcome)).toContain(`anna-2024: ${why}`);
    expect(outcome.runs).toBe(1);
    expect(isUp("edges/anna-2018")).toBe(false);
    expect(read("edges/anna-2024")).toEqual(left);
  });

  it("keeps the party list while a run of it stays up, or somebody edited it", async () => {
    await publish([anna]);
    const kept = state();
    change("edges/anna-2024", { revision_id: new Ref("revisions", "x") });
    expect(reasons(await undo())).toEqual([
      "anna-2024: edited since",
      "party list: a run of it stays up",
    ]);
    expect(read("nodes/anna")?.parties).toEqual(["PO", "PSL"]);

    stored = new Map(Object.entries(kept));
    change("nodes/anna", { parties: ["PSL"], partiesSource: "manual" });
    expect(reasons(await undo())).toEqual(["party list: edited since"]);
    expect(read("nodes/anna")?.parties).toEqual(["PSL"]);
    expect(isUp("edges/anna-2024")).toBe(false);
  });
});

describe("--undo after somebody's work on the page", () => {
  const audit = (action: string, user: string, at: string) =>
    stored.set(`audit/${paths("audit/").length}`, {
      action,
      target_id: "anna-2018",
      user,
      at,
    });

  it("keeps a party another public run names", async () => {
    await publish([anna]);
    const kept = state();
    run(anna, "by-hand", "2014", { party: "PSL" });
    change("edges/by-hand", { published: true });

    expect(reasons(await undo())).toEqual([
      "party list: another public run names a party it adds",
    ]);
    expect(read("nodes/anna")?.parties).toEqual(["PO", "PSL"]);
    expect(isUp("edges/anna-2024")).toBe(false);

    // One the page named before keeps nothing.
    stored = new Map(Object.entries(kept));
    run(anna, "by-hand", "2014", { party: "PO" });
    change("edges/by-hand", { published: true });
    expect(await undo()).toMatchObject({ runs: 2, lists: 1, refused: [] });
    expect(read("nodes/anna")?.parties).toEqual(["PO"]);
  });

  it("leaves a run a person has published since", async () => {
    audit("publish", "owner", "2026-12-01T10:00:00.000Z");
    await publish([anna]);
    expect(await undo(false)).toMatchObject({ runs: 2, refused: [] });

    audit("unpublish", "owner", "2026-12-29T12:00:00.000Z");
    audit("publish", "owner", "2026-12-29T12:05:00.000Z");
    expect(reasons(await undo())).toEqual([
      "anna-2018: published by a person since",
      "party list: a run of it stays up",
    ]);
    expect(isUp("edges/anna-2018")).toBe(true);
    expect(isUp("edges/anna-2024")).toBe(false);
  });
});

describe("what is printed", () => {
  it("has a line a page, the refused by their reason, then the totals", async () => {
    run(anna, "anna-2014", "2014");
    for (const id of ["anna-2014", "anna-2018", "ewa-2024"]) {
      change(`edges/${id}`, { deleted: true });
    }

    report(await publish([anna, ewa], false), "Would publish", "Refused");

    const link = "https://autopush.koryta.pl/osoba";
    expect(printed.join("\n")).toBe(
      `Anna Zmyślona, runs: 1, parties: PO -> PO, PSL  ${link}/anna

Refused, removed: 3
  Anna Zmyślona: 2018 Rada powiatu, 2014 Rada powiatu  ${link}/anna
  Ewa Zmyślona: 2024 Rada powiatu  ${link}/ewa

Would publish: 1 runs on 1 pages, party lists changed: 1. Already public: 0. Refused: 3.
Readers may see the old pages for up to six hours.`,
    );
  });
});

describe("the plan and the pages of it", () => {
  const text = (...pages: unknown[]) => JSON.stringify({ pages });

  it("reads a year written as a number, and fields it has no use for", () => {
    const [first] = anna.runs;
    const page = { ...anna, runs: [{ ...first, year: 2018, why: "PESEL" }] };
    expect(parsePlan(text(page))).toEqual([{ ...anna, runs: [first] }]);
  });

  it("refuses a page or a run twice, or a field missing", () => {
    expect(() => parsePlan(text(anna, anna))).toThrow("same page");
    expect(() => parsePlan(text(anna, { ...ewa, runs: anna.runs }))).toThrow(
      "same relation",
    );
    const { office: _office, ...bare } = ewa.runs[0]!;
    expect(() => parsePlan(text({ ...ewa, runs: [bare] }))).toThrow(
      "pages.0.runs.0.office",
    );
  });

  it("takes the first --limit pages, or the one --only names", () => {
    const pages = [anna, ewa];
    expect(pickPages(pages, {})).toEqual(pages);
    expect(pickPages(pages, { limit: "1" })).toEqual([anna]);
    expect(pickPages(pages, { only: "ewa" })).toEqual([ewa]);
    expect(() => pickPages(pages, { only: "nobody" })).toThrow("nobody");
    expect(() => pickPages(pages, { limit: "0" })).toThrow("--limit");
  });
});
