import { describe, expect, it, vi, beforeEach } from "vitest";
import { sitemapPageXml } from "~~/server/utils/sitemapPages";
import pageXml from "~~/server/sitemap/pageXml";
import "~~/server/plugins/sitemapIndex";

/** The XML of a page type's sitemap page (server/sitemap/pageXml.ts) and the
 * index entries of those pages (server/plugins/sitemapIndex.ts). */

const { entries, counts, hooks } = vi.hoisted(() => {
  const g = globalThis as Record<string, unknown>;
  g.defineCachedFunction = (fn: unknown) => fn;
  g.getSiteConfig = () => ({ url: "https://koryta.pl" });
  const hooks: Record<string, (ctx: unknown) => Promise<void>> = {};
  g.defineNitroPlugin = (
    plugin: (nitro: {
      hooks: { hook: (n: string, f: (ctx: unknown) => Promise<void>) => void };
    }) => void,
  ) =>
    plugin({
      hooks: { hook: (name, fn) => void (hooks[name] = fn) },
    });
  return {
    entries: vi.fn(),
    counts: vi.fn(),
    hooks,
  };
});

vi.mock("~~/server/utils/sitemapPages", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~~/server/utils/sitemapPages")>()),
  sitemapPageEntries: entries,
  sitemapPageCount: counts,
}));

vi.mock("h3", async (importOriginal) => ({
  ...(await importOriginal<typeof import("h3")>()),
  defineEventHandler: (fn: unknown) => fn,
  getRequestURL: (event: { path: string }) =>
    new URL(event.path, "http://internal"),
  setHeader: (
    event: { headers: Record<string, string> },
    name: string,
    value: string,
  ) => void (event.headers[name] = value),
}));

const handler = pageXml as unknown as (event: {
  path: string;
  method?: string;
  headers: Record<string, string>;
}) => Promise<string | undefined>;

beforeEach(() => vi.clearAllMocks());

describe("a sitemap page", () => {
  it("is a urlset of absolute, escaped urls, dated where there is a date", () => {
    expect(
      sitemapPageXml(
        [
          {
            loc: "/osoba/jan-kowalski-p1",
            lastmod: "2026-11-01T00:00:00.000Z",
          },
          { loc: "/instytucja/a&b-żółw-c1" },
        ],
        "https://koryta.pl",
      ),
    ).toBe(
      '<?xml version="1.0" encoding="UTF-8"?>\n' +
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
        "<url><loc>https://koryta.pl/osoba/jan-kowalski-p1</loc><lastmod>2026-11-01T00:00:00.000Z</lastmod></url>\n" +
        "<url><loc>https://koryta.pl/instytucja/a&amp;b-%C5%BC%C3%B3%C5%82w-c1</loc></url>\n" +
        "</urlset>\n",
    );
  });

  it("serves the page its path names, as XML", async () => {
    entries.mockResolvedValue([{ loc: "/instytucja/orlen-c1" }]);
    const event = {
      path: "/sitemap-instytucje-3.xml",
      method: "GET",
      headers: {},
    };
    const body = await handler(event);
    expect(entries).toHaveBeenCalledWith("place", 3);
    expect(body).toContain("<loc>https://koryta.pl/instytucja/orlen-c1</loc>");
    expect(event.headers).toMatchObject({
      "content-type": "text/xml; charset=UTF-8",
    });

    await handler({ path: "/sitemap-osoby.xml", method: "GET", headers: {} });
    expect(entries).toHaveBeenLastCalledWith("person", 1);
  });

  it("lets every other request through", async () => {
    for (const event of [
      { path: "/sitemap-strony.xml", method: "GET", headers: {} },
      { path: "/osoba/jan", method: "GET", headers: {} },
      { path: "/sitemap-osoby.xml", method: "POST", headers: {} },
    ]) {
      expect(await handler(event)).toBeUndefined();
    }
    expect(entries).not.toHaveBeenCalled();
  });

  it("answers 404 for a page past the last", async () => {
    entries.mockResolvedValue(null);
    await expect(
      handler({ path: "/sitemap-osoby-9.xml", method: "GET", headers: {} }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });
});

describe("the sitemap index", () => {
  it("lists every page of every page type after the module's own files", async () => {
    counts.mockImplementation(async (type: string) =>
      type === "place" ? 3 : 1,
    );
    const cached = [{ sitemap: "https://koryta.pl/sitemap-strony.xml" }];
    const ctx = { sitemaps: cached, event: {} };
    await hooks["sitemap:index-resolved"]!(ctx);
    expect(ctx.sitemaps.map((entry) => entry.sitemap)).toEqual([
      "https://koryta.pl/sitemap-strony.xml",
      "https://koryta.pl/sitemap-osoby.xml",
      "https://koryta.pl/sitemap-instytucje.xml",
      "https://koryta.pl/sitemap-instytucje-2.xml",
      "https://koryta.pl/sitemap-instytucje-3.xml",
      "https://koryta.pl/sitemap-artykuly.xml",
    ]);
    // The module's cached list is not grown by every request.
    expect(cached).toHaveLength(1);
  });
});
