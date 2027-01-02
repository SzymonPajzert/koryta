const FILTERED = "[Filtered]";

/** What is a reader's own, in an address or in a query string.
 *
 * `q` is the text of a search, and no other parameter of ours carries any:
 * /api/search, /api/notes/admin and /admin/notatki - and /login?redirect=, with
 * the last of them inside. `u` and `s` are whose link in a mail it is, `t` the
 * token that lets whoever has it act for them: /wypisz,
 * /newsletter/potwierdz and /api/mail/unsubscribe. */
const READERS_OWN = /((?:^|[?&]|%3F|%26)[qust](?:=|%3D))[^&#\s]+/gi;

/** An element's title, in the name Sentry gives the element. A row's title on
 * /admin/opinie is the whole of a reader's report. Its closing can be missing:
 * the SDK cuts a long breadcrumb, and READERS_OWN runs on to the next space. */
const TITLE = /\[title="[^]*?(?:"\](?=[[\]]| > |$)|$)/g;

/** A `JSON.stringify` replacer: leaves out of what goes to Sentry the text
 * readers typed, and the token of a link they were sent. The server's own log
 * lines pass their addresses through it. */
export function withoutTypedText(key: string, value: unknown): unknown {
  // Vue Router's instrumentation sends a page's parameters one by one.
  if (/^query\.[qust]$/.test(key)) return FILTERED;
  if (typeof value !== "string") return value;
  return value.replace(READERS_OWN, `$1${FILTERED}`).replace(TITLE, "");
}
