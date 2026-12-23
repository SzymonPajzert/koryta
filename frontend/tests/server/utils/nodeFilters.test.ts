import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  buildStructuralFilterOps,
  matchedTargets,
  placeNames,
} from "../../../server/utils/nodeFilters";
import { withWojewodztwa } from "../../../shared/teryt";

const { mockFetchNodes, mockGet, mockWhere, mockCollection } = vi.hoisted(
  () => {
    // Queries are answered per collection, since one call to
    // buildStructuralFilterOps can hit `nodes` (regions, companies by KRS) and
    // `edges` (company locations) in the same pass.
    const mockGet = vi.fn();
    const mockWhere = vi.fn();
    const mockCollection = vi.fn();
    return {
      mockFetchNodes: vi.fn(),
      mockGet,
      mockWhere,
      mockCollection,
    };
  },
);

vi.mock("~~/server/utils/fetch", () => ({
  fetchNodes: mockFetchNodes,
  applyPartiesFilter: (q: unknown) => q,
}));

const db = {
  collection: mockCollection,
} as unknown as FirebaseFirestore.Firestore;

/** All region nodes the mocked database knows about. */
const regions = {
  teryt14: { teryt: "14", name: "Województwo mazowieckie" },
  teryt1425: { teryt: "1425", name: "Radom" },
  teryt1465: { teryt: "1465", name: "Warszawa" },
  teryt1465011: { teryt: "1465011", name: "Śródmieście" },
  teryt12: { teryt: "12", name: "małopolskie" },
  teryt1261: { teryt: "1261", name: "Kraków" },
};

/** Region -> company `owns` edges, the way company locations are stored. */
const locationEdges = [
  { source: "teryt1465", target: "szpitalWarszawa", type: "owns" },
  { source: "teryt1425", target: "szpitalRadom", type: "owns" },
  { source: "teryt1465", target: "wodociagiWarszawa", type: "owns" },
  { source: "teryt1261", target: "szpitalKrakow", type: "owns" },
  // Region hierarchy edges share the collection and must be ignored.
  { source: "teryt14", target: "teryt1465", type: "owns" },
  // A seat an admin has taken off the graph through /api/edges/delete. The
  // document stays - the removal is soft - so the filter has to read the flag
  // or the company goes on being placed in a region nobody says it is in.
  {
    source: "teryt1465",
    target: "przychodniaPrzeniesiona",
    type: "seat",
    deleted: true,
  },
  {
    source: "teryt1465",
    target: "sprzedana",
    type: "owns",
    end_date: "2014-03-07",
  },
];

/** Wires the mocked Firestore up for one test. */
function mockDb({
  regionByTeryt,
  placesByKrs = [],
  removedPlaces = [],
}: {
  regionByTeryt?: string;
  placesByKrs?: string[];
  /** Pages among `placesByKrs` taken down by an approved removal. */
  removedPlaces?: string[];
} = {}) {
  mockCollection.mockImplementation((name: string) => {
    const clauses: { field: string; op: string; value: unknown }[] = [];
    const query: Record<string, unknown> = {};
    query.where = (field: string, op: string, value: unknown) => {
      clauses.push({ field, op, value });
      mockWhere(field, op, value);
      return query;
    };
    query.limit = () => query;
    query.get = () => {
      mockGet(name, clauses);
      if (name === "edges") {
        const chunk = clauses.find((c) => c.field === "source")
          ?.value as string[];
        const docs = locationEdges
          .filter((e) => chunk.includes(e.source))
          .map((e) => ({ data: () => e }));
        return Promise.resolve({ docs, empty: docs.length === 0 });
      }
      // `nodes`: either an exact region lookup or companies by KRS.
      if (clauses.some((c) => c.field === "teryt")) {
        return Promise.resolve(
          regionByTeryt
            ? { empty: false, docs: [{ id: regionByTeryt }] }
            : { empty: true, docs: [] },
        );
      }
      return Promise.resolve({
        empty: placesByKrs.length === 0,
        docs: placesByKrs.map((id) => ({
          id,
          data: () => (removedPlaces.includes(id) ? { deleted: true } : {}),
        })),
      });
    };
    return query;
  });
}

/** A Firestore query stub that records the clause it was given. */
function stubQuery() {
  return {
    where: (field: string, op: string, value: unknown) => ({
      field,
      op,
      value,
    }),
  } as unknown as FirebaseFirestore.Query;
}

