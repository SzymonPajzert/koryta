import { describe, it, expect, vi, beforeEach } from "vitest";
import { getFirestore } from "firebase-admin/firestore";
import handler from "../../../server/api/search/near.get";
import { withinAllowance } from "../../../server/utils/nearSearch";
import { chunkLookup, searchNodes } from "../../../server/utils/nameSearch";
import { generateChunksLower, searchAliases } from "../../../shared/search";

const { mockCollection, index, reads, cached } = vi.hoisted(() => {
  const cached = new Map<string, unknown>();
  // What nitro's cache does: one entry per url whoever asked, the handler run on
  // a copy of the event with its headers cut down to `varies`, none here, and a
  // Cache-Control that Cloud CDN then obeys. So a route on the wrong wrapper
  // fails the tests on who gets to see what.
  globalThis.defineCachedEventHandler = (fn: any) => async (event: any) => {
    const url = JSON.stringify(event.query);
    if (!cached.has(url)) cached.set(url, await fn({ ...event, headers: {} }));
    event.responseHeaders["Cache-Control"] = "s-maxage=21600";
    return cached.get(url);
  };
  globalThis.defineCachedFunction = (fn: any) => fn;
  globalThis.useEvent = () => ({ path: "/mock" });
  globalThis.defineEventHandler = (fn: any) => fn;
  globalThis.setResponseHeader = ((event: any, name: string, value: string) => {
    event.responseHeaders[name] = value;
  }) as never;
  globalThis.getQuery = (event: any) => event.query ?? {};

  const index = new Map<string, any[]>();
  /** Documents returned, or one for a query that returned none, as billed. */
  const reads = { total: 0, queries: [] as string[] };

  /** Enough of a Firestore query for the name index: the types and the chunk
   * it asks for, and the limit it reads to. */
  const query = () => {
    const asked: { types?: string[]; chunk?: string; limit?: number } = {};
    const self = {
      where: (field: string, _op: string, value: any) => {
        if (field === "type") asked.types = value;
        if (field === "nameChunksLower") asked.chunk = value;
        return self;
      },
      orderBy: () => self,
      limit: (limit: number) => {
        asked.limit = limit;
        return self;
      },
      get: async () => {
        const docs = (index.get(asked.chunk!) ?? [])
          .filter((doc) => asked.types!.includes(doc.data().type))
          .slice(0, asked.limit);
        reads.total += Math.max(1, docs.length);
        reads.queries.push(`${asked.chunk} ${asked.types} ${asked.limit}`);
        return { docs, size: docs.length };
      },
    };
    return self;
  };

  return { mockCollection: vi.fn(query), index, reads, cached };
});

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: vi.fn().mockReturnValue({ collection: mockCollection }),
}));

vi.mock("h3", () => ({
  getValidatedQuery: async (event: any, parser: any) => parser(event.query),
  getQuery: (event: any) => event.query ?? {},
}));

// As in search.test.ts: a bearer header is a signed in reader, anything else is
// nobody.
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
  data: () => ({ name, type: "place", published: true, ...extra }),
});

/** Puts `docs` in the index, under the chunks their names carry. */
const pages = (...docs: ReturnType<typeof doc>[]) => {
  for (const page of docs) {
    const { name, type } = page.data();
    const aliases = searchAliases(page.data());
    for (const chunk of generateChunksLower(name, type, aliases)) {
      index.set(chunk, [...(index.get(chunk) ?? []), page]);
    }
  }
};

/** A request for `query`, with the token of a signed in reader if `token`. */
const request = (query: Record<string, string>, token?: string): any => ({
  query,
  headers: token ? { authorization: `Bearer ${token}` } : {},
  context: {},
  responseHeaders: {},
});

const near = (q: string) => handler(request({ q }));

/** The same search from a signed in reader: `latest` and the token with it,
 * as `authHeaders` sends them. */
const nearSignedIn = (q: string) =>
  handler(request({ q, latest: "true" }, "token"));

