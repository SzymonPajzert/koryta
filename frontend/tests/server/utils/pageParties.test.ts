import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import type { Edge } from "../../../shared/model";
import {
  fileApprovedParties,
  fileRemovalParties,
} from "../../../server/utils/pageParties";

vi.mock("firebase-admin/firestore", () => ({
  // Only `now` is reached: `createRevisionTransaction` stamps the revision.
  Timestamp: { now: () => ({}) },
  FieldValue: { delete: () => "deleted" },
}));

type Data = Record<string, unknown>;

/** Documents by path, and what the batches wrote over them. */
let stored: Map<string, Data>;
let commits: number;
let generated: number;

function docRef(collection: string, id: string) {
  const path = `${collection}/${id}`;
  return {
    id,
    path,
    parent: { id: collection },
    get: async () => snapshot(path, id),
  };
}

function snapshot(path: string, id: string) {
  const data = stored.get(path);
  return { id, exists: data !== undefined, data: () => data };
}

function batch() {
  const writes: (() => void)[] = [];
  return {
    set: ({ path }: { path: string }, data: Data) =>
      writes.push(() => stored.set(path, data)),
    update: ({ path }: { path: string }, data: Data) =>
      writes.push(() => stored.set(path, { ...stored.get(path), ...data })),
    commit: async () => {
      for (const write of writes) write();
      commits++;
    },
  };
}

const db = {
  collection: (collection: string) => ({
    doc: (id?: string) => docRef(collection, id ?? `generated-${++generated}`),
    where: (field: string, _op: string, value: unknown) => ({
      get: async () => ({
        docs: [...stored.entries()]
          .filter(
            ([path, data]) =>
              path.startsWith(`${collection}/`) && data[field] === value,
          )
          .map(([path, data]) => ({
            id: path.slice(collection.length + 1),
            data: () => data,
          })),
      }),
    }),
  }),
  getAll: async (...refs: { path: string; id: string }[]) =>
    refs.map((ref) => snapshot(ref.path, ref.id)),
  batch,
} as unknown as Firestore;

const ADMIN = { uid: "admin-uid" };

function page(id: string, data: Data = {}) {
  stored.set(`nodes/${id}`, {
    type: "person",
    name: "Tomasz Szczepański",
    published: true,
    ...data,
  });
}

function edge(id: string, data: Data) {
  stored.set(`edges/${id}`, { source: "tomasz", published: true, ...data });
  return { id, data: stored.get(`edges/${id}`) as unknown as Edge };
}

const run = (id: string, data: Data = {}) =>
  edge(id, { type: "election", target: "teryt2210", ...data });

const paidPost = () => {
  stored.set("nodes/wodociagi", { type: "place", isPublic: true });
  return edge("job", { type: "employed", target: "wodociagi" });
};

const partiesOf = (id: string) => stored.get(`nodes/${id}`)?.parties;

beforeEach(() => {
  stored = new Map();
  commits = 0;
  generated = 0;
});

