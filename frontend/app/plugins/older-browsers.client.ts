/** Gives an older browser the built-ins our pages call and it lacks: the array
 * methods that copy (Chrome before 110, Safari before 16) and `URL.canParse`
 * (Chrome before 120, Safari before 17). */

/** Adds the methods `target` does not have yet, out of sight of `for...in`. */
function fillIn(target: object, methods: object) {
  for (const [name, value] of Object.entries(methods)) {
    if (name in target) continue;
    Object.defineProperty(target, name, {
      value,
      writable: true,
      configurable: true,
    });
  }
}

const copyingMethods = {
  toSorted(this: unknown[], compare?: (a: unknown, b: unknown) => number) {
    return [...this].sort(compare);
  },
  toReversed(this: unknown[]) {
    return [...this].reverse();
  },
  toSpliced(this: unknown[], ...args: Parameters<unknown[]["splice"]>) {
    const copy = [...this];
    copy.splice(...args);
    return copy;
  },
  with(this: unknown[], index: number, value: unknown) {
    const copy = [...this];
    const at = Math.trunc(index) || 0;
    const place = at < 0 ? copy.length + at : at;
    if (place < 0 || place >= copy.length)
      throw new RangeError("Invalid index");
    copy[place] = value;
    return copy;
  },
};

function canParse(url: string | URL, base?: string | URL) {
  try {
    return !!new URL(url, base);
  } catch {
    return false;
  }
}

export default defineNuxtPlugin({
  name: "older-browsers",
  // Before every other plugin. The router's loads the page that calls these.
  order: -100,
  setup() {
    fillIn(Array.prototype, copyingMethods);
    fillIn(URL, { canParse });
  },
});
