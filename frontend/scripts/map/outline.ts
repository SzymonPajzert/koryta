/** Writes the outline of Poland the home map draws from
 * (app/utils/polandOutline.ts): a script that puts a shape for every powiat and
 * the lines of the województwa into the page, and the powiaty's codes.
 *
 *   npm run map:outline
 *
 * Out of app/assets/poland_powiaty.json and poland_voivodeships.json, which
 * hold the same shapes for code that needs them one by one. */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ASSETS = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../app/assets",
);
export const OUTLINE_FILE = join(ASSETS, "poland.js");
export const CODES_FILE = join(ASSETS, "powiat_codes.json");

type Shape = { teryt: string; d: string };

const shapes = (file: string): Shape[] =>
  JSON.parse(readFileSync(join(ASSETS, file), "utf8"));

/** `vector-effect` stands here and not on the map: a `<use>` hands its colours
 * down to the shape, but not this. */
const shape = ({ d }: Shape, id = "") =>
  `<path${id} d="${d}" vector-effect="non-scaling-stroke"/>`;

export function renderOutline(): string {
  const svg = [
    "<svg><defs>",
    ...shapes("poland_powiaty.json").map((powiat) =>
      shape(powiat, ` id="powiat-${powiat.teryt}"`),
    ),
    '<g id="wojewodztwa">',
    ...shapes("poland_voivodeships.json").map((line) => shape(line)),
    "</g></defs></svg>",
  ].join("\n");
  // Under <html>, as <body> may not have begun where this runs.
  return `// Written by \`npm run map:outline\` (scripts/map/outline.ts).
(function () {
  if (document.getElementById("poland")) return;
  const shapes = document.createElement("div");
  shapes.id = "poland";
  shapes.hidden = true;
  shapes.innerHTML = \`${svg}\`;
  document.documentElement.append(shapes);
})();
`;
}

export const renderCodes = (): string =>
  `${JSON.stringify(
    shapes("poland_powiaty.json").map(({ teryt }) => teryt),
    null,
    2,
  )}\n`;

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(OUTLINE_FILE, renderOutline());
  writeFileSync(CODES_FILE, renderCodes());
  console.log("app/assets/poland.js and powiat_codes.json written");
}
