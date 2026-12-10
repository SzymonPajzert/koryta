import { withHttpScheme } from "./url";

/** Sites whose pages are no press article: social media, registers, election
 * results, and the two BIP hosting services that do not say „bip” in their
 * address. A subdomain counts as its site. */
const NON_ARTICLE_SITES = [
  "facebook.com",
  "fb.com",
  "fb.me",
  "fb.watch",
  "instagram.com",
  "linkedin.com",
  "lnkd.in",
  "tiktok.com",
  "twitter.com",
  "x.com",
  "youtube.com",
  "youtu.be",
  "rejestr.io",
  // KRS and the other court registers.
  "ms.gov.pl",
  // PKW.
  "pkw.gov.pl",
  "wybory.gov.pl",
  // BIP hosting.
  "biuletyn.net",
  "finn.pl",
];

/** A public body's bulletin by its host: „bip.karczew.pl”, „gmina.4bip.pl”,
 * „sp-bip.pbox.pl”. Only at an edge of a host's part, because radiobiper.info
 * is a local radio. */
const BIP_HOST = /(^|[.-])bip|bip([.-]|$)/;

/** Or by a directory, where an office keeps it on its own site:
 * „mazovia.pl/pl/bip/”, „umkg.pl/oldbip/”. */
const BIP_PATH = /\/(old)?bip(\/|$)/i;

/** Whether the address is of something other than a press article.
 *
 * A list of what is not one rather than of what is: the crawler's list of
 * article addresses (`article_url_regexes.json` in data/pipelines) knows only
 * the domains it crawls, not wyborcza.pl, and misses real articles on some it
 * does know. Nor can the title tell: a BIP page often has one.
 */
export function isNonArticleUrl(url: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(withHttpScheme(url.trim()));
  } catch {
    return false;
  }
  const host = parsed.hostname;
  return (
    BIP_HOST.test(host) ||
    BIP_PATH.test(parsed.pathname) ||
    NON_ARTICLE_SITES.some((site) => host === site || host.endsWith(`.${site}`))
  );
}
