/** The same address with a scheme, for one that was pasted without one.
 *
 * `https`, because what this returns is *stored* - as `Article.sourceURL`, and
 * so as the `href` of every link to the piece. A bare `example.pl/a` in an
 * `href` is a relative path and resolves against koryta.pl. `normalizeUrl`
 * drops the scheme again before comparing, so which one is assumed here does
 * not change what matches what.
 */
export function withHttpScheme(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

/** Query parameters that say how a reader came to a page, never which page it
 * is: of campaigns, adverts and social networks, of the readership counters of
 * Google and Marfeel, and of the newsletters of Onet (`tpcc`, `smclient`) and
 * Agora (`NLID`, `disableRedirects`). */
const TRACKING =
  /^(utm_\w+|fbclid|gclid|gbraid|wbraid|msclkid|_ga|_gl|mrfcid|tpcc|smclient|NLID|disableRedirects)=/;

/** The address without the query parameters that `dropped` matches. */
function withoutParameters(address: string, dropped: RegExp): string {
  const start = address.indexOf("?");
  if (start < 0) return address;
  const page = address.slice(0, start);
  const kept = address
    .slice(start + 1)
    .split("&")
    .filter((part) => part !== "" && !dropped.test(part));
  return kept.length > 0 ? `${page}?${kept.join("&")}` : page;
}

/** A url reduced to what identifies the page, for comparing two of them.
 *
 * The same article reaches the database written several ways: the crawler
 * stores `https://www.example.pl/a/`, while the extraction pipeline stores
 * `example.pl/a` with no scheme at all. Compared as strings those are three
 * different articles, which is why not one of the 269 extracted facts managed
 * to link itself to an article node. A query compares strings too: it asks for
 * `addressSpellings`.
 *
 * Mirrors `NormalizedParse.parse` in `data/pipelines/src/entities/util.py`, the
 * rule the scrapers already normalise by: supply the missing scheme, lowercase
 * the host, drop a leading `www.` and a trailing slash. Here the parameters
 * known to be tracking go as well. The rest of the query string is kept: for
 * some Polish news sites it is the article id, and dropping it would merge
 * different pages.
 *
 * The fragment goes, as it does from what the extension captures: it is never
 * sent to the server, so it points into a page rather than fetching another -
 * at comments (`#komentarz`), a quoted passage (`#:~:text=`) or tracking
 * (`#s=S.embed_link-…`). Only an app that routes on it (`#!/…`) shows another
 * page under one, so two entries of such an app read as one address here: an
 * article from the register at eurzad.finn.pl is stored that way.
 */
export function normalizeUrl(url: string): string {
  const withScheme = withHttpScheme(url);

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    // Not a url at all; comparing it verbatim is the best that can be done.
    return url.trim().toLowerCase();
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const path = parsed.pathname.replace(/\/$/, "");
  return withoutParameters(`${host}${path}${parsed.search}`, TRACKING);
}

/** The ways an address may be stored that `normalizeUrl` reads as this one: as
 * given, and with or without a scheme, `www.` and a trailing slash. For a
 * query, whose `in` takes 30 values. It cannot name a stored address that
 * carries tracking of its own. */
export function addressSpellings(url: string): string[] {
  const normalized = normalizeUrl(url);
  const end = normalized.search(/\?|$/);
  const page = normalized.slice(0, end);
  const query = normalized.slice(end);
  const spellings = new Set([url]);
  for (const scheme of ["", "https://", "http://"]) {
    for (const www of ["", "www."]) {
      for (const slash of ["", "/"]) {
        spellings.add(`${scheme}${www}${page}${slash}${query}`);
      }
    }
  }
  return [...spellings].filter((one) => normalizeUrl(one) === normalized);
}

/** `normalizeUrl`, with a numeric `page` parameter set aside.
 *
 * For a reading list to tell that two stored articles are one piece, which an
 * address alone cannot always say. On iswinoujscie.pl `?page=1` is the second
 * page of an article's comments, and a reader who cited a comment there filed
 * the article a second time, under that address. A numeric `page` pages
 * through one piece - its comments, or an article split in parts - wherever a
 * CMS uses the name, but a site may still number its pages that way, so this
 * is only half of the test: `/api/nodes/[id]/mentions` asks for the same title
 * too. Not a rule for matching an article when it is stored - that is
 * `normalizeUrl`'s.
 */
export function normalizeUrlIgnoringPage(url: string): string {
  return withoutParameters(normalizeUrl(url), /^page=\d+$/);
}
