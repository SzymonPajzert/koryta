/** The pages of the page types' child sitemaps (server/sitemap/pageXml.ts)
 * in the index at /sitemap.xml, beside the module's own file of static
 * pages. Their number moves with the base, so they are added when the index
 * is served rather than configured at build. */
import type { H3Event } from "h3";
import {
  SITEMAP_PAGE_FILES,
  sitemapPagePath,
  type SitemapPageFile,
} from "~~/shared/sitemapPages";
import { sitemapPageCount } from "~~/server/utils/sitemapPages";

/** What @nuxtjs/sitemap hands the hook (its SitemapIndexRenderCtx). */
type IndexResolved = {
  sitemaps: { sitemap: string; _sitemapName?: string; lastmod?: string }[];
  event: H3Event;
};

export default defineNitroPlugin((nitro) => {
  // The module declares the hook for its own build only.
  const hooks = nitro.hooks as unknown as {
    hook: (
      name: "sitemap:index-resolved",
      fn: (ctx: IndexResolved) => Promise<void>,
    ) => void;
  };
  hooks.hook("sitemap:index-resolved", async (ctx) => {
    const site = getSiteConfig(ctx.event).url;
    const pages = [];
    for (const [file, type] of Object.entries(SITEMAP_PAGE_FILES)) {
      const count = await sitemapPageCount(type);
      for (let page = 1; page <= count; page++) {
        const path = sitemapPagePath(file as SitemapPageFile, page);
        pages.push({
          _sitemapName: path.slice(1, -".xml".length),
          sitemap: new URL(path, site).href,
        });
      }
    }
    // A new array: the module may hand the same cached one to every request.
    ctx.sitemaps = [...ctx.sitemaps, ...pages];
  });
});
