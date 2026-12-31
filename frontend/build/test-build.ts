import type { Nitro, NitroConfig } from "nitropack";

/** Leaves out of a build for the emulators what only a deployed one needs,
 * which is about half of its time.
 *
 * - Packages are not traced and copied into `.output`: the server reads them
 *   from node_modules, so `.output` runs only beside those it was built with.
 * - Nothing is prerendered. Only Nuxt Content's two dumps would be, and for
 *   them Nitro bundles the whole server one more time. Its handler answers for
 *   them as well. */
export function leaveOutForTests(nitroConfig: NitroConfig) {
  nitroConfig.externals = { ...nitroConfig.externals, trace: false };
  for (const [route, rule] of Object.entries(nitroConfig.routeRules ?? {})) {
    if (route.startsWith("/__nuxt_content/")) rule.prerender = false;
  }
}

/** Makes the share cards' fonts, for a build that prerenders nothing.
 *
 * nuxt-og-image makes them while a server is bundled, but the public files are
 * copied before ours is. Without the prerendering server to come first, the
 * cards would have no Polish letters. */
export async function makeCardFonts(nitro: Nitro) {
  const fonts = nitro.options.virtual["#og-image/fonts"];
  await (fonts as () => Promise<string>)();
}