/** A person node connected to the given region ids. */
function person(id: string, targetNodeIds: string[]) {
  return {
    id,
    stats: { edges: { approved: { targetNodeIds } } },
  };
}

describe("buildStructuralFilterOps, teryt filter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchNodes.mockResolvedValue(regions);
    mockDb();
  });

  /** A person whose stats carry the województwo markers, as computeEdgeStats
   * writes them. */
  const tied = (id: string, regionIds: string[]) =>
    person(id, withWojewodztwa(regionIds));

  it("asks for a whole województwo by its marker, without reading the region list", async () => {
    const { ops, empty } = await buildStructuralFilterOps(
      db,
      { teryt: "14" },
      "approved",
    );
    expect(empty).toBe(false);
    expect(ops).toHaveLength(1);
    expect(ops[0]!.wide).toBeUndefined();
    expect(ops[0]!.applyFs(stubQuery())).toEqual({
      field: "stats.edges.approved.targetNodeIds",
      op: "array-contains-any",
      value: ["woj:14"],
    });
    expect(mockFetchNodes).not.toHaveBeenCalled();

    const nodes = [
      tied("sejmik", ["teryt14"]),
      tied("radom", ["teryt1425"]),
      tied("srodmiescie", ["teryt1465011"]),
      tied("krakow", ["teryt1261"]),
      tied("nowhere", []),
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual([
      "sejmik",
      "radom",
      "srodmiescie",
    ]);
  });

  it("keeps a powiat code exact, without pulling in the whole województwo", async () => {
    mockDb({ regionByTeryt: "teryt1425" });

    const { ops, empty } = await buildStructuralFilterOps(
      db,
      { teryt: "1425" },
      "approved",
    );
    expect(empty).toBe(false);
    expect(mockWhere).toHaveBeenCalledWith("teryt", "==", "1425");
    // The exact lookup must not fall back to reading every region.
    expect(mockFetchNodes).not.toHaveBeenCalled();

    const nodes = [
      tied("radom", ["teryt1425"]),
      tied("sejmik", ["teryt14"]),
      tied("warszawa", ["teryt1465"]),
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual(["radom"]);
  });

  it("reports an empty result set for an unknown powiat", async () => {
    mockDb();
    const { empty } = await buildStructuralFilterOps(
      db,
      { teryt: "9999" },
      "approved",
    );
    expect(empty).toBe(true);
  });

  it("hands the województwo to chunked queries when a party holds the array slot", async () => {
    const { ops } = await buildStructuralFilterOps(
      db,
      { teryt: "14", parties: "PiS" },
      "approved",
    );
    const teryt = ops.find((op) => op.name === "teryt")!;
    expect(teryt.memoryOnly).toBe(true);
    expect(teryt.wide?.values).toEqual(["woj:14"]);
  });

  it("honours the currentlyEmployed scope when filtering by województwo", async () => {
    const { ops } = await buildStructuralFilterOps(
      db,
      { teryt: "14", currentlyEmployed: "selected" },
      "approved",
    );

    const nodes = [
      {
        id: "past",
        stats: {
          edges: {
            approved: {
              targetNodeIds: withWojewodztwa(["teryt1425"]),
              currentlyEmployedTargetNodeIds: [],
            },
          },
        },
      },
      {
        id: "current",
        stats: {
          edges: {
            approved: {
              targetNodeIds: withWojewodztwa(["teryt1425"]),
              currentlyEmployedTargetNodeIds: withWojewodztwa(["teryt1425"]),
            },
          },
        },
      },
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual(["current"]);
  });
});

describe("buildStructuralFilterOps, more places than one query takes", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDb();
  });

  const places = (n: number) =>
    Array.from({ length: n }, (_, i) => `company${i}`);

  it("asks for up to thirty in one query, and more in chunks", async () => {
    const fits = await buildStructuralFilterOps(
      db,
      { place: places(30) },
      "approved",
    );
    expect(fits.ops[0]!.wide).toBeUndefined();
    expect(fits.ops[0]!.applyFs(stubQuery())).toMatchObject({
      op: "array-contains-any",
    });

    const big = await buildStructuralFilterOps(
      db,
      { place: places(31) },
      "approved",
    );
    expect(() => big.ops[0]!.applyFs(stubQuery())).toThrowError(/index/);
    expect(big.ops[0]!.memoryOnly).toBe(true);
    expect(big.ops[0]!.wide).toEqual({
      field: "stats.edges.approved.targetNodeIds",
      values: places(31),
    });
  });
});

