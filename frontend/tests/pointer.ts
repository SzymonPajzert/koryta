import type { DOMWrapper } from "@vue/test-utils";
import { vi } from "vitest";

/** A device whose pointer can hover (a mouse) or cannot (a finger), as
 * `(hover: hover)` tells. Undone by `vi.unstubAllGlobals()`. */
export function stubPointer({ hovers }: { hovers: boolean }) {
  vi.stubGlobal("matchMedia", (query: string) => ({
    matches: hovers && query === "(hover: hover)",
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
}

/** What a browser sends for a tap, in its order: the stand-in hover first and
 * the click right behind it. */
export async function tap(target: DOMWrapper<Element>) {
  await target.trigger("mouseenter");
  await target.trigger("click");
}

/** The words of the tooltips that are open. A closed one can be in the page
 * as well, hidden. */
export function openTooltips() {
  return [...document.querySelectorAll(".v-tooltip.v-overlay--active")].map(
    (tooltip) => tooltip.textContent.trim(),
  );
}