describe("fileApprovedParties", () => {
  it("adds the party of a candidacy put up on the page", async () => {
    page("tomasz", { parties: ["Inne"] });
    paidPost();
    const own = run("own-2014", { party: "PO" });

    await expect(fileApprovedParties(db, ADMIN, [own])).resolves.toEqual([
      "tomasz",
    ]);

    expect(partiesOf("tomasz")).toEqual(["PO"]);
    const revision = [...stored.entries()].find(([path]) =>
      path.startsWith("revisions/"),
    )?.[1];
    expect(revision).toMatchObject({
      node_id: "tomasz",
      status: "approved",
      update_user: "admin-uid",
      update_automatic: true,
      data: { parties: ["PO"] },
    });
  });

  it("gives a page published by hand „Inne” once it shows a candidacy and a paid post", async () => {
    page("tomasz", { parties: [] });
    const job = paidPost();
    const kww = run("kww-2024", { committee: "KWW TOMASZA SZCZEPAŃSKIEGO" });

    await fileApprovedParties(db, ADMIN, [kww, job]);

    expect(partiesOf("tomasz")).toEqual(["Inne"]);
  });

  it("writes nothing where the page names the party already", async () => {
    page("tomasz", { parties: ["PO"] });
    const own = run("own-2014", { party: "PO" });

    await expect(fileApprovedParties(db, ADMIN, [own])).resolves.toEqual([]);

    expect(commits).toBe(0);
  });

  it("writes the parties alone, over what the page has become since", async () => {
    const stats = { nodeGroupSize: 0, factsCount: 0, isApproved: false };
    page("tomasz", { parties: [], stats });
    const job = paidPost();
    const own = run("own-2014", { party: "PO" });
    // `onNodeWritten` answers to the page going up once it has been read here.
    const read = db.getAll.bind(db);
    vi.spyOn(db, "getAll").mockImplementationOnce(async (...refs) => {
      page("tomasz", { parties: [], stats: { ...stats, isApproved: true } });
      return read(...refs);
    });

    await fileApprovedParties(db, ADMIN, [own, job]);

    expect(stored.get("nodes/tomasz")).toMatchObject({
      name: "Tomasz Szczepański",
      parties: ["PO"],
      stats: { ...stats, isApproved: true },
    });
    // Nor is a counter written back as it was read.
    expect(stored.get("nodes/tomasz")).not.toHaveProperty(["stats.isApproved"]);
  });

  it("names a missing counter alone, and drops an empty field", async () => {
    page("tomasz", {
      parties: [],
      wikipedia: null,
      stats: { isApproved: false },
    });
    const own = run("own-2014", { party: "PO" });
    const job = paidPost();
    const read = db.getAll.bind(db);
    vi.spyOn(db, "getAll").mockImplementationOnce(async (...refs) => {
      page("tomasz", { parties: [], stats: { isApproved: true } });
      return read(...refs);
    });

    await fileApprovedParties(db, ADMIN, [own, job]);

    expect(stored.get("nodes/tomasz")).toMatchObject({
      stats: { isApproved: true },
      "stats.nodeGroupSize": 0,
      "stats.factsCount": 0,
      wikipedia: "deleted",
    });
  });

  it("leaves a list a person set, and a page that is not up", async () => {
    page("tomasz", { parties: [], partiesSource: "manual" });
    page("draft", { parties: [], published: false });
    const own = run("own-2014", { party: "PO" });
    const other = edge("draft-run", {
      type: "election",
      source: "draft",
      party: "PO",
    });

    await expect(fileApprovedParties(db, ADMIN, [own, other])).resolves.toEqual(
      [],
    );

    expect(partiesOf("tomasz")).toEqual([]);
    expect(partiesOf("draft")).toEqual([]);
  });
});

describe("fileRemovalParties", () => {
  /** Runs a removal the way /api/edges/delete does: the edge is read, the
   * parties filed into its batch, and the batch committed. */
  async function remove(removed: { id: string; data: Edge }, reason: string) {
    const write = batch();
    const parties = await fileRemovalParties(
      db,
      write as never,
      ADMIN,
      removed,
      reason,
    );
    await write.commit();
    return parties;
  }

  it("takes off the party only a run removed as somebody else's named", async () => {
    page("tomasz", { parties: ["Inne", "PO"] });
    run("own-2014", { party: "PO" });
    const namesake = run("namesake-2006", {
      target: "teryt2812",
      party: "Inne",
      published: false,
    });

    await expect(
      remove(namesake, "Imiennik. Oświadczenie jest z innego miejsca."),
    ).resolves.toEqual(["PO"]);

    expect(partiesOf("tomasz")).toEqual(["PO"]);
  });

  it("takes off the main party with it", async () => {
    page("tomasz", { parties: ["PO", "PiS"], mainParty: "PiS" });
    run("own-2014", { party: "PO" });
    const namesake = run("namesake-2006", {
      target: "teryt2812",
      party: "PiS",
      published: false,
    });

    await remove(namesake, "Imiennik");

    expect(stored.get("nodes/tomasz")).toMatchObject({
      parties: ["PO"],
      mainParty: "",
    });
  });

  it("leaves the parties where the run was a duplicate", async () => {
    page("tomasz", { parties: ["Inne", "PO"] });
    const namesake = run("namesake-2006", { party: "Inne" });

    await expect(remove(namesake, "Duplikat kandydatury")).resolves.toBeNull();

    expect(partiesOf("tomasz")).toEqual(["Inne", "PO"]);
  });

  it("leaves „Inne” where the page would name none but shows a candidacy and a paid post", async () => {
    page("tomasz", { parties: ["PiS"] });
    paidPost();
    run("own-2024", { committee: "KWW" });
    const namesake = run("namesake", { target: "teryt2812", party: "PiS" });

    await expect(remove(namesake, "Imiennik")).resolves.toEqual(["Inne"]);
  });

  it("leaves a party list alone for a relation that is not a candidacy", async () => {
    page("tomasz", { parties: ["PO"] });
    const job = paidPost();

    await expect(remove(job, "Imiennik")).resolves.toBeNull();
    expect(partiesOf("tomasz")).toEqual(["PO"]);
  });
});
