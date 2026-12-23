import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../server/api/search.get";
import { generateChunksLower, searchAliases } from "~~/shared/search";

const { mockCollection, mockWhere, mockOrderBy, mockLimit, mockGet, cached } =
  vi.hoisted(() => {
    const cached = new Map<string, unknown>();
    // What nitro's cache does: one entry per url whoever asked, the handler run
    // on a copy of the event with its headers cut down to `varies`, none here,
    // and a Cache-Control that Cloud CDN then obeys. So a route on the wrong
    // wrapper fails the tests on who gets to see what.
    globalThis.defineCachedEventHandler = (fn: any) => async (event: any) => {
      const url = JSON.stringify(event.query);
      if (!cached.has(url)) {
        cached.set(url, await fn({ ...event, headers: {} }));
      }
      event.responseHeaders["Cache-Control"] = "s-maxage=21600";
      return cached.get(url);
    };
    globalThis.defineCachedFunction = (fn: any) => fn;
    globalThis.useEvent = () => ({ path: "/mock" });
    globalThis.defineEventHandler = (fn: any) => fn;
    globalThis.setResponseHeader = ((
      event: any,
      name: string,
      value: string,
    ) => {
      event.responseHeaders[name] = value;
    }) as never;
    globalThis.getQuery = (event: any) => event.query ?? {};

    const mockGet = vi.fn();
    const query = {
      where: vi.fn(),
      orderBy: vi.fn(),
      limit: vi.fn(),
      get: mockGet,
      doc: (id: string) => ({ id }),
    };
    query.where.mockReturnValue(query);
    query.orderBy.mockReturnValue(query);
    query.limit.mockReturnValue(query);
    const mockCollection = vi.fn().mockReturnValue(query);

    return {
      mockCollection,
      mockWhere: query.where,
      mockOrderBy: query.orderBy,
      mockLimit: query.limit,
      mockGet,
      cached,
    };
  });

const { getAll } = vi.hoisted(() => ({ getAll: vi.fn() }));

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn().mockReturnValue({ collection: mockCollection, getAll }),
}));

vi.mock("h3", () => ({
  getValidatedQuery: async (event: any, parser: any) => parser(event.query),
  getQuery: (event: any) => event.query ?? {},
}));

// The real `editorFreshCachedEventHandler` and `wantsLatest` run here, so the
// token is what this stands in for: a bearer header is a signed in reader,
// anything else is nobody.
vi.mock("../../../server/utils/auth", () => ({
  getOptionalUser: async (event: any) =>
    event.headers?.authorization ? { uid: "reader" } : null,
}));

/** A node as `parseNodeDoc` will see it coming back from Firestore. */
const doc = (
  id: string,
  name: string,
  extra: Record<string, unknown> = {},
) => ({
  id,
  data: () => ({ name, type: "person", published: true, ...extra }),
  get: (field: string) => ({ name, ...extra })[field],
});

/** The docs each `array-contains` chunk answers with, so a test can describe
 * the index rather than the order the endpoint happens to query it in. A
 * lookup by KRS number answers from the key `krsNumber=<number>`, and one for
 * the regions of a name from `name=<name>`. Each query gets as many as its
 * limit asks for, as Firestore gives them. */
const respondWith = (byChunk: Record<string, ReturnType<typeof doc>[]>) => {
  let chunk = "";
  let limit = Infinity;
  const query = {
    where: mockWhere,
    orderBy: mockOrderBy,
    limit: mockLimit,
    select: () => ({ get: mockGet }),
    get: mockGet,
  };
  mockWhere.mockImplementation((field: string, _op: string, value: string) => {
    if (field === "nameChunksLower") chunk = value;
    if (field === "krsNumber") chunk = `krsNumber=${value}`;
    if (field === "name") chunk = `name=${value}`;
    limit = Infinity;
    return query;
  });
  mockLimit.mockImplementation((n: number) => {
    limit = n;
    return query;
  });
  mockGet.mockImplementation(async () => {
    const docs = (byChunk[chunk] ?? []).slice(0, limit);
    return { docs, size: docs.length };
  });
};

/** A request for `query`, with the token of a signed in reader if `token`. */
const request = (query: Record<string, string>, token?: string): any => ({
  query,
  headers: token ? { authorization: `Bearer ${token}` } : {},
  context: {},
  responseHeaders: {},
});

const search = (q: string) => handler(request({ q }));

/** The same search from a signed in reader: `latest` and the token with it,
 * as `authHeaders` sends them. */
const searchSignedIn = (q: string) =>
  handler(request({ q, latest: "true" }, "token"));

