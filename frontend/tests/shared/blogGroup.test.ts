import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  GROUP_CONNECTIONS_SHOWN,
  bestJob,
  buildBlogGroup,
  compareConnections,
  groupTotals,
  survivorOf,
  type BlogGroupInputs,
  type GroupEdgeRow,
  type GroupJob,
  type GroupNodeRow,
} from "../../shared/blogGroup";

// Everybody here is invented.
const POST = "post";

type Fixture = {
  nodes?: Record<string, GroupNodeRow>;
  memberships?: GroupEdgeRow[];
  connections?: GroupEdgeRow[];
  jobs?: GroupEdgeRow[];
};

const person = (name: string, extra: GroupNodeRow = {}): GroupNodeRow => ({
  type: "person",
  name,
  published: true,
  ...extra,
});
const company = (name: string, extra: GroupNodeRow = {}): GroupNodeRow => ({
  type: "place",
  name,
  published: true,
  isPublic: true,
  ...extra,
});

let ids = 0;
const edge = (
  type: string,
  source: string,
  target: string,
  extra: Partial<GroupEdgeRow> = {},
): GroupEdgeRow => ({
  id: `${type}-${++ids}`,
  type,
  source,
  target,
  published: true,
  ...extra,
});
const member = (id: string, extra: Partial<GroupEdgeRow> = {}) =>
  edge("mentions", POST, id, extra);
const tie = (a: string, b: string, extra: Partial<GroupEdgeRow> = {}) =>
  edge("connection", a, b, extra);
const job = (who: string, where: string, extra: Partial<GroupEdgeRow> = {}) =>
  edge("employed", who, where, extra);

const inputs = (fixture: Fixture): BlogGroupInputs => ({
  postId: POST,
  nodes: new Map(Object.entries(fixture.nodes ?? {})),
  memberships: fixture.memberships ?? [],
  connections: fixture.connections ?? [],
  jobs: fixture.jobs ?? [],
});
const publicView = (fixture: Fixture) =>
  buildBlogGroup(inputs(fixture), { includeDrafts: false });
const signedInView = (fixture: Fixture) =>
  buildBlogGroup(inputs(fixture), { includeDrafts: true });

const names = (fixture: Fixture, drafts = false) =>
  buildBlogGroup(inputs(fixture), { includeDrafts: drafts }).members.map(
    (m) => [m.person.name, m.connections.map((c) => c.person.name)],
  );

beforeEach(() => {
  ids = 0;
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-05T10:00:00Z"));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("buildBlogGroup, for a logged out reader", () => {
  it("lists a member only with a published membership and a public page", () => {
    const fixture: Fixture = {
      nodes: {
        anna: person("Anna Kowalska"),
        bogdan: person("Bogdan Wiśniewski"),
        celina: person("Celina Draftowa", { published: false }),
        dawid: person("Dawid Usunięty"),
      },
      memberships: [
        member("anna"),
        member("bogdan", { published: false }),
        member("celina"),
        member("dawid", { deleted: true }),
      ],
    };
    expect(names(fixture)).toEqual([["Anna Kowalska", []]]);
    expect(names(fixture, true).map(([name]) => name)).toEqual([
      "Anna Kowalska",
      "Bogdan Wiśniewski",
      "Celina Draftowa",
    ]);
  });

  it("ties a person in only by a published edge to a public page", () => {
    const fixture: Fixture = {
      nodes: {
        anna: person("Anna Kowalska"),
        jan: person("Jan Nowak"),
        ola: person("Ola Szkicowa", { published: false }),
        piotr: person("Piotr Wolny"),
      },
      memberships: [member("anna")],
      connections: [
        tie("jan", "anna"),
        tie("ola", "anna"),
        tie("anna", "piotr", { published: false }),
      ],
    };
    expect(names(fixture)).toEqual([["Anna Kowalska", ["Jan Nowak"]]]);
  });

  it("gives no connections to a member a logged out reader is not shown", () => {
    const fixture: Fixture = {
      nodes: {
        anna: person("Anna Kowalska", { published: false }),
        jan: person("Jan Nowak"),
      },
      memberships: [member("anna")],
      connections: [tie("jan", "anna")],
    };
    expect(publicView(fixture)).toMatchObject({
      members: [],
      totals: { members: 0, withConnections: 0, connectedPeople: 0 },
    });
  });

  it("shows a job only by a published edge at a public page", () => {
    const fixture: Fixture = {
      nodes: {
        anna: person("Anna Kowalska"),
        jan: person("Jan Nowak"),
        orlen: company("Spółka Paliwowa SA"),
        szkic: company("Spółka Szkicowa SA", { published: false }),
      },
      memberships: [member("anna")],
      connections: [tie("jan", "anna")],
      jobs: [
        job("jan", "orlen", { published: false, start_date: "2025-01-01" }),
        job("jan", "szkic", { start_date: "2024-01-01" }),
      ],
    };
    expect(publicView(fixture).members[0]?.connections[0]?.job).toBeNull();
    expect(
      signedInView(fixture).members[0]?.connections[0]?.job?.company.name,
    ).toBe("Spółka Paliwowa SA");
  });

  it("never hands a logged out reader a draft, nor a document's stats", () => {
    const fixture: Fixture = {
      nodes: {
        anna: person("Anna Kowalska", {
          parties: ["Partia A"],
          // What a whole document would carry: never read past the builder.
          ...({
            stats: { edges: { all: { targetNodeIds: ["sekretSzkic"] } } },
            searchLine: { all: "Sekretna Linia" },
          } as GroupNodeRow),
        }),
        jan: person("Jan Nowak"),
        sekretSzkic: person("Sekretny Szkic", { published: false }),
        ukryta: person("Ukryta Osoba"),
        firma: company("Firma Szkicowa SA", { published: false }),
      },
      memberships: [member("anna"), member("ukryta", { published: false })],
      connections: [
        tie("jan", "anna"),
        tie("sekretSzkic", "anna"),
        tie("anna", "ukryta", { published: false }),
      ],
      jobs: [job("jan", "firma", { start_date: "2025-01-01" })],
    };
    const json = JSON.stringify(publicView(fixture));
    for (const secret of [
      "sekretSzkic",
      "Sekretny Szkic",
      "ukryta",
      "Ukryta Osoba",
      "firma",
      "Firma Szkicowa",
      "stats",
      "searchLine",
      "Sekretna Linia",
      '"draft"',
    ]) {
      expect(json).not.toContain(secret);
    }
    expect(json).toContain("Jan Nowak");
  });
});

