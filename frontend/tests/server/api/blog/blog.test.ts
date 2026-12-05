import { describe, it, expect, vi, beforeEach } from "vitest";
import { useRuntimeConfig } from "#app";
import listHandler from "../../../../server/api/blog/index.get";
import postHandler from "../../../../server/api/blog/[slug].get";

type Event = { context: { params: { slug?: string } } };
type CacheOptions = {
  name?: string;
  maxAge?: number;
  swr?: boolean;
  getKey?: (event: unknown) => string;
  shouldBypassCache?: (event: unknown) => boolean;
};
type Doc = Record<string, unknown>;
type PostNodeDoc = Doc & { blog: { slug: string; date: string } };

const { stored, queried, nodes, nodeReads, cacheOptions, logger } = vi.hoisted(
  () => {
    const globals = globalThis as Record<string, unknown>;
    const cacheOptions = new Map<unknown, CacheOptions>();
    // The handlers are wrapped in nitro's cache; here they run straight
    // through, and the options each was cached with are kept to look at.
    globals.defineCachedEventHandler = (fn: unknown, options: CacheOptions) => {
      cacheOptions.set(fn, options);
      return fn;
    };
    globals.createError = (error: object) => Object.assign(new Error(), error);
    globals.getRouterParam = (event: Event, name: "slug") =>
      event.context.params[name];
    return {
      stored: [] as Doc[],
      queried: [] as string[],
      nodes: new Map<string, PostNodeDoc>(),
      nodeReads: { fail: false, count: 0 },
      cacheOptions,
      logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    };
  },
);

// The collection as Nuxt Content would answer it, without its database.
vi.mock("@nuxt/content/server", () => ({
  queryCollection: () => ({
    all: async () => stored,
    path: (path: string) => {
      queried.push(path);
      return { first: async () => stored.find((p) => p.path === path) ?? null };
    },
  }),
}));

// `nodes`, as the post node reads query it.
vi.mock("firebase-admin/firestore", () => {
  const snapshot = (entries: [string, Doc][]) => {
    nodeReads.count++;
    if (nodeReads.fail) throw new Error("UNAVAILABLE");
    return { docs: entries.map(([id, data]) => ({ id, data: () => data })) };
  };
  const db = {
    collection: (name: string) => {
      if (name !== "nodes") throw new Error(`read of ${name}`);
      return {
        orderBy: () => ({
          select: () => ({
            get: async () =>
              snapshot(
                [...nodes.entries()]
                  .sort(([, a], [, b]) =>
                    b.blog.date.localeCompare(a.blog.date),
                  )
                  .map(([id, { content: _content, ...rest }]) => [id, rest]),
              ),
          }),
        }),
        where: (_field: string, _op: string, slug: string) => ({
          limit: () => ({
            get: async () =>
              snapshot(
                [...nodes.entries()].filter(([, d]) => d.blog.slug === slug),
              ),
          }),
        }),
      };
    },
  };
  return { getFirestore: () => db };
});

vi.mock("firebase-admin/app", () => ({ getApp: () => ({}) }));
vi.mock("firebase-functions/logger", () => ({ logger }));

const post = (slug: string, extra: Record<string, unknown> = {}) => ({
  path: `/blog/${slug}`,
  title: `Wpis ${slug}`,
  description: "Opis.",
  date: "2026-10-11",
  authors: ["Autor"],
  draft: false,
  body: { type: "minimark", value: [["p", {}, "Tekst wpisu."]] },
  ...extra,
});

/** A post written on the site: an article node with a `blog` map. */
const postNode = (
  slug: string,
  extra: Record<string, unknown> = {},
  blog: Record<string, unknown> = {},
) => ({
  type: "article",
  name: `Wpis z bazy ${slug}`,
  sourceURL: `https://koryta.pl/blog/${slug}`,
  content: "Tekst **z bazy**.\n",
  published: true,
  blog: {
    slug,
    description: "Opis z bazy.",
    date: "2026-12-05",
    authors: ["Zespół Koryta.pl"],
    ...blog,
  },
  ...extra,
});

const request = (slug: string) => ({ context: { params: { slug } } }) as never;
/** The list handler reads nothing off its event. */
const listEvent = {} as never;
const listed = async () => (await listHandler(listEvent)).map((p) => p.slug);

/** Whether this is a local build, in the runtime config the handlers read:
 * Nitro's in the site, the Nuxt app's here. */
function local(isLocal: boolean) {
  (useRuntimeConfig().public as Record<string, unknown>).isLocal = isLocal;
}

beforeEach(() => {
  vi.clearAllMocks();
  stored.length = 0;
  queried.length = 0;
  nodes.clear();
  nodeReads.fail = false;
  nodeReads.count = 0;
  local(false);
});

