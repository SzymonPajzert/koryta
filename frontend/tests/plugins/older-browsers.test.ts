import { describe, it, expect, afterEach } from "vitest";
import olderBrowsers from "../../app/plugins/older-browsers.client";

const install = () => (olderBrowsers as unknown as () => void)();

const COPYING = ["toSorted", "toReversed", "toSpliced", "with"] as const;

const native = {
  array: COPYING.map((name) => [name, Array.prototype[name]] as const),
  canParse: URL.canParse,
};

function restore() {
  for (const [name, method] of native.array) {
    Object.defineProperty(Array.prototype, name, {
      value: method,
      writable: true,
      configurable: true,
    });
  }
  URL.canParse = native.canParse;
}

/** Runs `check` in a browser that had none of these before the plugin. */
function inAnOlderBrowser<T>(check: () => T): T {
  for (const name of COPYING) Reflect.deleteProperty(Array.prototype, name);
  Reflect.deleteProperty(URL, "canParse");
  install();
  try {
    return check();
  } finally {
    restore();
  }
}

describe("older-browsers plugin", () => {
  afterEach(restore);

  it.each<[string, () => unknown]>([
    ["toSorted, as strings", () => [10, 9, 1, undefined].toSorted()],
    ["toSorted, by a comparison", () => [3, 1, 2].toSorted((a, b) => b - a)],
    ["toReversed", () => [1, 2, 3].toReversed()],
    ["toSpliced, to the end", () => [1, 2, 3].toSpliced(1)],
    ["toSpliced, with replacements", () => [1, 2, 3].toSpliced(-2, 1, 8, 9)],
    ["with", () => [1, 2, 3].with(1, 9)],
    ["with, from the end", () => [1, 2, 3].with(-1, 9)],
    ["canParse, an address", () => URL.canParse("https://example.com/a")],
    ["canParse, a path", () => URL.canParse("/a")],
    ["canParse, a path and its base", () => URL.canParse("/a", "https://b.pl")],
  ])("answers as the browser's own does: %s", (_name, call) => {
    expect(inAnOlderBrowser(call)).toEqual(call());
  });

  it("refuses an index outside the array", () => {
    for (const index of [3, -4]) {
      const call = () => [1, 2, 3].with(index, 9);
      expect(call).toThrow(RangeError);
      expect(() => inAnOlderBrowser(call)).toThrow(RangeError);
    }
  });

  it("leaves the array it copies as it was", () => {
    const list = [3, 1, 2];
    inAnOlderBrowser(() => [
      list.toSorted(),
      list.toReversed(),
      list.toSpliced(0, 1),
      list.with(0, 9),
    ]);
    expect(list).toEqual([3, 1, 2]);
  });

  it("stays out of a for...in over an array", () => {
    const keys = inAnOlderBrowser(() => {
      const seen: string[] = [];
      for (const key in ["a"]) seen.push(key);
      return seen;
    });
    expect(keys).toEqual(["0"]);
  });

  it("leaves what the browser has alone", () => {
    install();
    for (const [name, method] of native.array) {
      expect(Array.prototype[name]).toBe(method);
    }
    expect(URL.canParse).toBe(native.canParse);
  });
});
