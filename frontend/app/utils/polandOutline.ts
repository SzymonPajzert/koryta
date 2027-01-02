import outline from "~/assets/poland.js?url";
import codes from "~/assets/powiat_codes.json";

/** Poland as the home map draws it, from one file (scripts/map/outline.ts).
 *
 * The shapes are 290 kB and were more than half of the home page's html, and
 * came with its scripts once more. In a file named after its content a browser
 * fetches them once and keeps them, and the page only says which shape goes
 * where: `<use :href="powiatOutline(teryt)" fill="…">`. */

/** The codes of the 380 powiaty, in the order they are drawn. */
export const POWIAT_CODES: readonly string[] = codes;

export const powiatOutline = (teryt: string) => `#powiat-${teryt}`;

/** The borders of the sixteen województwa, in one shape. */
export const WOJEWODZTWA_OUTLINE = "#wojewodztwa";

/** Puts the shapes into the page, for the head of a page with the map.
 *
 * A script, and ahead of the page's own: an svg that `<use>` points into would
 * do without one, but a browser takes it for a picture and fetches it after
 * every script. On a slow phone the map came 7 seconds later.
 *
 * `module` and `crossorigin`, as in the modulepreload that Nuxt adds for the
 * file by itself: one request serves both. */
export const OUTLINE_SCRIPT = {
  key: "poland",
  src: outline,
  type: "module",
  async: true,
  crossorigin: "",
  fetchpriority: "high",
} as const;

// Every page fetches the home page's scripts ahead (`preloadHome` in
// layouts/default.vue). This runs then and brings the shapes with them, so a
// reader who goes home finds the map drawn.
if (import.meta.client) {
  const ahead = document.createElement("link");
  ahead.rel = "modulepreload";
  ahead.crossOrigin = "";
  ahead.href = outline;
  document.head.append(ahead);
}