describe("GET /api/blog", () => {
  it("lists posts newest first, without their bodies", async () => {
    stored.push(
      post("starszy", { date: "2026-09-01" }),
      post("nowszy", { date: "2026-10-01" }),
    );
    const posts = await listHandler(listEvent);
    expect(posts.map((p) => p.slug)).toEqual(["nowszy", "starszy"]);
    expect(posts[0]).not.toHaveProperty("body");
    expect(posts[0]).toMatchObject({ readingMinutes: 1, draft: false });
  });

  it("keeps drafts to local builds", async () => {
    stored.push(post("gotowy"), post("szkic", { draft: true }));
    expect(await listed()).toEqual(["gotowy"]);
    local(true);
    expect(await listed()).toContain("szkic");
  });

  it("lists the files and the published post nodes together, newest first", async () => {
    stored.push(
      post("plik-stary", { date: "2026-09-01" }),
      post("plik-nowy", { date: "2026-12-10" }),
    );
    nodes.set("p1", postNode("z-bazy", {}, { readingMinutes: 3 }));

    const posts = await listHandler(listEvent);

    expect(posts.map((p) => p.slug)).toEqual([
      "plik-nowy",
      "z-bazy",
      "plik-stary",
    ]);
    expect(posts[1]).toEqual({
      slug: "z-bazy",
      path: "/blog/z-bazy",
      title: "Wpis z bazy z-bazy",
      description: "Opis z bazy.",
      date: "2026-12-05",
      authors: ["Zespół Koryta.pl"],
      tags: undefined,
      image: undefined,
      draft: false,
      readingMinutes: 3,
    });
  });

  it("never lists a post node in draft, not even in a local build", async () => {
    nodes.set("p1", postNode("szkic-z-bazy", { published: false }));
    expect(await listed()).toEqual([]);
    local(true);
    expect(await listed()).toEqual([]);
  });

  it("keeps a slug a file holds for the file", async () => {
    stored.push(post("wspolny"));
    nodes.set("p1", postNode("wspolny"));

    const posts = await listHandler(listEvent);

    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ slug: "wspolny", title: "Wpis wspolny" });
    expect(logger.warn).toHaveBeenCalledWith(
      "[blog] slug held by a file and a post node",
      { shadowed: ["wspolny"] },
    );
  });

  it("lists a post node under the slug of a file production does not serve", async () => {
    stored.push(post("wspolny", { draft: true }));
    nodes.set("p1", postNode("wspolny"));

    expect(await listHandler(listEvent)).toEqual([
      expect.objectContaining({
        slug: "wspolny",
        title: "Wpis z bazy wspolny",
      }),
    ]);
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it("fails rather than answer without the post nodes", async () => {
    stored.push(post("plik"));
    nodeReads.fail = true;
    await expect(listHandler(listEvent)).rejects.toThrow("UNAVAILABLE");
  });
});

describe("GET /api/blog/[slug]", () => {
  it("serves a post with its body", async () => {
    stored.push(post("radni"));
    const served = await postHandler(request("radni"));
    expect(served).toMatchObject({ slug: "radni", title: "Wpis radni" });
    expect(served.body.value).toEqual([["p", {}, "Tekst wpisu."]]);
    expect(nodeReads.count).toBe(0);
  });

  it("answers a draft in production as it answers a missing post", async () => {
    stored.push(post("szkic", { draft: true }));
    await expect(postHandler(request("szkic"))).rejects.toMatchObject({
      statusCode: 404,
    });
    await expect(postHandler(request("nie-ma"))).rejects.toMatchObject({
      statusCode: 404,
    });
    local(true);
    await expect(postHandler(request("szkic"))).resolves.toMatchObject({
      draft: true,
    });
  });

  it("does not query for a slug no file could be named", async () => {
    await expect(postHandler(request("../content"))).rejects.toMatchObject({
      statusCode: 404,
    });
    expect(queried).toEqual([]);
    expect(nodeReads.count).toBe(0);
  });

  it("serves a published post node, its body parsed from its content", async () => {
    nodes.set("p1", postNode("z-bazy"));

    const served = await postHandler(request("z-bazy"));

    expect(served).toMatchObject({
      slug: "z-bazy",
      title: "Wpis z bazy z-bazy",
      draft: false,
      readingMinutes: null,
    });
    expect(served.body).toEqual({
      type: "minimark",
      value: [["p", {}, "Tekst ", ["strong", {}, "z bazy"], "."]],
    });
  });

  it("never serves a post node in draft, not even in a local build", async () => {
    nodes.set("p1", postNode("szkic-z-bazy", { published: false }));
    await expect(postHandler(request("szkic-z-bazy"))).rejects.toMatchObject({
      statusCode: 404,
    });
    local(true);
    await expect(postHandler(request("szkic-z-bazy"))).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it("serves the file where a file and a post node hold the slug", async () => {
    stored.push(post("wspolny"));
    nodes.set("p1", postNode("wspolny"));

    expect(await postHandler(request("wspolny"))).toMatchObject({
      title: "Wpis wspolny",
    });
    expect(nodeReads.count).toBe(0);
  });

  it("serves the post node where production does not serve the file", async () => {
    stored.push(post("wspolny", { draft: true }));
    nodes.set("p1", postNode("wspolny"));

    expect(await postHandler(request("wspolny"))).toMatchObject({
      title: "Wpis z bazy wspolny",
    });
  });
});

describe("caching", () => {
  const list = () => cacheOptions.get(listHandler)!;
  const one = () => cacheOptions.get(postHandler)!;

  it("keeps the list under one key and a post under its slug, for five minutes", () => {
    expect(list()).toMatchObject({ name: "blog", maxAge: 300 });
    expect(one()).toMatchObject({ name: "blog", maxAge: 300 });
    expect(list().getKey!({})).toBe("list");
    // Nitro drops `-` from a key: `post_poslowie-za` is another slug's
    // `post_poslowieza`.
    expect(one().getKey!(request("poslowie-za"))).toBe("post_poslowie_za");
    // Left to nitro's url key: answered 404 before any read.
    expect(one().getKey!(request("../content"))).toBe("");
  });

  it("serves the old list while it refreshes, but lets an unpublished post 404", () => {
    expect(list().swr).toBe(true);
    // Under swr a refresh that 404s keeps the old answer; Nitro's default is
    // swr, so the post must say false.
    expect(one().swr).toBe(false);
  });

  it("is bypassed in a local build", () => {
    expect(list().shouldBypassCache!({})).toBe(false);
    expect(one().shouldBypassCache!(request("radni"))).toBe(false);
    local(true);
    expect(list().shouldBypassCache!({})).toBe(true);
    expect(one().shouldBypassCache!(request("radni"))).toBe(true);
  });
});
