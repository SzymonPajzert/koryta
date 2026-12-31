// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Nitro, NitroConfig } from "nitropack";

// nuxt.config.ts calls this as the global Nuxt gives it.
vi.hoisted(() => {
  Object.assign(globalThis, { defineNuxtConfig: (config: unknown) => config });
});

// Its own test covers it, and it throws on a config without its handlers.
vi.mock("../../build/sitemap", async (original) => ({
  ...(await original<typeof import("../../build/sitemap")>()),
  serveSitemapIndexAtSitemapXml: () => {},
}));

const DUMP = "/__nuxt_content/blog/sql_dump.txt";

type Config = {
  nitro: NitroConfig;
  hooks: {
    "nitro:config": (config: NitroConfig) => void;
    "nitro:build:before": (nitro: Nitro) => Promise<void>;
  };
};

/** nuxt.config.ts as a build with this `USE_EMULATORS` reads it. */
async function configFor(useEmulators: "true" | "") {
  vi.resetModules();
  // Vitest's own mark makes every config a local one.
  vi.stubEnv("VITEST", "");
  vi.stubEnv("NODE_ENV", "production");
  vi.stubEnv("USE_EMULATORS", useEmulators);
  const { default: config } = await vi.importActual<{ default: Config }>(
    "../../nuxt.config",
  );
  return config;
}

/** What the hooks make of a build: its Nitro config, and whether it made the
 * share cards' fonts itself. */
async function built(useEmulators: "true" | "", dev = false) {
  const { nitro, hooks } = await configFor(useEmulators);
  const config = {
    dev,
    routeRules: { [DUMP]: { prerender: true }, "/": { swr: 3600 } },
  } as NitroConfig;
  hooks["nitro:config"](config);

  const makeFonts = vi.fn().mockResolvedValue("");
  await hooks["nitro:build:before"]({
    options: { dev, virtual: { "#og-image/fonts": makeFonts } },
  } as unknown as Nitro);

  return { nitro, config, madeFonts: makeFonts.mock.calls.length > 0 };
}

beforeEach(() => {
  vi.spyOn(console, "log").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("a build for the emulators", () => {
  it("copies no packages and prerenders nothing", async () => {
    const { nitro, config } = await built("true");
    expect(config.externals?.trace).toBe(false);
    expect(config.routeRules?.[DUMP]?.prerender).toBe(false);
    expect(config.routeRules?.["/"]).toEqual({ swr: 3600 });
    expect(nitro.compressPublicAssets).toEqual({ gzip: true, brotli: false });
  });

  // The prerendering server would have made them.
  it("makes the share cards' fonts itself", async () => {
    expect((await built("true")).madeFonts).toBe(true);
  });
});

describe("a deployed build", () => {
  it("leaves nothing out", async () => {
    const { nitro, config, madeFonts } = await built("");
    expect(config.externals?.trace).toBeUndefined();
    expect(config.routeRules?.[DUMP]?.prerender).toBe(true);
    expect(nitro.compressPublicAssets).toEqual({ gzip: true, brotli: true });
    expect(madeFonts).toBe(false);
  });
});

describe("the dev server", () => {
  it("is left as it was", async () => {
    const { config, madeFonts } = await built("true", true);
    expect(config.externals?.trace).toBeUndefined();
    expect(madeFonts).toBe(false);
  });
});
