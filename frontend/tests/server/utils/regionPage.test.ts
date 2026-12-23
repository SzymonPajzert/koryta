// @vitest-environment node
import { describe, it, expect, beforeEach } from "vitest";
import type { Firestore } from "firebase-admin/firestore";
import { regionPage } from "../../../server/utils/regionPage";

type Doc = Record<string, unknown>;

let nodes: Record<string, Doc>;
let edges: Record<string, Doc>;
let powiaty: Doc[] | undefined;
/** Documents billed so far, as Firestore counts them: a query that finds
 * nothing is one, and so is a count. */
let reads: number;

const at = (doc: Doc, path: string) =>
  path
    .split(".")
    .reduce<unknown>((value, key) => (value as Doc | undefined)?.[key], doc);

const HOLDS: Record<string, (held: unknown, wanted: unknown) => boolean> = {
  "==": (held, wanted) => held === wanted,
  in: (held, wanted) => (wanted as unknown[]).includes(held),
  ">=": (held, wanted) => typeof held === "string" && held >= String(wanted),
  "<": (held, wanted) => typeof held === "string" && held < String(wanted),
  "array-contains": (held, wanted) =>
    Array.isArray(held) && held.includes(wanted),
};

function snapshot(id: string, doc: Doc | undefined) {
  return {
    id,
    exists: doc !== undefined,
    data: () => doc,
    get: (path: string) => doc && at(doc, path),
  };
}

function query(rows: [string, Doc][]) {
  return {
    where: (field: string, op: string, wanted: unknown) =>
      query(rows.filter(([, doc]) => HOLDS[op]!(at(doc, field), wanted))),
    orderBy: (field: string, direction: string) => {
      expect(direction).toBe("desc");
      return query(
        [...rows].sort(
          ([, a], [, b]) => Number(at(b, field)) - Number(at(a, field)),
        ),
      );
    },
    limit: (count: number) => query(rows.slice(0, count)),
    select: () => query(rows),
    count: () => ({
      get: async () => {
        reads += 1;
        return { data: () => ({ count: rows.length }) };
      },
    }),
    get: async () => {
      reads += Math.max(1, rows.length);
      return { docs: rows.map(([id, doc]) => snapshot(id, doc)) };
    },
  };
}

const stored = (name: string): Record<string, Doc> => {
  if (name === "nodes") return nodes;
  if (name === "edges") return edges;
  return powiaty ? { region_people: { regions: powiaty } } : {};
};
const db = {
  collection: (name: string) => ({
    ...query(Object.entries(stored(name))),
    doc: (id: string) => ({
      name,
      id,
      get: async () => {
        reads += 1;
        return snapshot(id, stored(name)[id]);
      },
    }),
  }),
  getAll: async (...refs: { name?: string; id: string }[]) => {
    const asked = refs.filter((ref) => ref.name !== undefined);
    reads += asked.length;
    return asked.map((ref) => snapshot(ref.id, stored(ref.name!)[ref.id]));
  },
} as unknown as Firestore;

const counters = (targets: string[], years = 0, extra: Doc = {}) => ({
  isApproved: true,
  edges: {
    approved: { targetNodeIds: targets, experienceMonths: years, ...extra },
    all: { targetNodeIds: targets, experienceMonths: years, ...extra },
  },
});

/** A region, with the places seated in it as its own counters name them. */
function region(teryt: string, name: string, seated: string[] = []) {
  nodes[`teryt${teryt}`] = {
    type: "region",
    name,
    teryt,
    published: true,
    stats: counters([...seated], 0, { seatNodeIds: seated }),
  };
}

function company(id: string, regions: string[], years = 0, extra: Doc = {}) {
  nodes[id] = {
    type: "place",
    name: `Spółka ${id}`,
    categories: ["komunalne"],
    published: true,
    stats: counters([id, ...regions], years),
    ...extra,
  };
}

const owns = (source: string, target: string, extra: Doc = {}) => {
  edges[`${source}_${target}`] = {
    type: "owns",
    source,
    target,
    published: true,
    ...extra,
  };
};

function person(id: string, targets: string[], extra: Doc = {}) {
  nodes[id] = {
    type: "person",
    name: `Osoba ${id}`,
    parties: ["PSL"],
    published: true,
    stats: counters(targets),
    ...extra,
  };
}

const post = (who: string, where: string, extra: Doc = {}) => {
  edges[`${who}_${where}_${Object.keys(edges).length}`] = {
    type: "employed",
    source: who,
    target: where,
    published: true,
    ...extra,
  };
};

const GMINA = "teryt2215031";
const POWIAT = "teryt2215";
const names = (rows: { name: string }[] | undefined) =>
  rows?.map((row) => row.name);

beforeEach(() => {
  nodes = {};
  edges = {};
  powiaty = undefined;
  reads = 0;
  region("22", "Województwo pomorskie");
  region("2215", "Powiat wejherowski");
  region("2215031", "Gmina miejska Wejherowo");
  owns("teryt22", POWIAT);
  owns(POWIAT, GMINA);
});