describe("buildStructuralFilterOps, the difficulty tier", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDb();
  });

  it("asks Firestore for the tier, and filters the same way in memory", async () => {
    const { ops, fields } = await buildStructuralFilterOps(
      db,
      { queueTier: 1 },
      "approved",
    );

    expect(fields).toContain("stats.queueTier");

    const query = { where: vi.fn().mockReturnThis() };
    ops[0]!.applyFs(query as unknown as FirebaseFirestore.Query);
    expect(query.where).toHaveBeenCalledWith("stats.queueTier", "==", 1);

    const nodes = [
      { id: "wiki", stats: { queueTier: 1 } },
      { id: "wybory", stats: { queueTier: 2 } },
      // A person /api/stats/computeNodes has not reached since the field was
      // added carries no tier at all, and must not be swept into one.
      { id: "niepoliczony", stats: {} },
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual(["wiki"]);
  });

  it("adds no tier op when the query names none", async () => {
    const { ops } = await buildStructuralFilterOps(db, {}, "approved");

    expect(ops).toHaveLength(0);
  });
});

describe("buildStructuralFilterOps, company level filters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchNodes.mockImplementation((type: string) =>
      Promise.resolve(
        type === "region"
          ? regions
          : {
              szpitalWarszawa: { categories: ["szpitale"] },
              szpitalRadom: { categories: ["szpitale"] },
              szpitalKrakow: { categories: ["szpitale"] },
              wodociagiWarszawa: { categories: ["wodociagi"] },
            },
      ),
    );
    mockDb();
  });

  /** A person connected to the given company ids. */
  const worker = (id: string, companies: string[]) => ({
    id,
    stats: { edges: { approved: { targetNodeIds: companies } } },
  });

  it("matches people at a company seated in the województwo", async () => {
    const { ops, empty } = await buildStructuralFilterOps(
      db,
      { companyTeryt: "14" },
      "approved",
    );
    expect(empty).toBe(false);

    const nodes = [
      worker("warszawa", ["szpitalWarszawa"]),
      worker("radom", ["szpitalRadom"]),
      worker("krakow", ["szpitalKrakow"]),
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual([
      "warszawa",
      "radom",
    ]);
  });

  it("ignores the region hierarchy edges sharing the edges collection", async () => {
    const { ops } = await buildStructuralFilterOps(
      db,
      { companyTeryt: "14" },
      "approved",
    );
    // teryt14 -> teryt1465 is an `owns` edge too, but a region is not a place.
    expect(ops[0]!.applyMem([worker("region", ["teryt1465"])])).toEqual([]);
  });

  it("does not place a company by a seat somebody has removed", async () => {
    const { ops } = await buildStructuralFilterOps(
      db,
      { companyTeryt: "14" },
      "approved",
    );
    // `deleted: true` is how /api/edges/delete removes a relation - the
    // document is still there. Reading it would keep the company in this
    // województwo forever, and no correction could ever move it out.
    expect(
      ops[0]!.applyMem([worker("pracownik", ["przychodniaPrzeniesiona"])]),
    ).toEqual([]);
  });

  it("does not place a company by a region that sold it", async () => {
    const { ops } = await buildStructuralFilterOps(
      db,
      { companyTeryt: "14" },
      "approved",
    );
    expect(ops[0]!.applyMem([worker("pracownik", ["sprzedana"])])).toEqual([]);
  });

  it("intersects category with company location instead of crossing them", async () => {
    const { ops, empty } = await buildStructuralFilterOps(
      db,
      { category: "szpitale", companyTeryt: "14" },
      "approved",
    );
    expect(empty).toBe(false);
    // One op, not two: both constrain the same company.
    expect(ops).toHaveLength(1);

    const nodes = [
      worker("atMazHospital", ["szpitalWarszawa"]),
      // The case this whole change is about: a hospital elsewhere plus an
      // unrelated mazowieckie company must NOT match.
      worker("krakowHospitalPlusMazWater", [
        "szpitalKrakow",
        "wodociagiWarszawa",
      ]),
      worker("mazWaterOnly", ["wodociagiWarszawa"]),
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual(["atMazHospital"]);
  });

  describe("with several categories", () => {
    beforeEach(() => {
      mockFetchNodes.mockImplementation(() =>
        Promise.resolve({
          elektrownia: { categories: ["energetyka"] },
          pge: { categories: ["energetyka", "skarb-panstwa"] },
          pkp: { categories: ["koleje", "skarb-panstwa"] },
          lot: { categories: ["skarb-panstwa"] },
          // As an ingest inside another list leaves it.
          wars: {
            categories: { 0: "koleje", 1: "skarb-panstwa", 2: "w-likwidacji" },
          },
          syndyk: { categories: ["energetyka", "w-upadlosci"] },
        }),
      );
    });

    const found = async (category: string | string[]) => {
      const built = await buildStructuralFilterOps(
        db,
        { category },
        "approved",
      );
      return { ...built, targetIds: built.targetIds?.sort() };
    };

    it("takes a company in any of the sectors", async () => {
      const { targetIds, ops } = await found(["koleje", "energetyka"]);
      expect(targetIds).toEqual([
        "elektrownia",
        "pge",
        "pkp",
        "syndyk",
        "wars",
      ]);
      expect(ops).toHaveLength(1);
    });

    it("takes the Treasury's alone, with a sector", async () => {
      expect((await found(["energetyka", "skarb-panstwa"])).targetIds).toEqual([
        "pge",
      ]);
      expect(
        (await found(["energetyka", "koleje", "skarb-panstwa"])).targetIds,
      ).toEqual(["pge", "pkp", "wars"]);
    });

    it("takes those being wound up alone, either way", async () => {
      expect(
        (await found(["energetyka", "koleje", "w-likwidacji", "w-upadlosci"]))
          .targetIds,
      ).toEqual(["syndyk", "wars"]);
    });

    it("asks it of one company: not a sector here and the owner there", async () => {
      const { ops } = await found(["energetyka", "skarb-panstwa"]);
      expect(
        ops[0]!
          .applyMem([
            worker("both", ["pge"]),
            worker("apart", ["elektrownia", "lot"]),
          ])
          .map((n) => n.id),
      ).toEqual(["both"]);
    });

    it("finds nobody where no company is in all of them", async () => {
      expect((await found(["szpitale", "skarb-panstwa"])).empty).toBe(true);
    });

    it("says which of them each company is here for, a sector first", async () => {
      const { categoryByPlace } = await found([
        "skarb-panstwa",
        "koleje",
        "energetyka",
      ]);
      expect(categoryByPlace).toMatchObject({
        pge: "energetyka",
        pkp: "koleje",
        wars: "koleje",
      });
      expect((await found("skarb-panstwa")).categoryByPlace).toMatchObject({
        pge: "skarb-panstwa",
      });
    });
  });

  it("filters by place node id, without going to the register", async () => {
    // The identifier a ministry or an urząd can be named by: it has no KRS
    // number, so the register lookup would find nothing to filter on.
    const { ops, empty } = await buildStructuralFilterOps(
      db,
      { place: ["ministerstwoInfrastruktury"] },
      "approved",
    );
    expect(empty).toBe(false);
    expect(mockGet).not.toHaveBeenCalled();

    const nodes = [
      worker("urzednik", ["ministerstwoInfrastruktury"]),
      worker("lekarz", ["szpitalWarszawa"]),
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual(["urzednik"]);
  });

  it("unions place with krs rather than intersecting them", async () => {
    // Both name the employer, just by different identifiers, so a legacy `krs`
    // link that also picked up a `place` must widen the selection, not empty it.
    mockDb({ placesByKrs: ["szpitalWarszawa"] });
    const { ops, empty } = await buildStructuralFilterOps(
      db,
      { krs: ["0000000001"], place: ["ministerstwoInfrastruktury"] },
      "approved",
    );
    expect(empty).toBe(false);
    expect(ops).toHaveLength(1);

    const nodes = [
      worker("urzednik", ["ministerstwoInfrastruktury"]),
      worker("lekarz", ["szpitalWarszawa"]),
      worker("wodociagowiec", ["wodociagiWarszawa"]),
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual([
      "urzednik",
      "lekarz",
    ]);
  });

  it("leaves out a company page somebody removed", async () => {
    mockDb({
      placesByKrs: ["szpitalWarszawa", "szpitalUsuniety"],
      removedPlaces: ["szpitalUsuniety"],
    });
    const { ops } = await buildStructuralFilterOps(
      db,
      { krs: ["0000000001"] },
      "approved",
    );

    const nodes = [
      worker("lekarz", ["szpitalWarszawa"]),
      worker("pielegniarka", ["szpitalUsuniety"]),
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual(["lekarz"]);
  });

  it("intersects KRS with category as well", async () => {
    mockDb({ placesByKrs: ["szpitalWarszawa", "wodociagiWarszawa"] });
    const { ops } = await buildStructuralFilterOps(
      db,
      { krs: ["0000000001", "0000000002"], category: "szpitale" },
      "approved",
    );
    expect(ops).toHaveLength(1);
    const nodes = [
      worker("hospital", ["szpitalWarszawa"]),
      worker("water", ["wodociagiWarszawa"]),
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual(["hospital"]);
  });

  it("reports an empty result set when the intersection is empty", async () => {
    const { empty } = await buildStructuralFilterOps(
      db,
      { category: "wodociagi", companyTeryt: "12" },
      "approved",
    );
    expect(empty).toBe(true);
  });

  it("keeps the person level teryt filter independent of the company one", async () => {
    const { ops } = await buildStructuralFilterOps(
      db,
      { companyTeryt: "14", teryt: "12" },
      "approved",
    );
    // Two ops: one about the employer, one about the person's own region ties.
    expect(ops).toHaveLength(2);
  });
});

describe("buildStructuralFilterOps, the election filter", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDb();
  });

  it("asks Firestore for anybody in any of the elections", async () => {
    const { ops, fields } = await buildStructuralFilterOps(
      db,
      { election: ["parliament-2023", "local-2024"] },
      "approved",
    );

    expect(fields).toContain("stats.edges.approved.elections");

    const query = { where: vi.fn().mockReturnThis() };
    ops[0]!.applyFs(query as unknown as FirebaseFirestore.Query);
    expect(query.where).toHaveBeenCalledWith(
      "stats.edges.approved.elections",
      "array-contains-any",
      ["parliament-2023", "local-2024"],
    );

    const nodes = [
      {
        id: "sejm",
        stats: { edges: { approved: { elections: ["parliament-2023"] } } },
      },
      // The map shape a sanitized array is stored in.
      {
        id: "rada",
        stats: { edges: { approved: { elections: { 0: "local-2024" } } } },
      },
      {
        id: "inne",
        stats: { edges: { approved: { elections: ["european-2019"] } } },
      },
      // Not recomputed since the field was added: under no election.
      { id: "niepoliczony", stats: { edges: { approved: {} } } },
    ];
    expect(ops[0]!.applyMem(nodes).map((n) => n.id)).toEqual(["sejm", "rada"]);
  });

  it("reads a signed-in reader's drafts from the scope with them in", async () => {
    const { ops, fields } = await buildStructuralFilterOps(
      db,
      { election: "parliament-2023" },
      "all",
    );

    expect(fields).toEqual(["stats.edges.all.elections"]);
    const query = { where: vi.fn().mockReturnThis() };
    ops[0]!.applyFs(query as unknown as FirebaseFirestore.Query);
    expect(query.where).toHaveBeenCalledWith(
      "stats.edges.all.elections",
      "array-contains-any",
      ["parliament-2023"],
    );
  });

  /** Firestore takes one array filter per query, and the party had it first.
   * The election narrows what that lets through, in memory, as the last op -
   * so nothing after it is pushed out of Firestore with it. */
  it("narrows in memory once another filter holds the array slot", async () => {
    const { ops } = await buildStructuralFilterOps(
      db,
      { party: "PiS", election: "parliament-2023" },
      "approved",
    );

    const election = ops.at(-1)!;
    expect(() =>
      election.applyFs({
        where: vi.fn(),
      } as unknown as FirebaseFirestore.Query),
    ).toThrow(/index/);
    expect(
      election
        .applyMem([
          {
            id: "a",
            stats: { edges: { approved: { elections: ["parliament-2023"] } } },
          },
          { id: "b", stats: { edges: { approved: { elections: [] } } } },
        ])
        .map((n) => n.id),
    ).toEqual(["a"]);
  });

  it("asks for all 25 elections in one query rather than reading everybody", async () => {
    const all = Array.from({ length: 25 }, (_, i) => `local-${1990 + i}`);
    const { ops } = await buildStructuralFilterOps(
      db,
      { election: all },
      "approved",
    );

    const query = { where: vi.fn().mockReturnThis() };
    ops[0]!.applyFs(query as unknown as FirebaseFirestore.Query);
    expect(query.where).toHaveBeenCalledWith(
      "stats.edges.approved.elections",
      "array-contains-any",
      all,
    );
  });

  it("adds no op when the query names no election", async () => {
    const { ops } = await buildStructuralFilterOps(
      db,
      { election: [] },
      "approved",
    );

    expect(ops).toHaveLength(0);
  });
});

describe("buildStructuralFilterOps, the result of an election", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockDb();
  });

  it("asks for the result's own key, for each election", async () => {
    const { ops } = await buildStructuralFilterOps(
      db,
      { election: ["parliament-2023", "local-2024"], electionResult: "won" },
      "approved",
    );

    const query = { where: vi.fn().mockReturnThis() };
    ops[0]!.applyFs(query as unknown as FirebaseFirestore.Query);
    expect(query.where).toHaveBeenCalledWith(
      "stats.edges.approved.elections",
      "array-contains-any",
      ["parliament-2023:won", "local-2024:won"],
    );
    expect(
      ops[0]!
        .applyMem([
          {
            id: "won",
            stats: {
              edges: {
                approved: {
                  elections: ["parliament-2023", "parliament-2023:won"],
                },
              },
            },
          },
          {
            id: "lost",
            stats: {
              edges: {
                approved: { elections: ["local-2024", "local-2024:lost"] },
              },
            },
          },
        ])
        .map((n) => n.id),
    ).toEqual(["won"]);
  });

  it("means nothing without an election", async () => {
    const { ops } = await buildStructuralFilterOps(
      db,
      { electionResult: "lost" },
      "approved",
    );

    expect(ops).toHaveLength(0);
  });
});

