import { describe, it, expect } from "vitest";
import type { NitroConfig } from "nitropack";
import {
  addSitemapPageMiddleware,
  SITEMAP_FILES,
  serveSitemapIndexAtSitemapXml,
  sitemapOptions,
  sitemapSourceUrl,
} from "../../build/sitemap";
import {
  SITEMAP_MAX_PAGES,
  SITEMAP_PAGE_FILES,
  parseSitemapPagePath,
  sitemapPagePath,
  type SitemapPageFile,
} from "../../shared/sitemapPages";
import { SITEMAP_NODE_TYPES } from "../../shared/lastmod";

describe("the child sitemaps", () => {
  const sources = Object.values(SITEMAP_FILES) as string[];

  it("give every page type in the sitemap exactly one file", () => {
    // A type in no file would drop out of every sitemap; a type in two would
    // list each of its pages twice.
    for (const type of SITEMAP_NODE_TYPES) {
      expect(sources.filter((source) => source === type)).toHaveLength(1);
    }
    expect(sources.filter((source) => source === "blog")).toHaveLength(1);
    expect(sources).toHaveLength(SITEMAP_NODE_TYPES.length + 1);
  });

  it("leave the module the static pages' file alone", () => {
    // The page types' files are paged from Postgres by server/sitemap/
    // pageXml.ts; the module would read every url of a file to chunk it.
    const { sitemaps } = sitemapOptions();
    expect(Object.keys(sitemaps)).toEqual(["sitemap-strony"]);
    expect(sitemaps["sitemap-strony"]!.sources).toEqual([
      sitemapSourceUrl("blog"),
    ]);
  });

  it("name each page of a page type's file by one path, read back the same", () => {
    for (const file of Object.keys(SITEMAP_PAGE_FILES)) {
      expect(sitemapPagePath(file as SitemapPageFile, 1)).toBe(`/${file}.xml`);
      for (const page of [1, 2, SITEMAP_MAX_PAGES]) {
        const path = sitemapPagePath(file as SitemapPageFile, page);
        expect(parseSitemapPagePath(path)).toMatchObject({ file, page });
      }
    }
  });

  it("read no path as a page that is not one", () => {
    for (const path of [
      "/sitemap-osoby-1.xml",
      "/sitemap-osoby-02.xml",
      `/sitemap-osoby-${SITEMAP_MAX_PAGES + 1}.xml`,
      "/sitemap-strony.xml",
      "/sitemap-strony-2.xml",
      "/sitemap.xml",
      "/osoby.xml",
    ]) {
      expect(parseSitemapPagePath(path)).toBeNull();
    }
    expect(parseSitemapPagePath("/sitemap-instytucje-12.xml")).toEqual({
      file: "sitemap-instytucje",
      type: "place",
      page: 12,
    });
  });

  it("put the static pages in the blog's file and in no other", () => {
    const { sitemaps } = sitemapOptions();
    const withAppSources = Object.entries(sitemaps)
      .filter(([, sitemap]) => "includeAppSources" in sitemap)
      .map(([name]) => name);
    expect(withAppSources).toEqual(["sitemap-strony"]);
    expect(sitemaps["sitemap-strony"]).toMatchObject({
      includeAppSources: true,
    });
  });

  it("are served from the site root", () => {
    // A sitemap covers only the urls below its own directory unless it was
    // submitted in Search Console.
    expect(sitemapOptions().sitemapsPathPrefix).toBe("/");
  });

  it("have names that are not a page of another file", () => {
    for (const name of Object.keys(SITEMAP_FILES)) {
      expect(name).toMatch(/^sitemap-[a-z]+$/);
    }
  });
});

/** The shape @nuxtjs/sitemap 8 leaves the nitro config in with `sitemaps` set:
 * a handler at /sitemap.xml that redirects, the index at /sitemap_index.xml, a
 * route rule redirecting the one to the other, and the index's path added to
 * robots.txt. */
function moduleConfig(): NitroConfig {
  const robots = {
    groups: [],
    sitemap: ["/sitemap_index.xml"],
  };
  return {
    handlers: [
      {
        route: "/sitemap_index.xml",
        handler: "/sitemap/dist/runtime/server/routes/sitemap_index.xml",
        lazy: true,
        middleware: false,
      },
      {
        route: "/sitemap-osoby.xml",
        handler: "/sitemap/dist/runtime/server/routes/sitemap/[sitemap].xml",
        lazy: true,
        middleware: false,
      },
      {
        route: "/sitemap.xml",
        handler: "/sitemap/dist/runtime/server/routes/sitemap.xml",
      },
    ],
    routeRules: {
      "/": { swr: 3600 },
      "/sitemap.xml": { redirect: "/sitemap_index.xml" },
    },
    runtimeConfig: {
      "nuxt-robots": robots,
      public: { "nuxt-robots": robots },
    },
  } as unknown as NitroConfig;
}

describe("serveSitemapIndexAtSitemapXml", () => {
  it("serves the index at /sitemap.xml instead of redirecting there", () => {
    const config = moduleConfig();

    serveSitemapIndexAtSitemapXml(config);

    const route = (path: string) =>
      config.handlers!.find((handler) => handler?.route === path);
    expect(route("/sitemap.xml")!.handler).toBe(
      route("/sitemap_index.xml")!.handler,
    );
    expect(config.routeRules!["/sitemap.xml"]).not.toHaveProperty("redirect");
    // Nothing else moves.
    expect(route("/sitemap-osoby.xml")!.handler).toContain("[sitemap].xml");
    expect(config.routeRules!["/"]).toEqual({ swr: 3600 });
  });

  it("names /sitemap.xml in robots.txt, once", () => {
    const config = moduleConfig();
    const robots = (config.runtimeConfig as Record<string, unknown>)[
      "nuxt-robots"
    ] as { sitemap: string[] };
    robots.sitemap.push("/sitemap.xml");

    serveSitemapIndexAtSitemapXml(config);

    expect(robots.sitemap).toEqual(["/sitemap.xml"]);
  });

  it("fails the build when the module no longer registers the routes", () => {
    const config = moduleConfig();
    config.handlers = config.handlers!.filter(
      (handler) => handler?.route !== "/sitemap_index.xml",
    );

    expect(() => serveSitemapIndexAtSitemapXml(config)).toThrow(
      /sitemap_index\.xml/,
    );
  });
});

describe("addSitemapPageMiddleware", () => {
  it("runs the sitemap pages after every module's middleware", () => {
    // nuxt-site-config sets up the site's url in a middleware of its own.
    const config: NitroConfig = {
      handlers: [
        { route: "/sitemap.xml", handler: "module-index" },
        { middleware: true, handler: "site-config-init" },
      ],
    };
    addSitemapPageMiddleware(config, "/abs/server/sitemap/pageXml.ts");
    expect(config.handlers!.map((h) => h.handler)).toEqual([
      "module-index",
      "site-config-init",
      "/abs/server/sitemap/pageXml.ts",
    ]);
    expect(config.handlers!.at(-1)).toEqual({
      middleware: true,
      handler: "/abs/server/sitemap/pageXml.ts",
    });
  });
});
