/** The pages of the page types' child sitemaps (shared/sitemapPages.ts):
 * which pages there are, and the entries of one, read a page at a time
 * from Postgres. Both cached for six hours, as the single list was: it is
 * crawlers that ask, and the answer moves when somebody publishes a page. */
import { generateEntityUrl } from "~~/shared/slugs";
import { inSitemap, sitemapLastmod } from "~~/shared/lastmod";
import type { NodeType } from "~~/shared/model";
import {
  SITEMAP_MAX_PAGES,
  SITEMAP_PAGE_STEP,
  SITEMAP_PAGE_URLS,
} from "~~/shared/sitemapPages";
import { readSitemapPageStarts, readSitemapPages } from "~~/server/db/nodes";

export type SitemapEntry = { loc: string; lastmod?: string };

const SIX_HOURS = 21_600;

/** Where each page of `type` starts (`readSitemapPageStarts`), at most
 * SITEMAP_MAX_PAGES of them. */
export const sitemapPageStarts = defineCachedFunction(
  async (type: NodeType): Promise<string[]> =>
    (await readSitemapPageStarts(type, SITEMAP_PAGE_STEP)).slice(
      0,
      SITEMAP_MAX_PAGES,
    ),
  {
    name: "sitemap-page-starts",
    maxAge: SIX_HOURS,
    swr: true,
    getKey: (type: NodeType) => type,
  },
);

/** How many pages `type`'s sitemap has: one even when it lists nothing, so
 * the file it always had is still there. */
export async function sitemapPageCount(type: NodeType): Promise<number> {
  return Math.max(1, (await sitemapPageStarts(type)).length);
}

/** The entries of page `page` (from 1) of `type`'s sitemap, or null when it
 * has no such page. */
export const sitemapPageEntries = defineCachedFunction(
  async (type: NodeType, page: number): Promise<SitemapEntry[] | null> => {
    const starts = await sitemapPageStarts(type);
    if (page < 1 || page > Math.max(1, starts.length)) return null;
    const nodes = await readSitemapPages(type, {
      from: starts[page - 1],
      to: starts[page],
      limit: SITEMAP_PAGE_URLS,
    });
    const urls: SitemapEntry[] = [];
    for (const [id, node] of Object.entries(nodes)) {
      if (!inSitemap(node)) continue;
      // Omitted rather than guessed where there is nothing to say: a url
      // without a `lastmod` is one Google schedules exactly as it did before.
      const lastmod = sitemapLastmod(nodes[id]!);
      urls.push({
        loc: generateEntityUrl(node.type, id, node.name),
        ...(lastmod ? { lastmod } : {}),
      });
    }
    return urls;
  },
  {
    name: "sitemap-page",
    maxAge: SIX_HOURS,
    swr: true,
    getKey: (type: NodeType, page: number) => `${type}-${page}`,
  },
);

const XML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&apos;",
};
const xml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => XML_ESCAPES[c]!);

/** One page as a `<urlset>`, every `loc` absolute on `siteUrl`. */
export function sitemapPageXml(
  entries: SitemapEntry[],
  siteUrl: string,
): string {
  const parts = [
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n',
  ];
  for (const entry of entries) {
    const loc = new URL(entry.loc, siteUrl).href;
    parts.push(
      entry.lastmod
        ? `<url><loc>${xml(loc)}</loc><lastmod>${xml(entry.lastmod)}</lastmod></url>\n`
        : `<url><loc>${xml(loc)}</loc></url>\n`,
    );
  }
  parts.push("</urlset>\n");
  return parts.join("");
}
