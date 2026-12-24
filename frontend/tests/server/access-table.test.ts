// @vitest-environment node
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  CALLABLES,
  COLLECTIONS,
  OPS_COLLECTIONS,
  PAST_THE_API,
  ROUTES,
} from "../rules/access/table";

/** The table of who reads what (tests/rules/access/table.ts) has a row for
 * everything there is to read or call.
 *
 * What each row says is checked against the emulators, by `npm run test:rules`.
 * This is that a new route, collection or function has a row at all. */

const root = fileURLToPath(new URL("../..", import.meta.url));

const filesIn = (folder: string) =>
  readdirSync(`${root}${folder}`, { recursive: true, encoding: "utf8" })
    .filter(
      (file) =>
        /\.([cm]?[jt]s|vue)$/.test(file) && !file.includes("node_modules"),
    )
    .map((file) => ({
      file,
      text: readFileSync(`${root}${folder}/${file}`, "utf8"),
    }));

const sources = ["server", "shared", "app", "functions/src"].flatMap(filesIn);

/** Fails on whatever has no row. */
const expectRows = (names: Iterable<string>, table: object) =>
  expect(
    [...new Set(names)].filter((name) => !(name in table)).sort(),
    "with no row in tests/rules/access/table.ts, to say which reader it is for",
  ).toEqual([]);

/** The collections the code names: in quotes, or by a constant. */
function collectionsNamed() {
  const constants = new Map<string, string>();
  for (const { file, text } of sources) {
    for (const [, name, value] of text.matchAll(
      /\bconst ([A-Z_]+) = "(\w+)";/g,
    )) {
      constants.set(`${file} ${name}`, value!).set(name!, value!);
    }
  }
  return sources.flatMap(({ file, text }) =>
    [
      ...text.matchAll(
        /\b(?:collection\(\s*(?:\w+,\s*)?|doc\(\s*\w+,\s*)(?:"([a-z]\w*)"|([A-Z_]+))\s*[,)]/g,
      ),
    ].map(
      ([, quoted, name]) =>
        quoted ??
        constants.get(`${file} ${name}`) ??
        constants.get(name!) ??
        name!,
    ),
  );
}

describe("the table of who reads what", () => {
  it("has a row for every route, and for no route that is gone", () => {
    const routes = filesIn("server/api").map(({ file }) => file);
    expect(routes.length).toBeGreaterThan(100);
    expectRows(routes, ROUTES);
    expect(Object.keys(ROUTES).filter((r) => !routes.includes(r))).toEqual([]);
  });

  it("has a row for whatever else of the server answers a browser", () => {
    const answers = filesIn("server")
      .map(({ file }) => file)
      .filter((file) => !/^(api|plugins|utils)\//.test(file));
    expectRows(answers, PAST_THE_API);
  });

  it("has a row for every collection the rules match or the code names", () => {
    const rules = readFileSync(`${root}../firestore.rules`, "utf8");
    const matched = [...rules.matchAll(/match \/(\w+)\/\{/g)]
      .map(([, name]) => name!)
      .filter((name) => name !== "databases");
    expect(matched.length).toBeGreaterThan(20);
    const table = { ...COLLECTIONS, ...OPS_COLLECTIONS };
    expectRows(matched, table);
    expectRows(collectionsNamed(), table);
  });

  it("has a row for every function a browser can call", () => {
    const callable = filesIn("functions/src").flatMap(({ text }) =>
      [
        ...text.matchAll(
          /export const (\w+) =\s*[\w.]*\bon(?:Call|Request)\b/g,
        ),
      ].map(([, name]) => name!),
    );
    expect(callable).toContain("getPageMeta");
    expectRows(callable, CALLABLES);
  });
});
