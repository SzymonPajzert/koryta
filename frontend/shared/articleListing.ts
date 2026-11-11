import { sourceHost } from "./articleTitle";

/** Article pages that stay on the site but are not offered to search engines.
 *
 * A post or a profile on a social network is often the only place a person's
 * job or party is stated, so it stays a source and keeps its page: readers
 * reach it from the person or company it is filed under. What it does not earn
 * is a place in Google: its page shows the source's address and who it is
 * filed under, and nothing a search result could promise.
 *
 * Decision on 2026-11-11: an article with a single relation is still worth
 * listing and so is a BIP source, but sites like LinkedIn and Facebook go on an
 * ignore list, left out of the sitemap and marked noindex.
 *
 * One test decides both halves, `inSitemap` (shared/lastmod.ts) and the
 * `noindex, follow` of app/components/article/DetailView.vue, so no page is
 * listed in the sitemap and marked noindex at once. `follow`: the links on the
 * page, to the people and companies it is filed under, still count.
 *
 * One cost: /api/nodes/[id]/url, which sends a link whose id was mangled (case,
 * a trailing full stop) on to its page, searches the sitemap's list, so such a
 * link to one of these pages answers 404 instead.
 */
export const UNLISTED_SOURCE_SITES: readonly string[] = [
  "facebook.com",
  "linkedin.com",
  "x.com",
  "twitter.com",
  "instagram.com",
  "youtube.com",
  "youtu.be",
  "tiktok.com",
  "threads.net",
];

/** Whether an address is on one of those sites, or on a subdomain of one
 * (pl.linkedin.com, m.facebook.com). */
export function isUnlistedSourceUrl(url: unknown): boolean {
  if (typeof url !== "string" || !url.trim()) return false;
  const host = sourceHost(url);
  if (!host) return false;
  return UNLISTED_SOURCE_SITES.some(
    (site) => host === site || host.endsWith(`.${site}`),
  );
}

/** Whether a page may be offered to search engines as far as its source goes:
 * false only for an article whose source is on one of those sites. */
export function isListedSource(node: {
  type?: unknown;
  sourceURL?: unknown;
}): boolean {
  return !(node.type === "article" && isUnlistedSourceUrl(node.sourceURL));
}
