import { afterEach, describe, it, expect, vi } from "vitest";
import { mount, type VueWrapper } from "@vue/test-utils";
import { createVuetify } from "vuetify";
import * as components from "vuetify/components";
import * as directives from "vuetify/directives";
import InfoBubble from "../../app/components/InfoBubble.vue";
import { openTooltips, stubPointer, tap } from "../pointer";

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

const icon = (wrapper: VueWrapper) =>
  wrapper.get("[data-testid='section-info']");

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

  it.each([{ hovers: true }, { hovers: false }])(
    "is reachable by keyboard and says what it explains, pointer hovers: $hovers",
    (pointer) => {
      stubPointer(pointer);
      const bubble = icon(mountBubble());

      expect(bubble.attributes("role")).toBe("button");
      expect(bubble.attributes("tabindex")).toBe("0");
      expect(bubble.attributes("aria-hidden")).toBe("false");
      expect(bubble.attributes("aria-label")).toBe(
        "Co to jest: Sprawdzanie osób",
      );
    },
  );

  it("stays open after a tap, which sends a hover before the click", async () => {
    stubPointer({ hovers: false });
    const wrapper = mountBubble(
      "Wesprzyj finansowo",
      "Nikt tu nie bierze pensji.",
    );

    // Nothing but the icon until it is asked for - that is the whole point of
    // hiding the sentence rather than printing it under the heading.
    expect(wrapper.text()).toBe("");
    expect(openTooltips()).toEqual([]);

    await tap(icon(wrapper));

    expect(openTooltips()).toEqual(["Nikt tu nie bierze pensji."]);
  });

  it("closes on the next tap", async () => {
    stubPointer({ hovers: false });
    const wrapper = mountBubble();

    await tap(icon(wrapper));
    await tap(icon(wrapper));

    expect(openTooltips()).toEqual([]);
  });

  it("opens on hover, and a click on it leaves it open", async () => {
    stubPointer({ hovers: true });
    const wrapper = mountBubble();

    await icon(wrapper).trigger("mouseenter");
    expect(openTooltips()).toEqual(["Wyjaśnienie."]);

    await icon(wrapper).trigger("click");
    expect(openTooltips()).toEqual(["Wyjaśnienie."]);

    await icon(wrapper).trigger("mouseleave");
    expect(openTooltips()).toEqual([]);
  });
});
