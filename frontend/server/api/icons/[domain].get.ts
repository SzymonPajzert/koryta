/** Google's service that has the icon of nearly every site, and a plain globe
 * for the rest. */
const SERVICE = "https://www.google.com/s2/favicons";

/** A host as `new URL()` writes it: lower case, punycode, no port, no IP. With
 * an underscore too, which some offices have in theirs. */
const HOST =
  /^(?=.{4,253}$)(?:[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?\.)+(?=[^.]*[a-z])[a-z0-9-]{2,63}$/;

/** No SVG: opened on our own address it could run a script. */
const PICTURE =
  /^image\/(?:png|jpeg|gif|webp|x-icon|vnd\.microsoft\.icon)(?:;|$)/;

/**
 * The icon of a newspaper or an office, for the lists of articles. Fetched here
 * and not by the reader's browser, so that Google does not learn who opens a
 * page with which papers on it. The CDN keeps each for a month.
 */
export default defineEventHandler(async (event) => {
  const domain = getRouterParam(event, "domain") ?? "";
  if (!HOST.test(domain)) {
    throw createError({ statusCode: 404, message: "Nie ma takiej ikony." });
  }
  // The globe comes with a 404: what counts is that a picture came.
  const icon = await fetch(`${SERVICE}?domain=${domain}&sz=128`, {
    signal: AbortSignal.timeout(5000),
  }).catch(() => null);
  const type = icon?.headers.get("content-type") ?? "";
  // Whole before any header is set: an error goes out with those that are.
  const picture = PICTURE.test(type)
    ? await icon?.arrayBuffer().catch(() => null)
    : null;
  if (!picture?.byteLength) {
    throw createError({ statusCode: 502, message: "Nie ma takiej ikony." });
  }
  setResponseHeaders(event, {
    "Content-Type": type,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "public, max-age=604800, s-maxage=2592000",
  });
  return Buffer.from(picture);
});