describe("regionPage", () => {
  it("is called by the region's name, with its powiat where another has the name", async () => {
    expect((await regionPage(db, GMINA, false))?.title).toBe(
      "Gmina miejska Wejherowo",
    );
    nodes.teryt22!.name = "pomorskie";
    expect((await regionPage(db, "teryt22", false))?.title).toBe(
      "Województwo pomorskie",
    );

    region("2213", "Powiat starogardzki");
    region("2213082", "Gmina Osiek");
    region("0402082", "Gmina Osiek");
    expect((await regionPage(db, "teryt2213082", false))?.title).toBe(
      "Gmina Osiek (powiat starogardzki)",
    );
    // One taken down shares its name with nobody.
    nodes.teryt0402082!.deleted = true;
    expect((await regionPage(db, "teryt2213082", false))?.title).toBe(
      "Gmina Osiek",
    );
  });

  it("names where a region lies, the widest first", async () => {
    expect((await regionPage(db, GMINA, false))?.above).toEqual([
      { id: "teryt22", name: "Województwo pomorskie" },
      { id: "teryt2215", name: "Powiat wejherowski" },
    ]);
    expect(names((await regionPage(db, POWIAT, false))?.above)).toEqual([
      "Województwo pomorskie",
    ]);
    expect((await regionPage(db, "teryt22", false))?.above).toEqual([]);
  });

  it("calls every województwo by its full name", async () => {
    nodes.teryt22!.name = "pomorskie";
    expect((await regionPage(db, POWIAT, false))?.above[0]?.name).toBe(
      "Województwo pomorskie",
    );
  });

  it("lists the gminy of a powiat and the powiaty of a województwo", async () => {
    region("2215042", "Gmina Choczewo");
    region("2216011", "Gmina z innego powiatu");
    region("2215052", "Gmina zdjęta");
    nodes.teryt2215052!.deleted = true;
    powiaty = [
      { id: POWIAT, teryt: "2215", name: "Powiat wejherowski", people: 3 },
      { id: "teryt1465", teryt: "1465", name: "Miasto Warszawa", people: 9 },
      // As the document held them until it was cut to powiaty.
      { id: GMINA, teryt: "2215031", name: "Gmina Wejherowo", people: 1 },
    ];

    expect(names((await regionPage(db, POWIAT, false))?.inside)).toEqual([
      "Gmina miejska Wejherowo",
      "Gmina Choczewo",
    ]);
    expect((await regionPage(db, "teryt22", false))?.inside).toEqual([
      { id: POWIAT, name: "Powiat wejherowski" },
    ]);
    expect((await regionPage(db, GMINA, false))?.inside).toEqual([]);
  });

  it("lists every company the region owns, however many", async () => {
    for (let i = 0; i < 26; i++) {
      company(`c${i}`, [GMINA]);
      owns(GMINA, `c${i}`);
    }
    // Relations and pages nobody published, and one taken down.
    company("szkic", [GMINA], 0, { published: false });
    owns(GMINA, "szkic");
    company("wniosek", [GMINA]);
    owns(GMINA, "wniosek", { published: false });
    company("zdjeta", [GMINA], 0, { deleted: true });
    owns(GMINA, "zdjeta");

    const page = await regionPage(db, GMINA, false);
    expect(page?.companies).toHaveLength(26);
    expect(page?.companies[0]).toEqual({
      id: "c0",
      name: "Spółka c0",
      categories: ["komunalne"],
      published: true,
    });
    expect(page?.moreSeated).toBe(0);
  });

  it("leaves out a company the region sold, unless it is seated there", async () => {
    company("sprzedana", []);
    owns(GMINA, "sprzedana", { end_date: "2019-05-01" });
    region("2215031", "Gmina miejska Wejherowo", ["tutejsza"]);
    company("tutejsza", [GMINA], 5);
    owns(GMINA, "tutejsza", { end_date: "2019-05-01" });

    const page = await regionPage(db, GMINA, false);
    expect(page?.companies.map((each) => each.id)).toEqual(["tutejsza"]);
  });

  it("fills the list with companies only seated there, longest worked at first", async () => {
    const seated = Array.from({ length: 40 }, (_, i) => `s${i}`);
    region("2215", "Powiat wejherowski", ["wlasna", ...seated]);
    seated.forEach((id, i) => company(id, [POWIAT], i));
    company("wlasna", [POWIAT], 0);
    owns(POWIAT, "wlasna");
    // The query's answer too: a company above one of the region's own.
    company("spoza", [POWIAT], 99);

    const page = await regionPage(db, POWIAT, false);
    expect(page?.companies.map((each) => each.id)).toEqual([
      "wlasna",
      ...["s39", "s38", "s37", "s36", "s35", "s34", "s33", "s32", "s31"],
    ]);
    expect(page?.moreSeated).toBe(31);
  });

  it("names the people with a post there, by the latest of them, one still held first", async () => {
    company("wodnik", [GMINA], 0, {
      name: 'PRZEDSIĘBIORSTWO WODOCIĄGÓW "WODNIK" (Wejherowo)',
    });
    owns(GMINA, "wodnik");
    person("dawny", [GMINA]);
    post("dawny", "wodnik", { name: "Zarząd", end_date: "2016-05-01" });
    person("obecny", [GMINA]);
    post("obecny", "wodnik", { name: "Zarząd", end_date: "2020-01-01" });
    post("obecny", "wodnik", {
      name: "Rada Nadzorcza",
      start_date: "2024-06-01",
    });
    // A post in the region itself, a post somewhere else, and a run there.
    person("wojt", [GMINA]);
    post("wojt", GMINA, { name: "zastępca burmistrza" });
    person("stad", [GMINA]);
    post("stad", "gdzie-indziej", { name: "Zarząd" });

    const page = await regionPage(db, GMINA, false);
    expect(page?.people.map((each) => [each.id, each.line])).toEqual([
      ["obecny", "Rada Nadzorcza od 2024 · „WODNIK”"],
      ["wojt", "zastępca burmistrza"],
      ["dawny", "Zarząd do 2016 · „WODNIK”"],
    ]);
    expect(page?.people[0]).toMatchObject({
      name: "Osoba obecny",
      published: true,
      parties: ["PSL"],
    });
    // The table has everybody tied to the region.
    expect(page?.peopleTotal).toBe(4);
  });

  it("calls a seat on a hospital's council by its own name", async () => {
    company("szpital", [GMINA], 0, { supervisoryBody: "rada-spoleczna" });
    owns(GMINA, "szpital");
    person("radny", [GMINA]);
    post("radny", "szpital", { name: "Rada Nadzorcza" });

    expect((await regionPage(db, GMINA, false))?.people[0]?.line).toBe(
      "Rada Społeczna · Spółka szpital",
    );
  });

  it("lists ten people at most, and nobody unpublished", async () => {
    company("c1", [GMINA]);
    owns(GMINA, "c1");
    for (let i = 0; i < 12; i++) {
      person(`p${i}`, [GMINA]);
      post(`p${i}`, "c1", { start_date: `20${i + 10}-01-01` });
    }
    person("szkic", [GMINA], { published: false });
    nodes.szkic!.stats = { ...counters([GMINA]), isApproved: false };
    post("szkic", "c1", { start_date: "2026-01-01", published: false });

    const page = await regionPage(db, GMINA, false);
    expect(page?.people.map((each) => each.id)).toEqual(
      Array.from({ length: 10 }, (_, i) => `p${11 - i}`),
    );
    expect(page?.peopleTotal).toBe(12);
  });

  it("counts a whole województwo, as its table does", async () => {
    person("radny", ["teryt22", "woj:22"]);
    person("prezes", [GMINA, "woj:22"]);
    expect((await regionPage(db, "teryt22", false))?.peopleTotal).toBe(2);
  });

  it("shows a signed-in reader who waits to be published, after the rest", async () => {
    company("c1", [GMINA]);
    owns(GMINA, "c1");
    company("projekt", [GMINA], 0, { published: false });
    owns(GMINA, "projekt", { published: false });
    person("jawny", [GMINA]);
    post("jawny", "c1", { end_date: "2010-01-01" });
    person("szkic", [GMINA], { published: false });
    post("szkic", "c1", { start_date: "2026-01-01", published: false });

    const page = await regionPage(db, GMINA, true);
    expect(page?.people).toMatchObject([
      { id: "jawny", published: true },
      { id: "szkic", published: false },
    ]);
    expect(page?.companies).toMatchObject([
      { id: "c1", published: true },
      { id: "projekt", published: false },
    ]);
  });

  it("answers nothing for what is no region, or none this reader may see", async () => {
    company("c1", []);
    expect(await regionPage(db, "c1", false)).toBeNull();
    expect(await regionPage(db, "teryt9999", false)).toBeNull();
    nodes[GMINA]!.published = false;
    expect(await regionPage(db, GMINA, false)).toBeNull();
    expect(await regionPage(db, GMINA, true)).not.toBeNull();
    nodes[GMINA]!.deleted = true;
    expect(await regionPage(db, GMINA, true)).toBeNull();
  });

  it("reads tens of documents for a city of hundreds, and a few for an empty gmina", async () => {
    const seated = Array.from({ length: 300 }, (_, i) => `s${i}`);
    region("2261", "Gdańsk", seated);
    region("2261011", "Gmina Gdańsk");
    owns("teryt2261", "teryt2261011");
    seated.forEach((id) => company(id, ["teryt2261"], 1));
    for (let i = 0; i < 300; i++) {
      person(`p${i}`, ["teryt2261", "woj:22"]);
      post(`p${i}`, `s${i % 10}`);
    }

    await regionPage(db, "teryt2261", false);
    // The region, its województwo, the gmina by its relation and by its code
    // beside the city, 30 companies, 60 posts, 10 people and their count.
    expect(reads).toBe(106);

    reads = 0;
    region("2215042", "Gmina Choczewo");
    await regionPage(db, "teryt2215042", false);
    // The region by its id and by its name, the two above, and nothing found
    // for each of the rest.
    expect(reads).toBe(7);
  });
});