const ids = (hits: any) => hits.map((hit: any) => hit.id);

describe("withinAllowance", () => {
  /** A chunk `size` documents long, read as far as the window asked. */
  const chunkOf = (size: number) =>
    vi.fn(async (_chunk: string, limit: number) => {
      const docs = Array.from({ length: Math.min(size, limit) }, () => ({}));
      return { docs, size: docs.length };
    }) as any;

  it("does not take reads run out for the end of a chunk", async () => {
    const lookup = chunkOf(3);
    const read = withinAllowance(lookup, { left: 0 });

    expect((await read("szpital", 50)).toTheEnd).toBe(false);
    expect(lookup).not.toHaveBeenCalled();
  });

  it("does not take a window the allowance cut short for the end", async () => {
    const read = withinAllowance(chunkOf(9), { left: 4 });

    expect(await read("szpital", 50)).toMatchObject({
      size: 4,
      toTheEnd: false,
    });
  });

  it("does not take a window that filled for the end", async () => {
    const read = withinAllowance(chunkOf(50), { left: 200 });

    expect((await read("szpital", 50)).toTheEnd).toBe(false);
  });

  it("takes a window that did not fill for the end", async () => {
    const read = withinAllowance(chunkOf(49), { left: 200 });

    expect((await read("szpital", 50)).toTheEnd).toBe(true);
  });
});

