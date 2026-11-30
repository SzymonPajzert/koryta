import type { NodeType } from "./model";

/** The child sitemaps of the page types, by file name: the people, the
 * companies and institutions (`place`), the articles. Each is split into
 * pages of at most SITEMAP_PAGE_URLS urls: `/sitemap-osoby.xml` is the first
 * page, `/sitemap-osoby-2.xml` the second, and so on. The first keeps the
 * name the single file had, so a base that fits one page has the same urls
 * as before. See build/sitemap.ts for the static pages' file. */
export const SITEMAP_PAGE_FILES = {
  "sitemap-osoby": "person",
  "sitemap-instytucje": "place",
  "sitemap-artykuly": "article",
} as const satisfies Record<string, NodeType>;

export type SitemapPageFile = keyof typeof SITEMAP_PAGE_FILES;

/** The sitemap protocol's ceiling on urls in one file (sitemaps.org). */
export const SITEMAP_PAGE_URLS = 50_000;

/** Where a page starts: every this many pages of the type, by id. Below the
 * ceiling so that pages published between the reading of the starts and of
 * a page (each cached on its own) still fit the page. */
export const SITEMAP_PAGE_STEP = 45_000;

/** Pages served per type, at most (4.5 million pages of one type; x50 has
 * about 640 thousand companies). */
export const SITEMAP_MAX_PAGES = 100;

/** The path of page `page` (from 1) of `file`. */
export function sitemapPagePath(file: SitemapPageFile, page: number): string {
  return page === 1 ? `/${file}.xml` : `/${file}-${page}.xml`;
}

/** The file and page a path names, or null. */
export function parseSitemapPagePath(
  path: string,
): { file: SitemapPageFile; type: NodeType; page: number } | null {
  const match = /^\/(sitemap-[a-z]+?)(?:-(\d+))?\.xml$/.exec(path);
  if (!match) return null;
  const file = match[1] as SitemapPageFile;
  if (!(file in SITEMAP_PAGE_FILES)) return null;
  const page = match[2] === undefined ? 1 : Number(match[2]);
  // `-1` is never written: page 1 has no number.
  if (match[2] !== undefined && (page < 2 || String(page) !== match[2]))
    return null;
  if (page > SITEMAP_MAX_PAGES) return null;
  return { file, type: SITEMAP_PAGE_FILES[file], page };
}
