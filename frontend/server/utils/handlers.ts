import { getQuery } from "h3";
import type { EventHandler, H3Event } from "h3";
import { getOptionalUser } from "~~/server/utils/auth";

async function eventIsAuthenticated(_event?: H3Event): Promise<boolean> {
  return false;
}

// TODO maybe restore
// import { getUser } from "~~/server/utils/auth";
// async function eventIsAuthenticated(event: H3Event): Promise<boolean> {
//   const user = await getUser(event).catch(() => null);
//   return !!user;
// }

/** Caches a route's answer on each instance: six hours and swr, unless the
 * route says otherwise.
 *
 * A route that can start answering 404 after a write - a page unpublished or
 * removed - passes `WITHOUT_SWR`. When a refresh throws, Nitro keeps the old
 * entry, and swr answers it again, `s-maxage` and all, on every instance that
 * held it, until the instance restarts. Without swr an expired entry is
 * dropped before the refresh, so the 404 goes out.
 */
export function authCachedEventHandler<T>(
  handler: EventHandler<EventHandlerRequest, Promise<T>>,
  options = {},
) {
  // 1. Create the cached version of the handler
  const cachedHandler = defineCachedEventHandler(handler, {
    swr: true,
    maxAge: 21600, // 6 hours
    ...options,
    shouldBypassCache: eventIsAuthenticated,
  });

  // 2. Return a master handler that decides which path to take
  return defineEventHandler(async (event: H3Event) => {
    const isAuth = await eventIsAuthenticated(event);
    if (isAuth) {
      // Explicitly prevent browser caching for this response
      setResponseHeader(
        event,
        "Cache-Control",
        "no-store, no-cache, must-revalidate",
      );
      return handler(event);
    }

    // Public / Unauthenticated. Use cache.
    return cachedHandler(event);
  });
}

/** The cache options of a route that can start answering 404 after a write;
 * see `authCachedEventHandler`. */
export const WITHOUT_SWR = { swr: false } as const;

/** Whether this request carries a signed-in reader.
 *
 * `getOptionalUser` rather than `getUser`: these are routes that answer a
 * logged out caller too, so a missing token is an answer and not a 401.
 */
export async function eventHasUser(event: H3Event): Promise<boolean> {
  return !!(await getOptionalUser(event).catch(() => null));
}

/** `eventHasUser`, worked out once per request and kept on the event.
 *
 * On `event.context` because that is the one part of the request a nitro
 * cached handler passes through: it runs the handler on a copy of the event
 * whose headers are cut down to `varies`, so from inside the cache there is no
 * token left to verify. A reader therefore has to be resolved before the cache
 * is reached - which every wrapper below does - and a handler asking from
 * inside one that did not gets `false`, never a guess.
 */
export async function resolveReader(event: H3Event): Promise<boolean> {
  if (typeof event.context.hasUser !== "boolean") {
    event.context.hasUser = await eventHasUser(event);
  }
  return event.context.hasUser;
}

/** What an answer that must not be kept anywhere says about itself. */
const NO_STORE = "no-store, no-cache, must-revalidate";

/** The public answer to a url carrying `latest` that no signed-in reader is
 * behind - a lapsed token, a tab left open over a sign-out, somebody typing
 * the flag by hand.
 *
 * Uncached, and marked so that nothing downstream keeps it either. Cloud CDN
 * keys on the url and not on who asked, and a `?latest=true` url is the one a
 * signed-in reader sends too: a public answer stored under it would be handed
 * to the next editor in place of their drafts. Nobody the app sends asks this
 * way any more, so going without the cache costs a stray request its reads and
 * nothing else.
 */
async function servePublicToLatest<T>(
  handler: EventHandler<EventHandlerRequest, Promise<T>>,
  event: H3Event,
): Promise<T> {
  const result = await handler(event);
  setResponseHeader(event, "Cache-Control", NO_STORE);
  return result;
}

/** `authCachedEventHandler`, for a route that must serve a logged out reader
 * something narrower than it serves an editor.
 *
 * A handler cannot make that decision by itself. `authCachedEventHandler`
 * holds one six-hour entry per url and - with `eventIsAuthenticated` stubbed
 * to false above - hands it to everybody, so the first signed-in response
 * would be cached under that url and served to the next crawler. The decision
 * has to happen before the cache is consulted, which is what this does: it
 * resolves the reader, sends a signed-in one to the uncached handler, and puts
 * the answer on `event.context.hasUser` so the handler can narrow what it
 * reads for everyone else. Logged out traffic, which is nearly all of it,
 * still shares one cache entry.
 *
 * Deliberately not a fix to `eventIsAuthenticated` itself: restoring that
 * would verify a token on every request to every endpoint that uses the
 * wrapper, and drop the cache for every signed-in one.
 */