describe("buildBlogGroup, for a signed-in reader", () => {
  it("shows the drafts, each marked where it is one", () => {
    const view = signedInView({
      nodes: {
        anna: person("Anna Kowalska", { published: false }),
        jan: person("Jan Nowak", { published: false }),
        firma: company("Firma Szkicowa SA", { published: false }),
      },
      memberships: [member("anna", { published: false })],
      connections: [tie("jan", "anna", { published: false })],
      jobs: [job("jan", "firma", { published: false })],
    });
    expect(view.includesDrafts).toBe(true);
    const [anna] = view.members;
    expect(anna).toMatchObject({ draft: true, person: { draft: true } });
    expect(anna?.connections[0]).toMatchObject({
      draft: true,
      person: { draft: true },
      job: { draft: true, company: { draft: true } },
    });
  });

  it("marks nothing that is published", () => {
    const view = signedInView({
      nodes: {
        anna: person("Anna Kowalska"),
        jan: person("Jan Nowak"),
        firma: company("Firma SA"),
      },
      memberships: [member("anna")],
      connections: [tie("jan", "anna")],
      jobs: [job("jan", "firma")],
    });
    expect(JSON.stringify(view)).not.toContain("draft");
  });
});

describe("buildBlogGroup, members and their fields", () => {
  it("links each page, and reads parties stored as a map", () => {
    const view = publicView({
      nodes: {
        anna: person("Anna Kowalska", {
          parties: { 0: "Partia A", 1: "Partia B" },
        }),
        jan: person("Jan Nowak", { parties: ["Partia C"] }),
        firma: company("Firma Krzak SA", { isPublic: false }),
      },
      memberships: [member("anna", { name: " za " })],
      connections: [tie("jan", "anna", { name: "brat" })],
      jobs: [job("jan", "firma", { name: "Prezes", start_date: "2020-03-01" })],
    });
    expect(view.members).toEqual([
      {
        person: {
          id: "anna",
          name: "Anna Kowalska",
          url: "/osoba/anna-kowalska-anna",
          parties: ["Partia A", "Partia B"],
        },
        label: "za",
        connectionCount: 1,
        connections: [
          {
            person: {
              id: "jan",
              name: "Jan Nowak",
              url: "/osoba/jan-nowak-jan",
              parties: ["Partia C"],
            },
            relation: "brat",
            job: {
              edgeId: "employed-3",
              role: "Prezes",
              company: {
                id: "firma",
                name: "Firma Krzak SA",
                url: "/instytucja/firma-krzak-sa-firma",
                isPublic: false,
              },
              start: "2020-03-01",
              end: null,
              current: true,
            },
          },
        ],
      },
    ]);
  });

  it("passes on the main party, and one held through somebody else", () => {
    const { members } = publicView({
      nodes: {
        anna: person("Anna Kowalska", {
          parties: ["Partia A", "Partia B"],
          mainParty: "Partia B",
        }),
        jan: person("Jan Nowak", { connectedParties: ["Partia C"] }),
      },
      memberships: [member("anna")],
      connections: [tie("jan", "anna")],
    });

    expect(members[0]!.person).toMatchObject({
      parties: ["Partia A", "Partia B"],
      mainParty: "Partia B",
    });
    expect(members[0]!.connections[0]!.person).toMatchObject({
      parties: [],
      connectedParties: ["Partia C"],
    });
  });

  it("labels a member by the published copy first, then any", () => {
    const view = signedInView({
      nodes: { anna: person("Anna Kowalska"), jan: person("Jan Nowak") },
      memberships: [
        member("anna", { name: "wstrzymał się", published: false }),
        edge("mentions", "anna", POST, { name: "za" }),
        member("jan", { name: "  " }),
        edge("mentions", "jan", POST, { name: "przeciw", published: false }),
      ],
    });
    expect(view.members.map((m) => [m.person.name, m.label])).toEqual([
      ["Anna Kowalska", "za"],
      ["Jan Nowak", "przeciw"],
    ]);
  });

  it("reads the role as the company's organs name it", () => {
    const view = publicView({
      nodes: {
        anna: person("Anna Kowalska"),
        jan: person("Jan Nowak"),
        szpital: company("Szpital Powiatowy", {
          supervisoryOrgan: "rada_spoleczna",
        }),
      },
      memberships: [member("anna")],
      connections: [tie("jan", "anna")],
      jobs: [job("jan", "szpital", { name: "Rada Nadzorcza" })],
    });
    expect(view.members[0]?.connections[0]?.job?.role).toBe("Rada Społeczna");
  });

  it("drops a role-less copy of a prokura", () => {
    const view = publicView({
      nodes: {
        anna: person("Anna Kowalska"),
        jan: person("Jan Nowak"),
        firma: company("Firma SA"),
      },
      memberships: [member("anna")],
      connections: [tie("jan", "anna")],
      jobs: [
        job("jan", "firma", { id: "copy", start_date: "2025-05-01" }),
        job("jan", "firma", {
          id: "prokura",
          name: "Prokurent",
          start_date: "2025-05-01",
        }),
      ],
    });
    expect(view.members[0]?.connections[0]?.job?.edgeId).toBe("prokura");
  });

  it("joins the words of every edge between a pair, published first", () => {
    const view = signedInView({
      nodes: { anna: person("Anna Kowalska"), jan: person("Jan Nowak") },
      memberships: [member("anna")],
      connections: [
        tie("anna", "jan", { name: "znajomy", published: false }),
        tie("jan", "anna", { name: " brat " }),
        tie("jan", "anna", { name: "brat" }),
        tie("jan", "anna"),
      ],
    });
    expect(view.members[0]).toMatchObject({
      connectionCount: 1,
      connections: [{ relation: "brat, znajomy" }],
    });
    // Only a draft says „znajomy”, so the line is marked.
    expect(view.members[0]?.connections[0]).toMatchObject({ draft: true });
  });

  it("marks a pair by a word only a draft says, not by one it repeats", () => {
    const view = signedInView({
      nodes: {
        anna: person("Anna Kowalska"),
        jan: person("Jan Nowak"),
        ola: person("Ola Nowak"),
        piotr: person("Piotr Wolny"),
      },
      memberships: [member("anna")],
      connections: [
        tie("jan", "anna", { name: "brat" }),
        tie("anna", "jan", { name: "brat", published: false }),
        tie("ola", "anna", { name: "siostra" }),
        tie("ola", "anna", { published: false }),
        tie("piotr", "anna"),
        tie("piotr", "anna", { name: "wspólnik", published: false }),
      ],
    });
    expect(
      view.members[0]?.connections.map((c) => [
        c.person.id,
        c.relation,
        c.draft ?? false,
      ]),
    ).toEqual([
      ["jan", "brat", false],
      ["ola", "siostra", false],
      ["piotr", "wspólnik", true],
    ]);
  });
});