describe("what the company and region filters resolved to", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockFetchNodes.mockImplementation((type: string) =>
      Promise.resolve(
        type === "region"
          ? regions
          : {
              szpitalWarszawa: { categories: ["szpitale"] },
              szpitalRadom: { categories: ["szpitale"] },
              szpitalKrakow: { categories: ["szpitale"] },
              wodociagiWarszawa: { categories: ["wodociagi"] },
            },
      ),
    );
  });

  it("gives the places the company filters intersected to", async () => {
    mockDb();
    const { targetIds } = await buildStructuralFilterOps(
      db,
      { category: "szpitale", companyTeryt: "14" },
      "approved",
    );
    expect(targetIds?.sort()).toEqual(["szpitalRadom", "szpitalWarszawa"]);
  });

  it("adds the regions a region filter covers after them", async () => {
    mockDb({ regionByTeryt: "teryt1261" });
    const { targetIds } = await buildStructuralFilterOps(
      db,
      { category: "wodociagi", teryt: "1261" },
      "approved",
    );
    expect(targetIds).toEqual(["wodociagiWarszawa", "teryt1261"]);
  });

  it("gives none when neither kind of filter is set", async () => {
    mockDb();
    const { targetIds } = await buildStructuralFilterOps(
      db,
      { parties: ["PiS"], minVotes: 3 },
      "approved",
    );
    expect(targetIds).toBeUndefined();
  });
});

