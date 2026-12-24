import * as h3 from "h3";
import {
  createApp,
  createEvent,
  createRouter,
  defineEventHandler,
  toWebHandler,
  type EventHandler,
  type H3Event,
} from "h3";

/** The site's API without the site: every file of server/api at its address, on
 * h3 as Nitro mounts it, against the emulators.
 *
 * Nitro's imports are globals here, and its cache is stood in for by one that
 * keeps what matters to who reads what: an answer is kept under its address and
 * handed to whoever asks for it next, and the handler behind it is not shown
 * the headers of the request, so it cannot tell a reader by their token.
 */
const FILES = import.meta.glob<{ default?: EventHandler }>(
  "../../../server/api/**/*.ts",
);
const UTILS = import.meta.glob<Record<string, unknown>>(
  "../../../server/utils/*.ts",
);
const API = "../../../server/api/";

/** The route files, as the table names them. */
export const routeFiles = Object.keys(FILES)
  .map((path) => path.slice(API.length))
  .sort();

/** The answers kept, by the key Nitro gives each: caches of one name share
 * theirs. */
const kept = new Map<string, unknown>();

/** Empties every cache, as a write that clears them does. */
export const forgetAnswers = () => kept.clear();

type CacheOptions = {
  name?: string;
  getKey?: (...args: unknown[]) => unknown;
  shouldBypassCache?: (...args: unknown[]) => unknown;
};

function keeping<T>(
  group: string,
  { name = "_", getKey, shouldBypassCache }: CacheOptions,
  keyOf: (...args: never[]) => string,
  compute: (...args: never[]) => Promise<T> | T,
) {
  return async (...args: never[]): Promise<T> => {
    if (await shouldBypassCache?.(...args)) return compute(...args);
    const key = [group, name, (await getKey?.(...args)) || keyOf(...args)];
    const under = key.join(":");
    if (!kept.has(under)) kept.set(under, await compute(...args));
    return structuredClone(kept.get(under)) as T;
  };
}

/** The event a cached handler is run with. */
function withoutHeaders(event: H3Event): H3Event {
  const request = new Proxy(event.node.req, {
    get: (target, key) =>
      key === "headers" ? {} : Reflect.get(target, key, target),
  });
  const copy = createEvent(request, event.node.res);
  copy.context = event.context;
  copy.$fetch = event.$fetch;
  return copy;
}

const nitro = {
  defineCachedFunction: (
    fn: (...args: never[]) => unknown,
    options: CacheOptions = {},
  ) =>
    keeping(
      "functions",
      { name: fn.name || undefined, ...options },
      (...args) => JSON.stringify(args),
      fn,
    ),
  defineCachedEventHandler: (
    handler: EventHandler,
    options: CacheOptions = {},
  ) =>
    defineEventHandler(
      keeping(
        "handlers",
        options,
        (event: H3Event) => event.path,
        (event: H3Event) => handler(withoutHeaders(event)),
      ) as EventHandler,
    ),
  useStorage: () => ({
    clear: async () => {},
    getKeys: async () => [],
    removeItem: async () => {},
  }),
  // Nothing here starts a machine, an extraction or a build's local drafts.
  useRuntimeConfig: () => ({
    declarationsDailyPublishLimit: 0,
    extractorDispatch: "off",
    jobRunnerDispatch: "off",
    public: {
      isLocal: false,
      newsletterSignupOpen: true,
      siteUrl: "https://koryta.pl",
    },
  }),
};

export type Answer = { status: number; text: string };

/** Asks an address below /api/. */
export type Ask = (
  path: string,
  options?: { method?: string; headers?: HeadersInit; body?: unknown },
) => Promise<Answer>;

export async function openSite(): Promise<Ask> {
  Object.assign(globalThis, h3, nitro);
  for (const load of Object.values(UTILS)) {
    // One that only the site's build can load is left out. A route here that
    // asks for it answers 500, which is in no row.
    Object.assign(globalThis, await load().catch(() => ({})));
  }

  const router = createRouter();
  for (const [path, load] of Object.entries(FILES)) {
    const [, name, method] = /^(.*?)(?:\.(get|post))?\.ts$/.exec(
      path.slice(API.length),
    )!;
    const address = name!.replace(/\[(\w+)\]/g, ":$1").replace(/\/index$/, "");
    const handler = (await load()).default;
    if (handler) {
      router.add(`/api/${address}`, handler, method as "get" | undefined);
    }
  }

  const app = createApp({
    onRequest: (event) => {
      event.$fetch = $fetch as typeof event.$fetch;
    },
  });
  app.use(router);
  const handle = toWebHandler(app);

  const ask: Ask = async (path, { method = "GET", headers, body } = {}) => {
    const response = await handle(
      new Request(`http://site.test/api/${path}`, {
        method,
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "a browser",
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: "manual",
      }),
    );
    return { status: response.status, text: await response.text() };
  };
  // What a route asks another one for, always as nobody.
  const $fetch = async (path: string) =>
    JSON.parse((await ask(path.replace(/^\/api\//, ""))).text);
  Object.assign(globalThis, { $fetch });
  return ask;
}