describe("/api/search/near", () => {
  beforeEach(() => {
    index.clear();
    cached.clear();
    reads.total = 0;
    reads.queries = [];
  });

  it("answers in the shape of /api/search, saying how the hit differs", async () => {
    pages(
      doc("trzebiatow", "Gmina Trzebiatów", {
        type: "region",
        teryt: "3205",
        birthDate: "1970-01-01",
        stats: { nodeGroupSize: 3, people: 2 },
      }),
    );

    expect(await near("72-320 trzebiatów")).toEqual([
      {
        id: "trzebiatow",
        name: "Gmina Trzebiatów",
        type: "region",
        published: true,
        query: { teryt: "3205" },
        near: "words",
      },
    ]);
  });

  it("sends no other name of a company it found by one", async () => {
    // The box draws a near hit as a plain row, without the line under it.
    pages(
      doc("giek", "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)", {
        aliases: ["PGE GiEK"],
      }),
    );

    expect(await near("pge giek sa")).toEqual([
      {
        id: "giek",
        name: "PGE GÓRNICTWO I ENERGETYKA KONWENCJONALNA (Bełchatów)",
        type: "place",
        published: true,
        near: "words",
      },
    ]);
  });

  it("offers the company one word is another name of", async () => {
    pages(
      doc("pgg", "POLSKA GRUPA GÓRNICZA (Katowice)", { aliases: ["PGG"] }),
      doc("other", "PGG USŁUGI (Katowice)"),
    );

    expect(ids(await near("pgg sa"))).toEqual(["pgg", "other"]);
  });

  it("offers three at the most", async () => {
    pages(
      ...Array.from({ length: 9 }, (_, n) =>
        doc(`h${n}`, `HUTA ŁABĘDY ${n + 1}`),
      ),
    );

    expect(await near("huta łabędy sa")).toHaveLength(3);
  });

  it("answers an empty query with nothing, for no reads", async () => {
    pages(doc("a", "ORLEN"));

    expect(await near("")).toEqual([]);
    expect(await near("   ")).toEqual([]);
    expect(await near("5210414265")).toEqual([]);
    expect(reads.total).toBe(0);
  });

  it("never reads a person, for any reader", async () => {
    pages(
      doc("region", "Gmina Otwock", { type: "region" }),
      doc("someone", "Jan Otwock", { type: "person" }),
      doc("other", "Anna Lodzik", { type: "person" }),
    );

    expect(ids(await near("miasto otwock"))).toEqual(["region"]);
    expect(ids(await nearSignedIn("miasto otwock"))).toEqual(["region"]);
    expect(await near("anna lodzik s")).toEqual([]);
    expect(
      reads.queries.filter((asked) => !asked.includes(" place,region ")),
    ).toEqual([]);
  });

  it("keeps every unpublished page from a logged out reader", async () => {
    pages(
      doc("live", "HUTA ŁABĘDY (Gliwice)"),
      doc("draft", "HUTA ŁABĘDY (Bytom)", { published: false }),
    );

    expect(ids(await near("huta łabędy sa"))).toEqual(["live"]);
    expect(ids(await nearSignedIn("huta łabędy sa"))).toEqual([
      "live",
      "draft",
    ]);
  });

  it("does not offer a page that was removed, to anybody", async () => {
    pages(doc("gone", "HUTA ŁABĘDY (Gliwice)", { deleted: true }));

    expect(await near("huta łabędy sa")).toEqual([]);
    expect(await nearSignedIn("huta łabędy sa")).toEqual([]);
  });

  it("does not let an unpublished company lend its word to a logged out reader", async () => {
    // The spelling comes from the draft, and nothing it can see answers it.
    pages(doc("draft", "KRAJOWA GRUPA SPOŻYWCZA", { published: false }));

    expect(await near("krajowa grupa spozywcza")).toEqual([]);
    expect(ids(await nearSignedIn("krajowa grupa spozywcza"))).toEqual([
      "draft",
    ]);
  });

  it("does not show a draft to a logged out reader who types `latest` too", async () => {
    pages(doc("draft", "HUTA ŁABĘDY (Bytom)", { published: false }));

    const result = await handler(
      request({ q: "huta łabędy sa", latest: "true" }),
    );
    expect(result).toEqual([]);
  });

  describe("and the caches", () => {
    const q = "huta łabędy sa";

    /** The ids answered and what the response tells a cache about them. */
    const ask = async (query: Record<string, string>, token?: string) => {
      const event = request(query, token);
      const hits: any = await handler(event);
      return {
        ids: ids(hits),
        cacheControl: event.responseHeaders["Cache-Control"],
      };
    };

    beforeEach(() => {
      pages(
        doc("live", "HUTA ŁABĘDY (Gliwice)"),
        doc("draft", "HUTA ŁABĘDY (Bytom)", { published: false }),
      );
    });

    it("keeps a signed in answer out of every cache", async () => {
      const signedIn = await ask({ q, latest: "true" }, "token");
      expect(signedIn.ids).toEqual(["live", "draft"]);
      expect(signedIn.cacheControl).toMatch(/no-store/);

      // The same url and no token: it is not handed what the editor was.
      const flagOnly = await ask({ q, latest: "true" });
      expect(flagOnly.ids).toEqual(["live"]);
      expect(flagOnly.cacheControl).toMatch(/no-store/);
    });

    it("lets an editor past the answer the public is cached", async () => {
      const before = await ask({ q });
      expect(before.ids).toEqual(["live"]);
      expect(before.cacheControl).toMatch(/s-maxage/);

      pages(doc("new", "HUTA ŁABĘDY (Opole)"));

      expect((await ask({ q })).ids).toEqual(["live"]);
      expect((await ask({ q, latest: "true" }, "token")).ids).toEqual([
        "live",
        "draft",
        "new",
      ]);
    });
  });

  it("offers the places one letter away, read off the index", async () => {
    pages(
      ...Array.from({ length: 6 }, (_, n) =>
        doc(`s${n}`, `SZPITAL POWIATOWY NR ${n + 1}`),
      ),
    );

    const hits: any = await near("szpial");

    expect(ids(hits)).toEqual(["s0", "s1", "s2"]);
    expect(hits.every((hit: any) => hit.near === "spelling")).toBe(true);
  });

  it("reaches past a full pass by the next word, as /api/search does", async () => {
    pages(
      ...Array.from({ length: 60 }, (_, n) =>
        doc(`w${n}`, `FIRMA ${n} (Warszawa)`),
      ),
      doc("paged", "PAGED MEBLE (Warszawa)"),
    );

    expect(ids(await near("paged warszawa sa"))).toEqual(["paged"]);
  });

  it("goes on to the next word where the reads left cut a pass short", async () => {
    // The whole of what was typed takes 50 reads before it gives 49 back, which
    // leaves the anchor 22 and its town none.
    pages(
      ...Array.from({ length: 60 }, (_, n) =>
        doc(`k${n}`, `FIRMA KRAKÓW ${n}`),
      ),
      doc("wagon", "CARGO WAGON SERWIS (Kraków)"),
    );
    const db = getFirestore("koryta-pl");

    const found = await searchNodes(db, "cargo wagon kraków", {
      limit: 50,
      scanLimit: 50,
      includeDrafts: false,
      byChunk: withinAllowance(chunkLookup(db, ["place", "region"]), {
        left: 72,
      }),
    });

    expect(found.map((node) => node.id)).toEqual(["wagon"]);
  });

  it("puts two words right at once", async () => {
    // „przedsiebiorstwo” is live as typed, in a company the register misspells,
    // so the rewrite that changes both words is the last of six.
    pages(
      doc("typo", "PRZEDSIEBIORSTWO BUDOWLANE"),
      doc("pwik", "PRZEDSIĘBIORSTWO WODOCIĄGÓW I KANALIZACJI (Konin)"),
      doc("other", "WODOCIĄGOWE ZAKŁADY"),
      doc("spelled", "WODOCIAGÓW NIE MA"),
    );

    expect(ids(await near("przedsiebiorstwo wodociagow"))).toEqual(["pwik"]);
  });

  it("reads nothing for a word no name could hold", async () => {
    await near("xq".repeat(50));
    await near("x".repeat(1500));

    expect(reads.total).toBe(0);
  });

  it("sends Firestore no word cut through a letter", async () => {
    await near("𝐊𝐨𝐰𝐚𝐥𝐬𝐤𝐢");

    expect(reads.queries.length).toBeGreaterThan(1);
    expect(reads.queries.filter((asked) => !asked.isWellFormed())).toEqual([]);
  });

  it("reads no more than a logged out /api/search does, however full the index", async () => {
    // Six spellings of the longest word, each a word of 60 names and none of them
    // beside the word typed next to it: every rewrite reads a window of its own,
    // finds nothing, and the ladder goes on to the next.
    for (const word of [
      "WIERZBOWSKI",
      "WIERŻBOWSKI",
      "WIĘRZBOWSKI",
      "WIĘRŻBOWSKI",
      "WIERZBÓWSKI",
      "WIĘRZBÓWSKI",
    ]) {
      pages(
        ...Array.from({ length: 60 }, (_, n) =>
          doc(`${word}${n}`, `${word} ${n}`),
        ),
      );
    }
    pages(doc("other", "ZAKŁAD ODLEWNICZY"));

    await near("wierzbowski odlewniczy");

    expect(reads.total).toBeLessThanOrEqual(200);
    // Or the allowance was never in the way, and this proves nothing.
    expect(reads.total).toBeGreaterThan(150);
    const windows = reads.queries.map((asked) =>
      Number(asked.split(" ").at(-1)),
    );
    expect(Math.max(...windows)).toBe(50);
  });

  it("asks the index nothing twice, though the rewrites repeat themselves", async () => {
    pages(doc("a", "HOLDING ŁÓDŹ"), doc("b", "HOLDING LODOWY"));

    await near("holding lodz");

    expect(reads.queries).toEqual([...new Set(reads.queries)]);
  });

  it("asks the index nothing twice, with a group's name in front", async () => {
    // Without the group the word is the whole of what is searched for, which
    // the search reads 200 of. Beside it, the word is the anchor, read 50 of.
    pages(
      ...Array.from({ length: 60 }, (_, n) =>
        doc(`p${n}`, `ENERGETYKA ZACHÓD ${n}`),
      ),
    );

    await near("arp energetyka sa");

    expect(reads.queries).toEqual([...new Set(reads.queries)]);
  });
});
