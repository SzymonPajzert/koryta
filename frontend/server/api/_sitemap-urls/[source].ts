import type { H3Event } from "h3";
import { getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { blogPostPath, generateEntityUrl } from "~~/shared/slugs";
import {
  SITEMAP_NODE_TYPES,
  inSitemap,
  sitemapLastmod,
} from "~~/shared/lastmod";
import { pageIsPublic, type NodeType } from "~~/shared/model";
import { listedPosts, mergeBlogSources, slugFromPath } from "~~/shared/blog";
import { blogPosts } from "~~/server/utils/blog";
import { blogPostNodes } from "~~/server/utils/blogNodes";
import {
  storedAggregate,
  warsawHourWindow,
  warsawSixHourWindow,
} from "~~/server/utils/storedAggregate";
import { logger } from "firebase-functions/logger";

export type SitemapEntry = { loc: string; lastmod?: string };

/** The urls of one child sitemap: `/api/_sitemap-urls/<type>` for the pages of
 * one type in SITEMAP_NODE_TYPES, `/api/_sitemap-urls/blog` for the blog's
 * posts. Which file each goes into is build/sitemap.ts.
 *
 * One source per type rather than one for the whole site with the module's
 * `_sitemap` key routing each url, because a child then reads only its own
 * type. The Firestore bill is the same or lower: a crawler that fetches every
 * child reads each type once per cache miss, as the single source did, and one
 * that fetches only the people's file no longer pays for 10,000 companies. The
 * failure mode is the reason that matters. A source whose read fails yields an
 * *empty* sitemap, served 200. A slow one is only slow: the module's 5 s abort
 * does not reach an internal source, which it calls through Nitro's local fetch
 * (measured on a build with no Firestore: 91 s, then an empty urlset). One
 * source for everything failed every file at once; now a failed read empties
 * only its own child.
 *
 * The people's list is built anew every hour, before it is served: Google reads
 * their file about once a day, so a person missing from it waits for the next
 * read. No cache on the way may hold an older one, so this instance keeps the
 * list for a minute, a build goes past `fetchNodes`' cache, and the module
 * keeps no file (build/sitemap.ts). Only where a build fails does the last list
 * stand. The requests of December 2026 make 12 builds a day, 5,000 reads each.
 *
 * Six hours for the others because this reads every public page of a type -
 * 15,500 companies on 2026-12-31 - and it is crawlers that ask for it. Uncached
 * it was 118,055 Firestore reads in 28 hours across 24 requests, 6% of
 * everything the site read, to answer a question whose answer changes when
 * somebody publishes a page and at no other time. The key is the source alone,
 * so a query string cannot make every request a cache miss.
 *
 * `fetchNodes` has an hour-long cache of its own, but only per Cloud Run
 * instance, and a sitemap fetch is exactly the request most likely to land on
 * a cold one. So a type's list is built once per window of the Warsaw clock for
 * each backend and stored in `stats`, which every instance reads (see
 * `server/utils/storedAggregate.ts`). /api/nodes/[id]/url asks for every list,
 * and on a cold instance that was a read of every person, article and company.
 * The companies' list is the large one: 11,587 urls and 1.4 MB of JSON on
 * 2026-11-20, two documents.
 *
 * `<lastmod>` added nothing to that bill, and that is a choice about where the
 * work happens rather than luck. Every way of computing the date here has to
 * learn which relations touch which page, and the cheapest honest version of
 * that is a sweep of `edges`: 49,583 documents, which at the measured 13.14
 * handler misses a day is 651,662 reads a day - a third again of everything the
 * site reads - and 47.5 MiB of heap on an instance already running 737-972 MiB
 * against a 1,024 MiB cap. It would also be the slowest thing here, and the
 * slowest thing here is the one that empties a sitemap. So the date is written
 * where the change happens, by whoever makes it, and this handler only reads a
 * field off a document it was already reading. See shared/lastmod.ts. */
export default defineEventHandler((event) =>
  getRouterParam(event, "source") === "person"
    ? people(event)
    : sixHourLists(event),
);

/** The people's list as this instance last had it, for a build that fails: the
 * module would make an empty file of the error. */
let lastPeople: SitemapEntry[] | undefined;

/** In memory only so that readers who come together share one build. */
const people = defineCachedEventHandler(
  async (event): Promise<SitemapEntry[]> => {
    try {
      lastPeople = await sourceUrls(event);
    } catch (error) {
      if (!lastPeople) throw error;
      logger.error("[sitemap] the people's list could not be built", {
        error: error instanceof Error ? error.message : String(error),
      });
    }
    return lastPeople;
  },
  {
    name: "sitemap-urls-person",
    maxAge: 60,
    swr: false,
    getKey: () => "person",
  },
);

const sixHourLists = defineCachedEventHandler(sourceUrls, {
  name: "sitemap-urls",
  maxAge: 21600,
  swr: true,
  getKey: (event) => getRouterParam(event, "source") ?? "",
});

async function sourceUrls(event: H3Event): Promise<SitemapEntry[]> {
  const source = getRouterParam(event, "source");
  if (source === "blog") return blogUrls(event);
  if (isSitemapNodeType(source)) {
    return storedAggregate({
      name: `sitemapUrls_${source}`,
      period: source === "person" ? warsawHourWindow() : warsawSixHourWindow(),
      compute: () => nodeUrls(source),
    });
  }
  throw createError({
    statusCode: 404,
    message: `No sitemap source ${String(source)}`,
  });
}

function isSitemapNodeType(source: string | undefined): source is NodeType {
  return (SITEMAP_NODE_TYPES as readonly (string | undefined)[]).includes(
    source,
  );
}

async function nodeUrls(type: NodeType): Promise<SitemapEntry[]> {
  // Its cache answers with what this instance last read, however old.
  const bypassCache = type === "person";
  const nodes = await fetchNodes(type, { publicOnly: true, bypassCache });
  const urls: SitemapEntry[] = [];
  for (const [id, data] of Object.entries(nodes)) {
    if (!inSitemap(data)) continue;
    // Omitted rather than guessed where there is nothing to say: the module
    // keeps the url and drops the element, and a url without a `lastmod` is
    // one Google schedules exactly as it did before.
    const lastmod = sitemapLastmod(data);
    urls.push({
      loc: generateEntityUrl(data.type, id, data.name),
      ...(lastmod ? { lastmod } : {}),
    });
  }
  return urls;
}

/** The files of content/blog, then the published post nodes. A failed read of
 * the nodes throws rather than leaving a list of the files alone in the cache
 * for six hours. */
async function blogUrls(event: H3Event): Promise<SitemapEntry[]> {
  const [files, nodes] = await Promise.all([
    blogPosts(event).all(),
    blogPostNodes(getFirestore(getApp(), "koryta-pl")),
  ]);
  // Never a draft, not even from a local build: a sitemap only names pages
  // that are meant to be found.
  const served = listedPosts(files, { includeDrafts: false }).map((post) => ({
    slug: slugFromPath(post.path),
    loc: post.path,
    lastmod: post.date,
  }));
  const database = nodes
    .filter((node) => pageIsPublic(node.data))
    .map(({ data }) => ({
      slug: data.blog.slug,
      loc: blogPostPath(data.blog.slug),
      lastmod: sitemapLastmod(data) ?? data.blog.date,
    }));
  return mergeBlogSources(served, database).posts.map(({ loc, lastmod }) => ({
    loc,
    lastmod,
  }));
}
