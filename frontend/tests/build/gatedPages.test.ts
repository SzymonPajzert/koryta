// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it, vi } from "vitest";
import nuxtConfig from "../../nuxt.config";

// nuxt.config.ts calls this as the global Nuxt gives it.
vi.hoisted(() => {
  Object.assign(globalThis, { defineNuxtConfig: (config: unknown) => config });
});

const { robots, routeRules } = nuxtConfig as unknown as {
  robots: { disallow: string[] };
  routeRules: Record<string, { robots?: unknown }>;
};

const pagesDir = fileURLToPath(new URL("../../app/pages/", import.meta.url));

/** The middleware that sends a reader who is not signed in to /login. */
const LOGIN =
  /definePageMeta\(\{[^}]*middleware: \[?"(auth|admin|owner|datascience)"/;

/** The pages behind it, as paths: `ekstrakcje/index.vue` is /ekstrakcje. */
const gated = readdirSync(pagesDir, { recursive: true, encoding: "utf8" })
  .filter((file) => file.endsWith(".vue"))
  .filter((file) => LOGIN.test(readFileSync(pagesDir + file, "utf8")))
  .map((file) => `/${file}`.replace(/(\/index)?\.vue$/, ""))
  .sort();

describe("a page behind the login", () => {
  it("is found", () => {
    expect(gated).toEqual(
      expect.arrayContaining(["/qa", "/ekstrakcje", "/admin/zadania"]),
    );
  });

  it.each(gated)("%s stays out of search engines", (path) => {
    // Indexed, it is a result that opens /login - and the sitemap lists it.
    const kept =
      routeRules[path]?.robots === false ||
      robots.disallow.some((prefix) => path.startsWith(prefix));
    expect(
      kept,
      `give ${path} \`robots: false\` in nuxt.config.ts routeRules`,
    ).toBe(true);
  });
});
