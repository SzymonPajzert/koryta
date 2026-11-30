/** One page of a page type's child sitemap: `/sitemap-osoby.xml`,
 * `/sitemap-osoby-2.xml`, ... (shared/sitemapPages.ts), outside
 * @nuxtjs/sitemap, which builds a chunked sitemap from the whole list of its
 * urls: at x50 that list was 69.5 MB. Every other path goes on untouched.
 *
 * A middleware rather than a route per page: their number moves with the
 * base, and 300 routes made the typed routes of `$fetch` too deep for the
 * type checker. Not in server/middleware: those run before nuxt-site-config
 * has set up the site's url for the request. build/sitemap.ts appends it
 * after the modules' own (`addSitemapPageMiddleware`). */
import { createError, defineEventHandler, getRequestURL, setHeader } from "h3";
import { parseSitemapPagePath } from "~~/shared/sitemapPages";
import {
  sitemapPageEntries,
  sitemapPageXml,
} from "~~/server/utils/sitemapPages";

export default defineEventHandler(async (event) => {
  if (event.method !== "GET" && event.method !== "HEAD") return;
  const named = parseSitemapPagePath(getRequestURL(event).pathname);
  if (!named) return;
  const entries = await sitemapPageEntries(named.type, named.page);
  if (!entries)
    throw createError({ statusCode: 404, message: "No such sitemap" });
  setHeader(event, "content-type", "text/xml; charset=UTF-8");
  // As the module's own files: ten minutes at the edge, the pages behind it
  // for six hours.
  setHeader(event, "cache-control", "public, max-age=600, s-maxage=600");
  return sitemapPageXml(entries, getSiteConfig(event).url);
});
