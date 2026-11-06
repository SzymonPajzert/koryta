import { afterEach, describe, it, expect, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";
import { createVuetify } from "vuetify";
import * as components from "vuetify/components";
import * as directives from "vuetify/directives";
import InfoBubble from "../../app/components/InfoBubble.vue";

// Plain mount rather than `mountSuspended`: the bubble touches no Nuxt
// composable, so there is nothing here that needs an app around it.
const vuetify = createVuetify({ components, directives });

let mounted: VueWrapper | undefined;

const mountBubble = (label = "Sprawdzanie osób", text = "Wyjaśnienie.") => {
  mounted = mount(InfoBubble, {
    global: { plugins: [vuetify] },
    props: { label },
    slots: { default: text },
  });
  return mounted;
};

/** A device whose pointer can hover or cannot, as `(hover: hover)` tells. */
function withPointer({ hovers }: { hovers: boolean }) {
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

/** The bubble is in the page, hidden, from the start (`eager`), so its text
 * says nothing: open is the overlay's own state. */
const isOpen = () =>
  document.querySelector(".v-tooltip.v-overlay--active") !== null;

/** What a browser fires for a tap, in the order it does: the stand-in hover
 * comes first and the click right behind it. */
async function tap(wrapper: VueWrapper) {
  const icon = wrapper.get("[data-testid='section-info']");
  await icon.trigger("mouseenter");
  await icon.trigger("click");
}

/** The „(i)” that both entity sections and the help page hang their optional
 * half of an explanation on. It moved out of `PageSection` so the help page
 * could use it without a second hand-written copy, and these pin the details
 * that are easy to lose in a move: a phone has no hover, and a reader on a
 * keyboard has no pointer. */
describe("InfoBubble", () => {
  afterEach(() => {
    mounted?.unmount();
    vi.unstubAllGlobals();
  });

  it("is reachable by keyboard and says what it explains", () => {
    const icon = mountBubble().get("[data-testid='section-info']");

    expect(icon.attributes("role")).toBe("button");
    expect(icon.attributes("tabindex")).toBe("0");
    expect(icon.attributes("aria-label")).toBe("Co to jest: Sprawdzanie osób");
  });

  it("stays open after a tap, which fires the hover before the click", async () => {
    withPointer({ hovers: false });
    const wrapper = mountBubble(
      "Wesprzyj finansowo",
      "Nikt tu nie bierze pensji.",
    );
    await nextTick();

    // Nothing but the icon until it is asked for - that is the whole point of
    // hiding the sentence rather than printing it under the heading.
    expect(wrapper.text()).toBe("");
    expect(isOpen()).toBe(false);

    await tap(wrapper);

    expect(isOpen()).toBe(true);
  });

  it("closes on the next tap", async () => {
    withPointer({ hovers: false });
    const wrapper = mountBubble();
    await nextTick();

    await tap(wrapper);
    await tap(wrapper);

    expect(isOpen()).toBe(false);
  });

  it("opens on hover, and a click on it leaves it open", async () => {
    withPointer({ hovers: true });
    const wrapper = mountBubble();
    await nextTick();
    const icon = wrapper.get("[data-testid='section-info']");

    await icon.trigger("mouseenter");
    expect(isOpen()).toBe(true);

    await icon.trigger("click");
    expect(isOpen()).toBe(true);

    await icon.trigger("mouseleave");
    expect(isOpen()).toBe(false);
  });
});
