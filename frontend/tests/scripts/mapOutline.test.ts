import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  CODES_FILE,
  OUTLINE_FILE,
  renderCodes,
  renderOutline,
} from "../../scripts/map/outline";
import {
  POWIAT_CODES,
  powiatOutline,
  WOJEWODZTWA_OUTLINE,
} from "../../app/utils/polandOutline";

const script = readFileSync(OUTLINE_FILE, "utf8");

describe("the outline of Poland", () => {
  afterEach(() => document.getElementById("poland")?.remove());

  it("is what `npm run map:outline` writes", () => {
    expect(script).toBe(renderOutline());
    expect(readFileSync(CODES_FILE, "utf8")).toBe(renderCodes());
  });

  it("puts every shape the map points at into the page, out of sight", () => {
    new Function(script)();

    const pointedAt = [
      ...POWIAT_CODES.map((teryt) => powiatOutline(teryt)),
      WOJEWODZTWA_OUTLINE,
    ];
    expect(pointedAt).toHaveLength(381);
    expect(pointedAt.filter((id) => !document.querySelector(id))).toEqual([]);
    expect(document.getElementById("poland")?.hidden).toBe(true);
  });

  it("does so once, however often the reader comes back to the map", () => {
    new Function(script)();
    new Function(script)();

    expect(document.querySelectorAll("#poland")).toHaveLength(1);
    expect(document.querySelectorAll("#powiat-1261")).toHaveLength(1);
  });
});