describe("/api/search", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    cached.clear();
    mockOrderBy.mockReturnValue({
      where: mockWhere,
      orderBy: mockOrderBy,
      limit: mockLimit,
      get: mockGet,
    });
    mockLimit.mockReturnValue({
      where: mockWhere,
      orderBy: mockOrderBy,
      limit: mockLimit,
      get: mockGet,
    });
  });

  it("finds a person by first and last name past their middle one", async () => {
    // The index carries no chunk spanning the middle name, so the only thing
    // "andrzej namysło" can be answered by is the surname plus a check here.
    respondWith({ namysło: [doc("a1", "Andrzej Józef Namysło")] });

    const results = await search("Andrzej Namysło");

    expect(results.map((r) => r.name)).toEqual(["Andrzej Józef Namysło"]);
  });

  it("anchors the second pass on the rarest word it can pick", async () => {
    respondWith({ namysło: [doc("a1", "Andrzej Józef Namysło")] });
    await search("Andrzej Namysło");

    const chunks = mockWhere.mock.calls
      .filter(([field]) => field === "nameChunksLower")
      .map(([, , value]) => value);
    expect(chunks).toEqual(["andrzej namysło", "namysło", "@namysło"]);
  });

  it("drops the names the anchor pulled in that were not asked for", async () => {
    // Every Namysło comes back off the anchor; only one of them is Andrzej.
    respondWith({
      namysło: [
        doc("a1", "Barbara Namysło"),
        doc("a2", "Andrzej Józef Namysło"),
      ],
    });

    const results = await search("Andrzej Namysło");

    expect(results.map((r) => r.name)).toEqual(["Andrzej Józef Namysło"]);
  });

  it("puts an exact prefix of the name ahead of a looser hit", async () => {
    respondWith({
      "andrzej namysło": [doc("a2", "Andrzej Namysło")],
      namysło: [
        doc("a1", "Andrzej Józef Namysło"),
        doc("a2", "Andrzej Namysło"),
      ],
    });

    const results = await search("Andrzej Namysło");

    expect(results.map((r) => r.id)).toEqual(["a2", "a1"]);
  });

  it("asks the index once for a single word", async () => {
    respondWith({ namysło: [doc("a1", "Andrzej Józef Namysło")] });

    const results = await search("Namysło");

    const chunks = mockWhere.mock.calls
      .filter(([field]) => field === "nameChunksLower")
      .map(([, , value]) => value);
    expect(chunks).toEqual(["namysło"]);
    expect(results).toHaveLength(1);
  });

  it("finds a page titled with the hyphen by its halves typed apart", async () => {
    // The person ingest renames "Kupczak Wiśniowska" to the hyphen PKW gives,
    // and "bogusława kupczak wiśniowska" is no prefix of her name any more.
    respondWith({
      wiśniowska: [doc("a1", "Bogusława Kupczak-Wiśniowska")],
    });

    const results = await search("Kupczak Wiśniowska");

    expect(results.map((r) => r.id)).toEqual(["a1"]);
  });

  it("finds a page titled with a space by the hyphen typed", async () => {
    // One word as typed, two as the hyphen cuts it: the index is asked for
    // the whole word, which a page titled with the hyphen carries, and for
    // its longer half, which the page titled with a space does.
    respondWith({
      "kupczak-wiśniowska": [doc("a1", "Bogusława Kupczak-Wiśniowska")],
      wiśniowska: [
        doc("a2", "Bogusława Kupczak Wiśniowska"),
        doc("a3", "Anna Wiśniowska"),
      ],
    });

    const results = await search("Kupczak-Wiśniowska");

    const chunks = mockWhere.mock.calls
      .filter(([field]) => field === "nameChunksLower")
      .map(([, , value]) => value);
    expect(chunks).toEqual(["kupczak-wiśniowska", "wiśniowska", "@wiśniowska"]);
    expect(results.map((r) => r.id)).toEqual(["a1", "a2"]);
  });

  it("anchors on a part of the hyphenated word typed, not a longer common one", async () => {
    // "przedsiębiorstwo" is the longest of the words the hyphen cuts, and 697
    // companies carry it: the 500 read off it end before this one does.
    respondWith({
      przedsiębiorstwo: [doc("p1", "PRZEDSIĘBIORSTWO KOMUNALNE")],
      produkcyjne: [
        doc("p2", "ZAMOJSKIE PRZEDSIĘBIORSTWO USŁUGOWO-PRODUKCYJNE"),
      ],
    });

    const results = await search("Przedsiębiorstwo Usługowo-Produkcyjne");

    const chunks = mockWhere.mock.calls
      .filter(([field]) => field === "nameChunksLower")
      .map(([, , value]) => value);
    expect(chunks).toEqual([
      "przedsiębiorstwo usługowo-produkcyjne",
      "produkcyjne",
      "@produkcyjne",
    ]);
    expect(results.map((r) => r.id)).toEqual(["p2"]);
  });

  it("asks for the anchor as a word of a town too", async () => {
    // „lubawka” is the anchor, and only Lubawka itself carries it as a word:
    // the town in the bracket a company name ends in is marked in the index.
    const pgk = 'PRZEDSIĘBIORSTWO GOSPODARKI KOMUNALNEJ "SANIKOM" (Lubawka)';
    respondWith({
      lubawka: [doc("town", "Lubawka", { type: "region" })],
      "@lubawka": [doc("pgk", pgk, { type: "place" })],
    });

    const results = await search("sanikom lubawka");

    const chunks = mockWhere.mock.calls
      .filter(([field]) => field === "nameChunksLower")
      .map(([, , value]) => value);
    expect(chunks).toEqual(["sanikom lubawka", "lubawka", "@lubawka"]);
    expect(results.map((r) => r.id)).toEqual(["pgk"]);
  });

  it("puts what the name's own words found ahead of what the town found", async () => {
    // ORLEN (Płock) is a prefix of the whole name typed; its sister companies
    // carry Płock only in their bracket, and come after it.
    respondWith({
      "orlen płock": [doc("o1", "ORLEN (Płock)", { type: "place" })],
      "@płock": [
        doc("o2", "ORLEN PROJEKT (Płock)", { type: "place" }),
        doc("o1", "ORLEN (Płock)", { type: "place" }),
        doc("x", "PŁOCKI PARK PRZEMYSŁOWO-TECHNOLOGICZNY (Płock)", {
          type: "place",
        }),
      ],
    });

    expect((await search("orlen płock")).map((r) => r.id)).toEqual([
      "o1",
      "o2",
    ]);
  });

  it("finds the companies by their own word whichever way round it was typed", async () => {
    // Anchored on „orlen”, the word the companies carry: nothing for the
    // town to add.
    respondWith({
      orlen: [
        doc("o1", "ORLEN (Płock)", { type: "place" }),
        doc("o3", "ORLEN SERWIS (Kraków)", { type: "place" }),
      ],
    });

    expect((await search("płock orlen")).map((r) => r.id)).toEqual(["o1"]);
  });

  it("keeps out what only the town of a two-word query answers", async () => {
    // „jelenia góra” is two words, and every company based there answers both.
    respondWith({
      "jelenia góra": [doc("town", "Jelenia Góra", { type: "region" })],
      "@jelenia": [
        doc("tauron", "TAURON EKOENERGIA (Jelenia Góra)", { type: "place" }),
      ],
    });

    expect((await search("jelenia góra")).map((r) => r.id)).toEqual(["town"]);
  });

  it("ranks what the town found after the people the name found, for a logged out reader", async () => {
    // On the way to „Piotr Wróblewski”: the companies of Piotrków Trybunalski
    // in liquidation answer „piotr w” as well.
    respondWith({
      piotr: [doc("draft", "Piotr Wróblewski", { published: false })],
      "@piotr": [
        doc("piocel", "PIOCEL W LIKWIDACJI (Piotrków Trybunalski)", {
          type: "place",
        }),
      ],
    });

    expect(
      (await search("piotr w")).map((r: any) => [r.id, r.published]),
    ).toEqual([
      ["draft", false],
      ["piocel", true],
    ]);
  });

  it("asks for the next word when a pass on the anchor came back full", async () => {
    // Warsaw's town holds 1,314 companies, past the 500 a pass reads.
    const warsaw = Array.from({ length: 500 }, (_, i) =>
      doc(`w${i}`, `SPÓŁKA ${i} (Warszawa)`, { type: "place" }),
    );
    respondWith({
      "@warszawa": warsaw,
      paged: [doc("green", "PAGED GREEN (Warszawa)", { type: "place" })],
    });

    const results = await search("paged warszawa");

    const chunks = mockWhere.mock.calls
      .filter(([field]) => field === "nameChunksLower")
      .map(([, , value]) => value);
    expect(chunks).toEqual([
      "paged warszawa",
      "warszawa",
      "@warszawa",
      "paged",
      "@paged",
    ]);
    expect(results.map((r) => r.id)).toEqual(["green"]);
  });

  it("asks no next word when the anchor's passes ended inside the window", async () => {
    respondWith({
      "@warszawa": [doc("paged", "PAGED (Warszawa)", { type: "place" })],
    });

    await search("paged warszawa");

    const chunks = mockWhere.mock.calls
      .filter(([field]) => field === "nameChunksLower")
      .map(([, , value]) => value);
    expect(chunks).toEqual(["paged warszawa", "warszawa", "@warszawa"]);
  });

  it("finds a company typed with the legal form its name lacks", async () => {
    respondWith({
      "huta łabędy": [doc("huta", "HUTA ŁABĘDY (Gliwice)", { type: "place" })],
    });

    const results = await search("Huta Łabędy S.A.");

    const chunks = mockWhere.mock.calls
      .filter(([field]) => field === "nameChunksLower")
      .map(([, , value]) => value);
    expect(chunks).toEqual(["huta łabędy", "łabędy", "@łabędy"]);
    expect(results.map((r: any) => r.id)).toEqual(["huta"]);
  });

  it("puts a name written with the legal form typed ahead of the others", async () => {
    const zec = [
      doc("lowicz", "ZAKŁAD ENERGETYKI CIEPLNEJ (Łowicz)", { type: "place" }),
      doc("written", "Zakład Energetyki Cieplnej Sp. z o.o.", {
        type: "place",
      }),
    ];
    respondWith({ "zakład energetyki cieplnej": zec });

    expect(
      (await search("zakład energetyki cieplnej sp. z o.o.")).map(
        (r: any) => r.id,
      ),
    ).toEqual(["written", "lowicz"]);
    expect(
      (await search("zakład energetyki cieplnej")).map((r: any) => r.id),
    ).toEqual(["lowicz", "written"]);
  });

  it("asks once for a word typed with a legal form", async () => {
    respondWith({ pkp: [doc("pkp", "PKP (Warszawa)", { type: "place" })] });

    const results = await search("pkp s.a.");

    const chunks = mockWhere.mock.calls
      .filter(([field]) => field === "nameChunksLower")
      .map(([, , value]) => value);
    expect(chunks).toEqual(["pkp"]);
    expect(results.map((r: any) => r.id)).toEqual(["pkp"]);
  });

  it("asks no town for a query of one word", async () => {
    // Which is what keeps every company in Kraków out of „kraków”.
    respondWith({ kraków: [doc("k", "Kraków", { type: "region" })] });

    await search("Kraków");

    const chunks = mockWhere.mock.calls
      .filter(([field]) => field === "nameChunksLower")
      .map(([, , value]) => value);
    expect(chunks).toEqual(["kraków"]);
  });

  it("answers a KRS number pasted whole with the company carrying it, first", async () => {
    // Its name holds no digits, so the box keeps it by the number it returns.
    respondWith({
      "krsNumber=0000029741": [
        doc(
          "pgk",
          'PRZEDSIĘBIORSTWO GOSPODARKI KOMUNALNEJ "SANIKOM" (Lubawka)',
          {
            type: "place",
            krsNumber: "0000029741",
          },
        ),
      ],
    });

    const results = await search("KRS 0000029741");

    expect(mockWhere).toHaveBeenCalledWith("krsNumber", "==", "0000029741");
    expect(results).toEqual([
      expect.objectContaining({ id: "pgk", krsNumber: "0000029741" }),
    ]);
  });

  it("keeps a company nobody published from a logged out reader, by number too", async () => {
    respondWith({
      "krsNumber=0000029741": [
        doc("draft", "SANIKOM", {
          type: "place",
          krsNumber: "0000029741",
          published: false,
        }),
      ],
    });

    expect(await search("0000029741")).toEqual([]);
    vi.clearAllMocks();
    respondWith({
      "krsNumber=0000029741": [
        doc("draft", "SANIKOM", {
          type: "place",
          krsNumber: "0000029741",
          published: false,
        }),
      ],
    });
    expect((await searchSignedIn("0000029741")).map((r: any) => r.id)).toEqual([
      "draft",
    ]);
  });

  it("asks nothing by KRS number where no number was typed", async () => {
    respondWith({ namysło: [doc("a1", "Andrzej Józef Namysło")] });

    await search("Andrzej Namysło");
    await search("00000297");

    expect(mockWhere).not.toHaveBeenCalledWith(
      "krsNumber",
      expect.anything(),
      expect.anything(),
    );
  });

  it("ignores the padding around a typed query", async () => {
    respondWith({ nowak: [doc("a1", "Anna Nowak")] });

    // "nowak " was searched for literally, and is a chunk of nobody.
    expect(await search("  Nowak ")).toHaveLength(1);
  });

  it("asks for the top of the collection when nothing is typed", async () => {
    respondWith({ "": [doc("a1", "Anna Nowak")] });

    expect(await search("")).toHaveLength(1);
  });

  it("does not offer a page that was merged away as a duplicate", async () => {
    // A tombstone keeps its `nameChunksLower` - nothing clears them, and the
    // trigger keeps them in step with the name it still has - so the index
    // goes on answering with that name. Offering it sends the reader to a
    // redirect, and puts the duplicate back in front of them under the very
    // name the merge was meant to stop showing twice.
    respondWith({
      "roman nibylak": [
        doc("dup", "Roman Nibylak", {
          deleted: true,
          merged_into: "keep",
          published: false,
        }),
        doc("keep", "Roman Nibylak"),
      ],
    });

    expect((await search("Roman Nibylak")).map((r: any) => r.id)).toEqual([
      "keep",
    ]);
  });

  it("still offers a signed in reader a page nobody has published yet", async () => {
    // They may have created it a moment ago; for them only a removal takes a
    // page out of the index, not a draft.
    respondWith({
      "anna nowak": [doc("draft", "Anna Nowak", { published: false })],
    });

    expect((await searchSignedIn("Anna Nowak")).map((r: any) => r.id)).toEqual([
      "draft",
    ]);
  });

  it("offers a logged out reader an unpublished person, marked, after the published", async () => {
    // Their page is a teaser now - the name and the latest post, never a
    // party - with a way to sign in for the rest, rather than the 404 that got
    // drafts taken out of the box. Published pages still come first: nine in
    // ten people are drafts, and the full page is the better answer.
    respondWith({
      "anna nowak": [
        doc("draft", "Anna Nowak", { published: false }),
        doc("live", "Anna Nowakowska"),
      ],
    });

    expect(
      (await search("Anna Nowak")).map((r: any) => [r.id, r.published]),
    ).toEqual([
      ["live", true],
      ["draft", false],
    ]);
  });

  it("offers a logged out reader a person added by hand as well", async () => {
    // The box names them and nothing else, and their page asks the reader to
    // sign in. Asking how each page was written, as the teaser does, kept out
    // the people added by hand because readers searched for them.
    respondWith({
      "anna nowak": [
        doc("added-by-hand", "Anna Nowak", { published: false }),
        doc("imported", "Anna Nowakowska", { published: false }),
      ],
    });

    expect((await search("Anna Nowak")).map((r: any) => r.id)).toEqual([
      "added-by-hand",
      "imported",
    ]);
    expect(mockCollection).not.toHaveBeenCalledWith("revisions");
  });

  it("keeps every other unpublished page from a logged out reader", async () => {
    // A company or a region nobody has published is still only a 404 to them.
    respondWith({
      energa: [
        doc("draft-company", "Energa", { type: "place", published: false }),
        doc("live-company", "Energa Operator", { type: "place" }),
      ],
    });

    expect((await search("Energa")).map((r: any) => r.id)).toEqual([
      "live-company",
    ]);
  });

  it("keeps a signed in reader's hits in the index's order", async () => {
    // They open drafts like any page, so a draft is not pushed down for them.
    respondWith({
      "anna nowak": [
        doc("draft", "Anna Nowak", { published: false }),
        doc("live", "Anna Nowakowska"),
      ],
    });

    expect((await searchSignedIn("Anna Nowak")).map((r: any) => r.id)).toEqual([
      "draft",
      "live",
    ]);
  });

  it("keeps an unpublished company from a logged out reader who types `latest` too", async () => {
    // The flag without a token is a request, not a permission.
    respondWith({
      energa: [
        doc("draft-company", "Energa", { type: "place", published: false }),
      ],
    });

    const result = await handler(request({ q: "Energa", latest: "true" }));
    expect(result).toEqual([]);
  });

  it("reads further down the hits for a logged out reader", async () => {
    // Their drafts are dropped after the query, so the top twenty of a common
    // name could otherwise be twenty pages they cannot open.
    respondWith({ kowalski: [doc("live", "Jan Kowalski")] });

    await search("Kowalski");
    expect(mockLimit).toHaveBeenCalledWith(200);

    vi.clearAllMocks();
    respondWith({ kowalski: [doc("live", "Jan Kowalski")] });
    await searchSignedIn("Kowalski");
    expect(mockLimit).toHaveBeenCalledWith(20);
  });

  it("answers with twenty hits, or as many as asked for", async () => {
    respondWith({
      kowal: Array.from({ length: 30 }, (_, n) =>
        doc(`k${n}`, `Jan Kowal ${n}`),
      ),
    });

    expect(await search("kowal")).toHaveLength(20);
    expect(await handler(request({ q: "kowal", limit: "5" }))).toHaveLength(5);
  });

  it("reads five hundred down the word a query of several words is anchored on", async () => {
    // The one inside the window is found, the one just past it is not.
    respondWith({
      nowak: Array.from({ length: 600 }, (_, n) =>
        doc(
          `n${n}`,
          n === 499
            ? "Anna Maria Nowak"
            : n === 500
              ? "Anna Zofia Nowak"
              : `Jan Nowak ${n}`,
        ),
      ),
    });

    const results = await search("anna nowak");

    expect(results.map((r: any) => r.id)).toEqual(["n499"]);
    expect(mockLimit).toHaveBeenCalledWith(500);
  });

  it("does not offer a removed page by its KRS number, to anybody", async () => {
    respondWith({
      "krsNumber=0000029741": [
        doc("gone", "SANIKOM (Lubawka)", {
          type: "place",
          krsNumber: "0000029741",
          deleted: true,
        }),
      ],
    });

    expect(await search("0000029741")).toEqual([]);
    expect(await searchSignedIn("0000029741")).toEqual([]);
  });

  it("sends each kind of hit in the shape the box reads, and nothing else of its document", async () => {
    // `parseNodeDoc` spreads the whole document into what the passes hold.
    const stored = {
      birthDate: "1970-01-01",
      revision_id: { path: "revisions/r1" },
      nameChunksLower: ["otwock"],
      stats: { nodeGroupSize: 12, isApproved: true },
      isPublic: true,
    };
    respondWith({
      otwock: [
        doc("person", "Jan Otwock", { ...stored, parties: ["PiS"] }),
        doc("place", "OTWOCKIE WODOCIĄGI (Otwock)", {
          ...stored,
          type: "place",
          krsNumber: "0000012345",
        }),
        doc("region", "Gmina Otwock", {
          ...stored,
          type: "region",
          teryt: "1417011",
          stats: { nodeGroupSize: 12, people: 3 },
        }),
      ],
      "krsNumber=0000029741": [
        doc("pgk", "SANIKOM (Lubawka)", {
          ...stored,
          type: "place",
          krsNumber: "0000029741",
        }),
      ],
    });

    expect(await search("otwock")).toEqual([
      {
        id: "person",
        name: "Jan Otwock",
        type: "person",
        published: true,
        line: { parties: ["PiS"] },
      },
      {
        id: "place",
        name: "OTWOCKIE WODOCIĄGI (Otwock)",
        type: "place",
        published: true,
      },
      {
        id: "region",
        name: "Gmina Otwock",
        type: "region",
        published: true,
        query: { teryt: "1417011" },
      },
    ]);
    expect(await search("0000029741")).toEqual([
      {
        id: "pgk",
        name: "SANIKOM (Lubawka)",
        type: "place",
        published: true,
        krsNumber: "0000029741",
      },
    ]);
  });

  describe("and the caches", () => {
    const q = "energa";
    const live = doc("live", "Energa Operator", { type: "place" });
    const draft = doc("draft", "Energa Obrót", {
      type: "place",
      published: false,
    });

    /** The ids answered and what the response tells a cache about them. */
    const ask = async (query: Record<string, string>, token?: string) => {
      const event = request(query, token);
      const hits: any = await handler(event);
      return {
        ids: hits.map((hit: any) => hit.id),
        cacheControl: event.responseHeaders["Cache-Control"],
      };
    };

    it("keeps a signed in answer out of every cache", async () => {
      respondWith({ energa: [live, draft] });

      const signedIn = await ask({ q, latest: "true" }, "token");
      expect(signedIn.ids).toEqual(["live", "draft"]);
      expect(signedIn.cacheControl).toMatch(/no-store/);

      // The same url and no token: it is not handed what the editor was.
      const flagOnly = await ask({ q, latest: "true" });
      expect(flagOnly.ids).toEqual(["live"]);
      expect(flagOnly.cacheControl).toMatch(/no-store/);
    });

    it("lets an editor past the answer the public is cached", async () => {
      respondWith({ energa: [live, draft] });
      const before = await ask({ q });
      expect(before.ids).toEqual(["live"]);
      expect(before.cacheControl).toMatch(/s-maxage/);

      const added = doc("new", "Energa Wytwarzanie", { type: "place" });
      respondWith({ energa: [live, draft, added] });

      expect((await ask({ q })).ids).toEqual(["live"]);
      expect((await ask({ q, latest: "true" }, "token")).ids).toEqual([
        "live",
        "draft",
        "new",
      ]);
    });
  });

  describe("a gmina", () => {
    const gmina = (teryt: string, name: string) =>
      doc(`teryt${teryt}`, name, { type: "region", teryt });
    beforeEach(() => {
      const powiaty: Record<string, string> = {
        teryt0402: "Powiat brodnicki",
        teryt2612: "Powiat staszowski",
      };
      getAll.mockImplementation(async (...asked: { id?: string }[]) =>
        asked
          .filter((ref) => ref.id !== undefined)
          .map((ref) => doc(ref.id!, powiaty[ref.id!]!)),
      );
    });

    it("opens the table where somebody is in it, and its page where nobody is", async () => {
      const stats = (people: number, nodeGroupSize: number) => ({
        type: "region",
        teryt: "0402102",
        stats: { people, nodeGroupSize },
      });
      const hit = async (region: Record<string, unknown>) => {
        cached.clear();
        respondWith({ świedziebnia: [doc("g", "Gmina Świedziebnia", region)] });
        return [
          (await search("świedziebnia"))[0]!.query,
          (await searchSignedIn("świedziebnia"))[0]!.query,
        ];
      };

      const table = { teryt: "0402102" };
      expect(await hit(stats(2, 5))).toEqual([table, table]);
      // Only people nobody has published yet, whom a signed-in reader sees.
      expect(await hit(stats(0, 5))).toEqual([undefined, table]);
      expect(await hit(stats(0, 0))).toEqual([undefined, undefined]);
    });

    it("comes with its powiat where another gmina has its name", async () => {
      const osieki = [
        gmina("0402082", "Gmina Osiek"),
        gmina("2612043", "Gmina Osiek"),
      ];
      respondWith({ osiek: osieki, "name=Gmina Osiek": osieki });

      const hits = await search("osiek");

      expect(hits.map(({ name, label }) => [name, label])).toEqual([
        ["Gmina Osiek", "Gmina Osiek (powiat brodnicki)"],
        ["Gmina Osiek", "Gmina Osiek (powiat staszowski)"],
      ]);
    });

    it("does so with its namesakes off the menu, and not with a name of its own", async () => {
      respondWith({
        gmina: [
          gmina("0402082", "Gmina Osiek"),
          gmina("0402102", "Gmina Świedziebnia"),
        ],
        "name=Gmina Osiek,Gmina Świedziebnia": [
          gmina("0402082", "Gmina Osiek"),
          gmina("2612043", "Gmina Osiek"),
          gmina("0402102", "Gmina Świedziebnia"),
        ],
      });

      const hits = await search("gmina");

      expect(hits[0]!.label).toBe("Gmina Osiek (powiat brodnicki)");
      expect(hits[1]).not.toHaveProperty("label");
    });
  });

  describe("a company's other names", () => {
    /** PGE GiEK under its register name, with the names readers type. */
    const giek = (extra: Record<string, unknown> = {}) =>
      doc("giek", "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)", {
        type: "place",
        aliases: ["PGE GiEK", "GiEK"],
        ...extra,
      });

    it("finds a company by another of its names, and says which", async () => {
      // On 11-23 „pge giek” found nothing three times, and readers went on to
      // propose adding the company.
      respondWith({ "pge giek": [giek()] });

      const results = await search("pge giek");

      expect(results).toEqual([
        expect.objectContaining({ id: "giek", alias: "PGE GiEK" }),
      ]);
    });

    it("puts a company first whose other name is the whole query", async () => {
      // „giek” is a word of GKS GIEKSA KATOWICE too, whose group is larger.
      respondWith({
        giek: [doc("gieksa", "GKS GIEKSA KATOWICE", { type: "place" }), giek()],
      });

      const results = await search("giek");

      expect(results.map((r: any) => [r.id, r.alias])).toEqual([
        ["giek", "GiEK"],
        ["gieksa", undefined],
      ]);
    });

    it("ranks a query that only begins another name with the names", async () => {
      // On the way to „pge giek”: in the index's order, not ahead of it.
      respondWith({
        "pge gi": [
          doc("gielda", "PGE GIEŁDA ENERGII", { type: "place" }),
          giek(),
        ],
      });

      const results = await search("pge gi");

      expect(results.map((r: any) => [r.id, r.alias])).toEqual([
        ["gielda", undefined],
        ["giek", "PGE GiEK"],
      ]);
    });

    it("keeps the largest group first for a word every PGE company begins with", async () => {
      // PGE GiEK's other names begin with „pge” too, which is no reason to
      // put it ahead of the group's parent.
      respondWith({
        pge: [
          doc("pge", "PGE POLSKA GRUPA ENERGETYCZNA (Warszawa)", {
            type: "place",
          }),
          giek(),
        ],
      });

      const results = await search("pge");

      expect(results.map((r: any) => r.id)).toEqual(["pge", "giek"]);
      // Its name answers „pge”, so the box needs no other name to keep it.
      expect(results[1]).not.toHaveProperty("alias");
    });

    it("puts a whole other name first even where the name answers too", async () => {
      respondWith({
        orlen: [
          doc("serwis", "ORLEN SERWIS (Kraków)", { type: "place" }),
          doc("orlen", "ORLEN (Płock)", { type: "place", aliases: ["Orlen"] }),
        ],
      });

      const results = await search("orlen");

      expect(results.map((r: any) => r.id)).toEqual(["orlen", "serwis"]);
      expect(results[0]).not.toHaveProperty("alias");
    });

    it("offers no page that was removed by another of its names", async () => {
      respondWith({ "pge giek": [giek({ deleted: true })] });

      expect(await search("pge giek")).toEqual([]);
    });

    it("keeps a company nobody published from a logged out reader, by another name too", async () => {
      respondWith({ "pge giek": [giek({ published: false })] });

      expect(await search("pge giek")).toEqual([]);
      vi.clearAllMocks();
      respondWith({ "pge giek": [giek({ published: false })] });
      expect((await searchSignedIn("pge giek")).map((r: any) => r.id)).toEqual([
        "giek",
      ]);
    });

    it("reads no other names off a person", async () => {
      respondWith({
        ania: [doc("anna", "Anna Nowak", { aliases: ["Ania"] })],
      });

      expect(await search("ania")).toEqual([]);
    });

    it("keeps a company reached through its town by another of its names", async () => {
      // „mpk kraków” anchors on the town, and only the town pass brings the
      // company back here. Every word typed begins its other name, so it is
      // no hit of the town alone (`reachesBeyondTown`).
      respondWith({
        "@kraków": [
          doc("mpk", "MIEJSKIE PRZEDSIĘBIORSTWO KOMUNIKACYJNE (Kraków)", {
            type: "place",
            aliases: ["MPK Kraków"],
          }),
          doc("arena", "ARENA (Kraków)", { type: "place" }),
        ],
      });

      const results = await search("mpk kraków");

      expect(results.map((r: any) => [r.id, r.alias])).toEqual([
        ["mpk", "MPK Kraków"],
      ]);
    });
  });

  describe("a name typed without its Polish letters", () => {
    /** Each chunk answered by the docs whose own index holds it, cut by
     * `generateChunksLower` as the trigger cuts it, in the order given: the
     * index and the check of a hit against the words typed, together. */
    const indexed = (...docs: ReturnType<typeof doc>[]) => {
      const byChunk: Record<string, ReturnType<typeof doc>[]> = {};
      for (const one of docs) {
        const data = one.data();
        const chunks = generateChunksLower(
          data.name,
          data.type,
          searchAliases(data),
        );
        for (const chunk of chunks) (byChunk[chunk] ??= []).push(one);
      }
      respondWith(byChunk);
    };

    it("finds a person by the whole name typed without them", async () => {
      indexed(doc("p1", "Łucja Żelazna"), doc("p2", "Anna Nowak"));

      expect((await search("lucja zelazna")).map((r) => r.id)).toEqual(["p1"]);
    });

    it("finds a person past a middle name, each word typed either way", async () => {
      indexed(doc("p1", "Łucja Maria Żelazna"));

      expect((await search("lucja zelazna")).map((r) => r.id)).toEqual(["p1"]);
      expect((await search("łucja zelazna")).map((r) => r.id)).toEqual(["p1"]);
    });

    it("finds a city typed without them", async () => {
      indexed(
        doc("city", "Białystok", { type: "region" }),
        doc("gmina", "Gmina Białystok", { type: "region" }),
      );

      expect((await search("bialystok")).map((r) => r.id)).toEqual([
        "city",
        "gmina",
      ]);
    });

    it("offers a word typed with them only the names written with them", async () => {
      // „małecki” is a reader who means Małecki; „malecki” may be either.
      indexed(doc("plain", "Jan Malecki"), doc("polish", "Jan Małecki"));

      expect((await search("małecki")).map((r) => r.id)).toEqual(["polish"]);
      expect((await search("malecki")).map((r) => r.id)).toEqual([
        "plain",
        "polish",
      ]);
    });

    it("reaches a company through its town typed without them", async () => {
      // Anchored on the town, which only the town pass answers, and kept
      // there by the word of its own name typed beside it.
      indexed(
        doc("w", "MIEJSKIE WODOCIĄGI (Myślibórz)", { type: "place" }),
        doc("t", "TAURON EKOENERGIA (Myślibórz)", { type: "place" }),
      );

      expect((await search("wodociagi mysliborz")).map((r) => r.id)).toEqual([
        "w",
      ]);
    });

    it("finds a company by another of its names typed without them, first", async () => {
      indexed(
        doc("zycie", "POWSZECHNY ZAKŁAD UBEZPIECZEŃ NA ŻYCIE (Warszawa)", {
          type: "place",
          aliases: ["PZU Życie"],
        }),
        doc("pzu", "PZU ZDROWIE (Warszawa)", { type: "place" }),
      );

      const results = await search("pzu zycie");

      expect(results.map((r: any) => [r.id, r.alias])).toEqual([
        ["zycie", "PZU Życie"],
      ]);
    });

    it("drops a legal form typed without them, and puts the name written with it first", async () => {
      indexed(
        doc("lowicz", "ZAKŁAD ENERGETYKI CIEPLNEJ (Łowicz)", { type: "place" }),
        doc("written", "Zakład Energetyki Cieplnej Spółka z o.o.", {
          type: "place",
        }),
      );

      expect(
        (await search("zaklad energetyki cieplnej spolka z o.o.")).map(
          (r: any) => r.id,
        ),
      ).toEqual(["written", "lowicz"]);
      expect(
        (await search("zaklad energetyki cieplnej")).map((r: any) => r.id),
      ).toEqual(["lowicz", "written"]);
    });
  });

  describe("the line under a person", () => {
    /** Robert Wózkarski with every scope of his line stored by computeNodes,
     * and edge stats that still hold every tie the lines name unless
     * `approvedTargets` says otherwise. */
    const wozkarski = (
      extra: Record<string, unknown> = {},
      approvedTargets = ["teryt1811", "mzbm"],
    ) =>
      doc("radny", "Robert Wózkarski", {
        parties: ["PiS", "Inne"],
        stats: {
          searchLine: {
            approved: {
              where: "Mielec",
              what: "Rada miasta",
              when: "2024",
              ties: ["teryt1811", "mzbm"],
              election: "local-2024:won",
            },
            all: { where: "Rzeszów", what: "AGROHURT", ties: ["agrohurt"] },
            teaser: {
              where: "Jelenia Góra",
              what: "„WODNIK”",
              when: "do 2025",
              ties: ["wodnik"],
            },
          },
          edges: {
            approved: {
              targetNodeIds: approvedTargets,
              elections: ["local-2024", "local-2024:won"],
            },
            all: {
              targetNodeIds: ["teryt1811", "mzbm", "agrohurt", "wodnik"],
              elections: ["local-2024", "local-2024:won"],
            },
          },
        },
        ...extra,
      });

    it("sends a published person's line off the document the passes read", async () => {
      respondWith({ "robert wózkarski": [wozkarski()] });

      const [hit] = await search("Robert Wózkarski");

      expect(hit!.line).toEqual({
        where: "Mielec",
        what: "Rada miasta",
        when: "2024",
        parties: ["PiS"],
      });
      // The three passes of a two-word query and nothing more: the line costs
      // no read of its own.
      expect(mockGet).toHaveBeenCalledTimes(3);
    });

    it("tells a logged out reader of a draft only what its teaser shows", async () => {
      respondWith({ "robert wózkarski": [wozkarski({ published: false })] });

      const [hit] = await search("Robert Wózkarski");
      expect(hit!.line).toEqual({
        where: "Jelenia Góra",
        what: "„WODNIK”",
        when: "do 2025",
      });

      vi.clearAllMocks();
      respondWith({ "robert wózkarski": [wozkarski({ published: false })] });
      const [signedIn] = await searchSignedIn("Robert Wózkarski");
      expect(signedIn!.line).toEqual({ where: "Rzeszów", what: "AGROHURT" });
    });

    it("drops a stored line whose tie the person has lost since", async () => {
      // The run the line names is gone from the edge stats, which the sweeper
      // keeps current: a namesake's run taken off the page.
      respondWith({ "robert wózkarski": [wozkarski({}, ["mzbm"])] });

      const [hit] = await search("Robert Wózkarski");

      expect(hit!.line).toEqual({ parties: ["PiS"] });
    });

    it("sends no line with a company", async () => {
      respondWith({
        energa: [doc("e1", "ENERGA", { type: "place", parties: ["PiS"] })],
      });

      const [hit] = await search("Energa");

      expect(hit).not.toHaveProperty("line");
    });
  });
});