describe("matchedTargets", () => {
  /** A person, with what each scope says they point at. */
  const somebody = (
    id: string,
    all: {
      targetNodeIds?: string[];
      currentlyEmployedTargetNodeIds?: string[];
    },
    approved = all,
  ) => ({ id, stats: { edges: { all, approved } } });

  it("gives each person the ids that let them through", () => {
    const nodes = [
      somebody("a", { targetNodeIds: ["mesko", "mpk", "teryt26"] }),
      somebody("b", { targetNodeIds: ["mpk"] }),
    ];
    expect(matchedTargets(nodes, ["mesko", "pgz"], "all")).toEqual({
      a: ["mesko"],
    });
  });

  it("reads the scope the filter read", () => {
    const nodes = [
      somebody(
        "a",
        { targetNodeIds: ["mesko", "pgz"] },
        { targetNodeIds: ["pgz"] },
      ),
    ];
    expect(matchedTargets(nodes, ["mesko", "pgz"], "approved")).toEqual({
      a: ["pgz"],
    });
  });

  it("counts only the posts held now under `selected`, as the filter does", () => {
    const nodes = [
      somebody("a", {
        targetNodeIds: ["telesystem", "mesko"],
        currentlyEmployedTargetNodeIds: ["mesko"],
      }),
    ];
    expect(
      matchedTargets(nodes, ["telesystem", "mesko"], "all", "selected"),
    ).toEqual({ a: ["mesko"] });
  });

  it("reads a województwo marker as every region inside it", () => {
    const nodes = [
      {
        id: "radom",
        stats: {
          edges: {
            approved: {
              targetNodeIds: withWojewodztwa(["company1", "teryt1425"]),
            },
          },
        },
      },
      {
        id: "krakow",
        stats: {
          edges: {
            approved: { targetNodeIds: withWojewodztwa(["teryt1261"]) },
          },
        },
      },
    ];
    // The region the row is in, never the marker itself or an unasked company.
    expect(matchedTargets(nodes, ["woj:14"], "approved")).toEqual({
      radom: ["teryt1425"],
    });
    expect(matchedTargets(nodes, ["company1", "woj:12"], "approved")).toEqual({
      radom: ["company1"],
      krakow: ["teryt1261"],
    });
  });

  it("copes with a person whose stats hold no arrays", () => {
    expect(matchedTargets([{ id: "a" }], ["mesko"], "all")).toEqual({});
  });
});