describe("buildBlogGroup, merges and odd edges", () => {
  it("follows a merged member and a merged person to the pages they became", () => {
    const view = publicView({
      nodes: {
        stara: { deleted: true, merged_into: "anna", type: "person" },
        anna: person("Anna Kowalska"),
        jan: person("Jan Nowak"),
        janStary: { deleted: true, merged_into: "jan", type: "person" },
        firma: company("Firma SA"),
      },
      memberships: [member("stara"), member("anna")],
      connections: [tie("janStary", "stara"), tie("jan", "anna")],
      jobs: [job("janStary", "firma", { start_date: "2024-01-01" })],
    });
    expect(view.members).toHaveLength(1);
    expect(view.members[0]).toMatchObject({
      person: { id: "anna" },
      connectionCount: 1,
      connections: [
        { person: { id: "jan" }, job: { company: { id: "firma" } } },
      ],
    });
  });

  it("stops at a merge cycle rather than hanging", () => {
    const nodes = new Map<string, GroupNodeRow>([
      ["a", { merged_into: "b" }],
      ["b", { merged_into: "a" }],
    ]);
    expect(survivorOf(nodes, "a")).toBe("b");
    expect(survivorOf(new Map(), "x")).toBe("x");
  });

  it("ignores self-edges, other types and ends that are no person", () => {
    const view = publicView({
      nodes: {
        anna: person("Anna Kowalska"),
        blob: { type: "blob", name: "Notatka", published: true },
        firma: company("Firma SA"),
        jan: person("Jan Nowak"),
      },
      memberships: [
        member("anna"),
        member("firma"),
        edge("mentions", POST, POST),
        edge("employed", POST, "jan"),
      ],
      connections: [
        tie("anna", "anna"),
        tie("anna", "blob"),
        tie("anna", "firma"),
        edge("employed", "jan", "anna"),
      ],
    });
    expect(view.members.map((m) => [m.person.id, m.connectionCount])).toEqual([
      ["anna", 0],
    ]);
  });

  it("counts members tied to each other both ways, and a person once", () => {
    const view = publicView({
      nodes: {
        anna: person("Anna Kowalska"),
        bogdan: person("Bogdan Wiśniewski"),
        jan: person("Jan Nowak"),
      },
      memberships: [member("anna"), member("bogdan")],
      connections: [
        tie("anna", "bogdan"),
        tie("jan", "anna"),
        tie("jan", "bogdan"),
      ],
    });
    expect(
      view.members.map((m) => m.connections.map((c) => c.person.id)),
    ).toEqual([
      ["bogdan", "jan"],
      ["anna", "jan"],
    ]);
    expect(view.totals).toEqual({
      members: 2,
      withConnections: 2,
      connectedPeople: 3,
    });
  });

  it("keeps the true count past the connections it carries", () => {
    const nodes: Record<string, GroupNodeRow> = { anna: person("Anna") };
    const connections: GroupEdgeRow[] = [];
    for (let i = 0; i < GROUP_CONNECTIONS_SHOWN + 5; i++) {
      nodes[`p${i}`] = person(`Osoba ${String(i).padStart(2, "0")}`);
      connections.push(tie(`p${i}`, "anna"));
    }
    const [anna] = publicView({
      nodes,
      memberships: [member("anna")],
      connections,
    }).members;
    expect(anna?.connectionCount).toBe(GROUP_CONNECTIONS_SHOWN + 5);
    expect(anna?.connections).toHaveLength(GROUP_CONNECTIONS_SHOWN);
  });
});

