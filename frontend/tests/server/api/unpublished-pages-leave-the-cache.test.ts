// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, it, expect, vi } from "vitest";

/** A cached route that can start answering 404 after a write keeps no swr.
 *
 * Nitro keeps an entry whose refresh throws, and swr answers it again, with
 * its `s-maxage` for Cloud CDN, on every instance that held it: a page
 * unpublished or removed stayed up there until the instance restarted. So
 * every cached route that throws a 404 or a 410 is named here, and the scan
 * fails on one that is not.
 */

/** The options each cache was made with, in order. Hoisted, because the
 * routes call the nitro globals as they load. */
const caches = vi.hoisted(() => {
  const caches: Record<string, unknown>[] = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineEventHandler = (fn: any) => fn;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedEventHandler = (fn: any, options: any) => {
    caches.push(options);
    return fn;
  };
  // server/utils/fetch.ts wraps one at load.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineCachedFunction = (fn: any) => fn;
  return caches;
});

// The blog's routes load it, and part of it resolves only inside Nitro.
vi.mock("@nuxt/content/server", () => ({ queryCollection: vi.fn() }));

/** The routes whose answer can turn into a 404, and how to load each. */
const MAY_GO: Record<string, () => Promise<unknown>> = {
  "api/nodes/[id].get.ts": () => import("../../../server/api/nodes/[id].get"),
  "api/nodes/[id]/region.get.ts": () =>
    import("../../../server/api/nodes/[id]/region.get"),
  "api/nodes/[id]/teaser.get.ts": () =>
    import("../../../server/api/nodes/[id]/teaser.get"),
  "api/nodes/[id]/declarations.get.ts": () =>
    import("../../../server/api/nodes/[id]/declarations.get"),
  "api/topics/[id].get.ts": () => import("../../../server/api/topics/[id].get"),
  "api/blog/[slug].get.ts": () => import("../../../server/api/blog/[slug].get"),
  "api/blog/[slug]/group.get.ts": () =>
    import("../../../server/api/blog/[slug]/group.get"),
};

/** The cached routes whose 404 never follows a 200 for the same url. */
const NEVER_AFTER_A_200: Record<string, string> = {
  "api/_sitemap-urls/[source].ts": "a source the build has no list for",
  "api/extractions/[id].get.ts":
    "signed-in readers only, whose answers no cache keeps",
  "api/graph/article/[id].get.ts":
    "a blog post, which is one from the day it is written",
};

const SERVER = fileURLToPath(new URL("../../../server", import.meta.url));

function* sourceFiles(dir: string): Generator<string> {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) yield* sourceFiles(path);
    else if (path.endsWith(".ts")) yield path;
  }
}

const CACHED =
  /\b(?:authCachedEventHandler|editorFreshCachedEventHandler|readerAwareCachedEventHandler|defineCachedEventHandler)\(/;
const GONE = /statusCode:\s*(?:404|410)\b/;

describe("cached routes that can answer 404", () => {
  it("are all named here", () => {
    const found = [...sourceFiles(SERVER)]
      .filter((path) => {
        const text = readFileSync(path, "utf8");
        return CACHED.test(text) && GONE.test(text);
      })
      .map((path) => relative(SERVER, path))
      .sort();
    expect(found).toEqual(
      [...Object.keys(MAY_GO), ...Object.keys(NEVER_AFTER_A_200)].sort(),
    );
  });

  it.each(Object.entries(MAY_GO))("%s keeps no swr", async (_path, load) => {
    const from = caches.length;
    await load();
    const made = caches.slice(from);
    expect(made.length).toBeGreaterThan(0);
    for (const options of made) expect(options.swr).toBe(false);
  });
});