describe("placeNames", () => {
  /** Stored nodes `getAll` answers from, as the field mask leaves them. */
  const stored: Record<string, Record<string, unknown>> = {
    pgz: {
      type: "place",
      name: "POLSKA GRUPA ZBROJENIOWA (Radom)",
      published: true,
    },
    szkic: { type: "place", name: "SPÓŁKA W SZKICU", published: false },
    scalona: { type: "place", name: "SCALONA", published: true, deleted: true },
    osoba: { type: "person", name: "Anna Nowak", published: true },
  };
  const getAll = vi.fn(async (...refs: unknown[]) =>
    refs
      .filter(
        (ref): ref is { id: string } =>
          typeof ref === "object" && ref !== null && "id" in ref,
      )
      .map((ref) => ({ id: ref.id, data: () => stored[ref.id] })),
  );
  const namesDb = {
    collection: () => ({ doc: (id: string) => ({ id }) }),
    getAll,
  } as unknown as FirebaseFirestore.Firestore;

  beforeEach(() => getAll.mockClear());

  it("names the places, each once, and skips what is not a place", async () => {
    expect(
      await placeNames(
        namesDb,
        ["pgz", "teryt26", "pgz", "osoba", "brak"],
        true,
      ),
    ).toEqual({ pgz: "POLSKA GRUPA ZBROJENIOWA (Radom)" });
    // One read of the ids asked about, never the whole place list; regions
    // are not looked up at all.
    expect(getAll).toHaveBeenCalledTimes(1);
    const asked = getAll.mock.calls[0]!.filter(
      (ref) => typeof ref === "object" && ref !== null && "id" in ref,
    ) as { id: string }[];
    expect(asked.map((ref) => ref.id)).toEqual(["pgz", "osoba", "brak"]);
    expect(mockFetchNodes).not.toHaveBeenCalledWith("place");
  });

  it("reads nothing when the page names only regions", async () => {
    expect(await placeNames(namesDb, ["teryt26", "teryt2601"], false)).toEqual(
      {},
    );
    expect(getAll).not.toHaveBeenCalled();
  });

  it("names a draft only to a reader who may see drafts, and a merged page to nobody", async () => {
    expect(
      await placeNames(namesDb, ["pgz", "szkic", "scalona"], false),
    ).toEqual({
      pgz: "POLSKA GRUPA ZBROJENIOWA (Radom)",
    });
    expect(await placeNames(namesDb, ["szkic", "scalona"], true)).toEqual({
      szkic: "SPÓŁKA W SZKICU",
    });
  });
});