describe("ranking (decision on 2026-12-05)", () => {
  const jobOf = (
    edgeId: string,
    fields: Partial<GroupJob> & { isPublic?: boolean },
  ): GroupJob => {
    const { isPublic = true, ...rest } = fields;
    return {
      edgeId,
      role: null,
      company: { id: edgeId, name: edgeId, url: "/", isPublic },
      start: null,
      end: null,
      current: true,
      ...rest,
    };
  };

  it("puts a post held now at a public company before newer others", () => {
    const pick = bestJob([
      jobOf("private", { start: "2026-01-01", isPublic: false }),
      jobOf("ended", {
        start: "2025-06-01",
        end: "2025-12-01",
        current: false,
      }),
      jobOf("public", { start: "2019-01-01" }),
    ]);
    expect(pick?.edgeId).toBe("public");
  });

  it("among those, takes the newest start, an undated one last", () => {
    expect(
      bestJob([
        jobOf("undated", {}),
        jobOf("older", { start: "2020-01-01" }),
        jobOf("newer", { start: "2024-04-01" }),
      ])?.edgeId,
    ).toBe("newer");
    expect(
      bestJob([jobOf("undated", {}), jobOf("dated", { start: "2001" })]),
    ).toMatchObject({ edgeId: "dated" });
  });

  it("failing one, takes the newest start of any, a held post on a tie", () => {
    expect(
      bestJob([
        jobOf("held", { start: "2018-01-01", isPublic: false }),
        jobOf("ended", {
          start: "2023-01-01",
          end: "2024-01-01",
          current: false,
        }),
      ])?.edgeId,
    ).toBe("ended");
    expect(
      bestJob([
        jobOf("ended", {
          start: "2023-01-01",
          end: "2024-01-01",
          current: false,
        }),
        jobOf("held", { start: "2023-01-01", isPublic: false }),
      ])?.edgeId,
    ).toBe("held");
    expect(bestJob([])).toBeNull();
  });

  it("ranks connections by their best job, then by Polish name", () => {
    const fixture: Fixture = {
      nodes: {
        anna: person("Anna Kowalska"),
        lukasz: person("Łukasz Bez Pracy"),
        lucyna: person("Lucyna Bez Pracy"),
        prywatna: person("Prywatna Nowsza"),
        publiczna: person("Publiczna Starsza"),
        publicCo: company("Spółka Skarbu SA"),
        privateCo: company("Spółka Prywatna sp. z o.o.", { isPublic: false }),
      },
      memberships: [member("anna")],
      connections: [
        tie("lukasz", "anna"),
        tie("lucyna", "anna"),
        tie("prywatna", "anna"),
        tie("publiczna", "anna"),
      ],
      jobs: [
        job("prywatna", "privateCo", { start_date: "2026-01-01" }),
        job("publiczna", "publicCo", { start_date: "2015-01-01" }),
      ],
    };
    expect(names(fixture)).toEqual([
      [
        "Anna Kowalska",
        [
          "Publiczna Starsza",
          "Prywatna Nowsza",
          "Lucyna Bez Pracy",
          "Łukasz Bez Pracy",
        ],
      ],
    ]);
    const [first, second] = publicView(fixture).members[0]!.connections;
    expect(compareConnections(first!, second!)).toBeLessThan(0);
  });

  it("takes an ended post's end into `current`, as the clock reads", () => {
    const view = publicView({
      nodes: {
        anna: person("Anna Kowalska"),
        jan: person("Jan Nowak"),
        firma: company("Firma SA"),
      },
      memberships: [member("anna")],
      connections: [tie("jan", "anna")],
      jobs: [
        job("jan", "firma", {
          start_date: "2020-01-01T00:00:00Z",
          end_date: "2026-12-04",
        }),
      ],
    });
    expect(view.members[0]?.connections[0]?.job).toMatchObject({
      start: "2020-01-01",
      end: "2026-12-04",
      current: false,
    });
  });

  it("puts the most connected member first, then by Polish name", () => {
    const fixture: Fixture = {
      nodes: {
        lukasz: person("Łukasz Członek"),
        lucyna: person("Lucyna Członkini"),
        zofia: person("Zofia Związana"),
        jan: person("Jan Nowak"),
        ewa: person("Ewa Wzorcowa"),
      },
      memberships: [member("lukasz"), member("lucyna"), member("zofia")],
      connections: [
        tie("jan", "zofia"),
        tie("ewa", "zofia"),
        tie("jan", "lukasz"),
      ],
    };
    const view = publicView(fixture);
    expect(view.members.map((m) => [m.person.name, m.connectionCount])).toEqual(
      [
        ["Zofia Związana", 2],
        ["Łukasz Członek", 1],
        ["Lucyna Członkini", 0],
      ],
    );
    expect(view.totals).toEqual({
      members: 3,
      withConnections: 2,
      connectedPeople: 2,
    });
    expect(view.computedAt).toBe("2026-12-05T10:00:00.000Z");
  });
});

describe("groupTotals", () => {
  it("counts part of a group from what its members list", () => {
    const view = publicView({
      nodes: {
        anna: person("Anna Kowalska"),
        bogdan: person("Bogdan Wiśniewski"),
        celina: person("Celina Wolna"),
        jan: person("Jan Nowak"),
      },
      memberships: [member("anna"), member("bogdan"), member("celina")],
      connections: [tie("jan", "anna"), tie("jan", "bogdan")],
    });
    expect(groupTotals(view.members)).toEqual(view.totals);
    expect(groupTotals(view.members.slice(1))).toEqual({
      members: 2,
      withConnections: 1,
      connectedPeople: 1,
    });
  });
});