export function readerAwareCachedEventHandler<T>(
  handler: EventHandler<EventHandlerRequest, Promise<T>>,
  options = {},
) {
  const cachedHandler = defineCachedEventHandler(handler, {
    swr: true,
    maxAge: 21600, // 6 hours
    ...options,
    // This wrapper decides before the cache is reached, so the cached path is
    // only ever taken by a caller with no user - there is nothing to bypass.
    shouldBypassCache: async () => false,
  });

  return defineEventHandler(async (event: H3Event) => {
    if (await resolveReader(event)) {
      setResponseHeader(event, "Cache-Control", NO_STORE);
      return handler(event);
    }
    if (asksForLatest(event)) {
      return servePublicToLatest(handler, event);
    }
    return cachedHandler(event);
  });
}

/** Whether the url asks for what is not approved yet - only the asking. Whether
 * the caller may have it is `wantsLatest`. */
function asksForLatest(event: H3Event): boolean {
  const latest = getQuery(event).latest;
  return latest !== undefined && latest !== "false";
}

/** Whether to show this caller what is not approved yet: they asked, with
 * `latest`, and a verified token says they are signed in.
 *
 * The flag alone used to be enough, on the reasoning that `authFetch` puts it
 * on every request a signed in reader makes and so it meant "this is an
 * editor". It is a query parameter: anybody can type it. On 2026-09-14, and
 * again on 2026-10-14, `curl` with `?latest=true` and no token at all was
 * handed unpublished people by name - their candidacies, their parties - from
 * the graph, the node and the table endpoints. So the flag is the request and
 * the token is the permission, and a route never reads the flag itself.
 *
 * Asynchronous because the token has to be verified; `resolveReader` does it
 * once per request, and only for a url that asks, so the logged-out traffic
 * the caches exist for never pays for a verification.
 */
export async function wantsLatest(event: H3Event): Promise<boolean> {
  return asksForLatest(event) && (await resolveReader(event));
}

/** `wantsLatest`, for a request that asks in its body - a POST, which no
 * cache keeps, so the reader is all there is to decide. */
export async function bodyWantsLatest(
  event: H3Event,
  body: { latest?: unknown } | null | undefined,
): Promise<boolean> {
  const latest = body?.latest;
  const asks = latest !== undefined && latest !== false && latest !== "false";
  return asks && (await resolveReader(event));
}

/** `authCachedEventHandler`, except that an editor reads through the cache.
 *
 * `eventIsAuthenticated` always answers false, so the wrapper above serves
 * every caller from a cache held for six hours - a signed in one included. That
 * is fine for a page nobody is editing and wrong for everything else: the
 * person who just tagged an article or added a relation is exactly the person
 * whose next request must not be answered from before they did it. Six hours is
 * long enough to convince them the write never happened.
 *
 * /api/graph/local/[id] hand-rolled this first and says the same thing in its
 * own words; anything new should reach for this instead. Logged out traffic,
 * which is nearly all of it, still gets the cache.
 *
 * `editorMaxAge` buys some of the cache back. `latest=true` was meant as an
 * editor's escape hatch, but `authFetch` puts it on *every* request a signed in
 * reader makes (app/composables/auth.ts), so for anyone logged in the hatch is
 * permanently open and none of these handlers is ever cached at all. That cost
 * 111,000 Firestore reads in a 28 hour sample, most of it one person browsing.
 *
 * Set it on a handler where `latest` means "count the drafts too" rather than
 * "show me the row I just wrote": an aggregate over the whole corpus does not
 * visibly move when its author saves one edge, so serving it from a few minutes
 * ago is not the failure the paragraph above describes. Leave it unset - the
 * default - anywhere an editor reads back their own write, which is most
 * places. The editor's answer is cached under its own key either way, because
 * `latest=true` is part of the request URL nitro keys on, so it never collides
 * with the approved-only one the public gets. Only a verified reader gets as
 * far as that key - see `wantsLatest` - so the entry is shared between signed
 * in readers and nobody else, and a handler that answered one of them
 * differently from another could not use it.
 */
export function editorFreshCachedEventHandler<T>(
  handler: EventHandler<EventHandlerRequest, Promise<T>>,
  options: { editorMaxAge?: number } & Record<string, unknown> = {},
) {
  const { editorMaxAge, ...cacheOptions } = options;
  const cachedHandler = authCachedEventHandler(handler, cacheOptions);
  const editorHandler = editorMaxAge
    ? defineCachedEventHandler(handler, {
        swr: true,
        ...cacheOptions,
        maxAge: editorMaxAge,
      })
    : undefined;

  return defineEventHandler(async (event: H3Event) => {
    if (await wantsLatest(event)) {
      // `no-store` either way, and set after the handler has resolved so that
      // the `s-maxage` a cached handler emits does not survive it. The server
      // side cache is ours to drop - every write path clears `nitro:handlers` -
      // and Cloud CDN's copy is not, so an editor's answer must never reach it.
      const result = editorHandler
        ? await editorHandler(event)
        : await handler(event);
      setResponseHeader(event, "Cache-Control", NO_STORE);
      return result;
    }
    if (asksForLatest(event)) {
      return servePublicToLatest(handler, event);
    }
    return cachedHandler(event);
  });
}
