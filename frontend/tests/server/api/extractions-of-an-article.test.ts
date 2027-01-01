import { describe, it, expect, vi, beforeEach } from "vitest";
import handler from "../../../server/api/extractions/index.get";
import { addressSpellings } from "../../../shared/url";

/** GET /api/extractions for one article, over a fake store that answers the
 * filters it is read with. */

type Data = Record<string, unknown>;
type AnyFilter =
  { field: string; op: string; value: unknown } | { any: AnyFilter[] };

const store: { id: string; data: Data }[] = [];
/** How many documents were read, which is what a request is billed for. */
let documentsRead = 0;

vi.hoisted(() => {
  (globalThis as Record<string, unknown>).getValidatedQuery = async (
    event: { query?: unknown },
    parse: (query: unknown) => unknown,
  ) => parse(event.query ?? {});
});

function matches(data: Data, filter: AnyFilter): boolean {
  if ("any" in filter) return filter.any.some((one) => matches(data, one));
  const stored = data[filter.field];
  return filter.op === "in"
    ? (filter.value as unknown[]).includes(stored)
    : stored === filter.value;
}

function queryOver(filters: AnyFilter[] = []) {
  const found = () =>
    store.filter(({ data }) =>
      filters.every((filter) => matches(data, filter)),
    );
  const query: Record<string, unknown> = {
    where: (first: string | AnyFilter, op?: string, value?: unknown) =>
      queryOver([
        ...filters,
        typeof first === "string" ? { field: first, op: op!, value } : first,
      ]),
    orderBy: () => {
      // No index holds the article's page and the date together.
      if (filters.some((filter) => "any" in filter)) {
        throw new Error("9 FAILED_PRECONDITION: The query requires an index.");
      }
      return query;
    },
    offset: () => query,
    limit: () => query,
    get: async () => {
      const docs = found();
      documentsRead += docs.length;
      return {
        docs: docs.map(({ id, data }) => ({
          id,
          data: () => data,
          get: (field: string) => data[field],
        })),
      };
    },
    count: () => ({
      get: async () => ({ data: () => ({ count: found().length }) }),
    }),
  };
  return query;
}

vi.mock("firebase-admin/firestore", () => ({
  getFirestore: () => ({ collection: () => queryOver() }),
  Filter: {
    where: (field: string, op: string, value: unknown) => ({
      field,
      op,
      value,
    }),
    or: (...any: unknown[]) => ({ any }),
  },
}));
vi.mock("firebase-admin/app", () => ({ getApp: () => ({}) }));
// Unwrap the Nitro cache layer so the handler can be called directly.
vi.mock("~~/server/utils/handlers", () => ({
  readerAwareCachedEventHandler: (fn: unknown) => fn,
}));

type Facts = { facts: { id: string }[] };
type Answer = Facts & { total: number; articles?: Record<string, Facts> };

const ask = (query: Data, hasUser = true) =>
  (handler as unknown as (event: unknown) => Promise<Answer>)({
    query,
    context: { hasUser },
  });
const ids = ({ facts }: Answer) => facts.map((fact) => fact.id);

const PAGE = "strona-artykulu";

/** A fact that came on this day of October. */
function fact(id: string, day: number, data: Data) {
  const date = new Date(Date.UTC(2026, 9, day));
  const createdAt = { toDate: () => date, toMillis: () => date.getTime() };
  store.push({ id, data: { ...data, createdAt } });
}

beforeEach(() => {
  documentsRead = 0;
  store.length = 0;
  fact("pipeline", 1, { articleUrl: "example.pl/a" });
  fact("capture", 3, {
    articleUrl: "https://www.example.pl/a",
    articleNodeId: PAGE,
  });
  fact("slash", 2, { articleUrl: "http://example.pl/a/" });
  fact("another article", 4, { articleUrl: "example.pl/a-2" });
  fact("another query", 5, { articleUrl: "example.pl/a?id=8" });
  // Came while the article's page had this address, since corrected.
  fact("moved", 6, { articleUrl: "example.pl/stary", articleNodeId: PAGE });
});

describe("GET /api/extractions for one article", () => {
  it("finds its facts however they spell the address, newest first", async () => {
    const answer = await ask({
      articleUrl: "https://example.pl/a/?fbclid=abc#komentarze",
    });

    expect(ids(answer)).toEqual(["capture", "slash", "pipeline"]);
    expect(answer.total).toBe(3);
  });

  it("finds those that name its page too, whatever address they carry", async () => {
    const answer = await ask({
      articleNodeId: PAGE,
      articleUrl: "https://example.pl/a",
    });

    expect(ids(answer)).toEqual(["moved", "capture", "slash", "pipeline"]);
    // And reads nothing but them.
    expect(documentsRead).toBe(4);
  });

  it("gives an article kept without an address only the facts that name it", async () => {
    // Asked with no address and no page, the endpoint hands out everybody's
    // newest facts, and such an article's page showed a hundred of those.
    expect(ids(await ask({ articleNodeId: PAGE }))).toEqual([
      "moved",
      "capture",
    ]);
  });

  it("serves a page of them, and says how many there are", async () => {
    const answer = await ask({
      articleUrl: "example.pl/a",
      limit: "2",
      page: "1",
    });

    expect(ids(answer)).toEqual(["pipeline"]);
    expect(answer.total).toBe(3);
  });

  it("makes one group of them, beside those of other articles", async () => {
    const { articles } = await ask({ groupBy: "article" });

    expect(
      Object.entries(articles!).map(([url, { facts }]) => [url, facts.length]),
    ).toEqual([
      ["example.pl/a", 3],
      ["example.pl/a-2", 1],
      ["example.pl/a?id=8", 1],
      ["example.pl/stary", 1],
    ]);
  });

  it("gives a caller with no user none of them, at any spelling", async () => {
    for (const articleUrl of addressSpellings("https://example.pl/a")) {
      const answer = await ask({ articleNodeId: PAGE, articleUrl }, false);
      expect(answer, articleUrl).toEqual({ facts: [], total: 4 });
    }
    expect(documentsRead).toBe(0);
  });

  it("gives a signed-in reader nothing that the whole list does not", async () => {
    const list = ids(await ask({}));
    const answer = await ask({
      articleNodeId: PAGE,
      articleUrl: "example.pl/a",
    });

    expect(list).toEqual(expect.arrayContaining(ids(answer)));
  });
});
