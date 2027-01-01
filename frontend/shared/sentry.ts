const FILTERED = "[Filtered]";

/** The text of a search, in an address or in a query string. `q` is the only
 * parameter of ours that carries any: /api/search, /api/notes/admin and
 * /admin/notatki - and /login?redirect=, with the last of them inside. */
const SEARCH = /((?:^|[?&]|%3F|%26)q(?:=|%3D))[^&#\s]+/gi;

/** An element's title, in the name Sentry gives the element. A row's title on
 * /admin/opinie is the whole of a reader's report. Its closing can be missing:
 * the SDK cuts a long breadcrumb, and SEARCH runs on to the next space. */
const TITLE = /\[title="[^]*?(?:"\](?=[[\]]| > |$)|$)/g;

/** A `JSON.stringify` replacer: leaves out of what goes to Sentry the text
 * readers typed. The server's own log lines pass their addresses through it. */
export function withoutTypedText(key: string, value: unknown): unknown {
  // Vue Router's instrumentation sends a page's parameters one by one.
  if (key === "query.q") return FILTERED;
  if (typeof value !== "string") return value;
  return value.replace(SEARCH, `$1${FILTERED}`).replace(TITLE, "");
}
