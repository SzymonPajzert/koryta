import { afterEach, describe, it, expect, vi } from "vitest";
import { mount } from "@vue/test-utils";
import { createVuetify } from "vuetify";
import * as components from "vuetify/components";
import * as directives from "vuetify/directives";
import PartyChip from "../../app/components/PartyChip.vue";
import { OTHER_PARTY, partyColors } from "../../shared/misc";
import {
  AA_TEXT,
  contrastRatio,
  hexToRgb,
  ink,
  relativeLuminance,
  surface,
} from "../../shared/colors";

/** The ink the chip settled on. jsdom keeps a hex colour verbatim, which is
 * the form `contrastRatio` takes; the assertion is here so that a colour it
 * did rewrite fails as itself rather than as an unreadable ratio. */
const inkOf = (party: string): string => {
  const chip = mount(PartyChip, { props: { party } }).get(".chip");
  const color = (chip.element as HTMLElement).style.color;
  expect(color).toMatch(/^#[0-9a-f]{6}$/i);
  return color;
};

/** The fill the chip settled on, read back the same way. Not `partyColors`:
 * „Inne” is painted paler than its dot, and the ink has to read on what is
 * actually behind it. */
const fillOf = (party: string): string => {
  const chip = mount(PartyChip, { props: { party } }).get(".chip");
  const fill = (chip.element as HTMLElement).style.backgroundColor;
  expect(fill).toMatch(/^#[0-9a-f]{6}$/i);
  return fill;
};

describe("PartyChip", () => {
  it("renders party name", () => {
    const wrapper = mount(PartyChip, {
      props: {
        party: "PiS",
      },
    });

    expect(wrapper.text()).toContain("PiS");
  });

  it("applies correct background color", () => {
    const wrapper = mount(PartyChip, {
      props: {
        party: "PO",
      },
    });

    const span = wrapper.find("span");
    expect(span.attributes("style")).toContain(
      "background-color: " + partyColors["PO"].replace(/,/g, ", "),
    );
  });
  /** The chip is the whole of what this component draws. The `<div>` it used
   * to be wrapped in gave `text-overflow: ellipsis` nothing to clip, so the
   * 120px cap /eksploruj/tabela puts on the chip on a phone did nothing, and
   * in card/PeopleList's `#append` the chips stacked one per line above the
   * chevron rather than sitting beside it.
   *
   * Asserted on the element rather than on `wrapper.element`: the comment
   * above the template's root makes this a fragment in a dev build, so
   * `wrapper` addresses the holder test-utils mounts into, not the chip. */
  it("is one inline chip, with no block wrapper around it", () => {
    const wrapper = mount(PartyChip, { props: { party: "PiS" } });

    expect(wrapper.get(".chip").element.tagName).toBe("SPAN");
    expect(wrapper.find("div").exists()).toBe(false);
  });

  /** The data can hold a party `partyColors` does not name - Kukiz'15 is
   * filed under „Inne” by the pipeline, but nothing stops a stored one. Those
   * get no inline background at all: the string
   * "undefined" reaching the style attribute is what a plain lookup would
   * write there, and a caller that wants a fill for them paints one itself. */
  it("emits no fill for a party it has no colour for", () => {
    const wrapper = mount(PartyChip, { props: { party: "Kukiz'15" } });

    const chip = wrapper.get(".chip");
    expect(chip.text()).toBe("Kukiz'15");
    expect(chip.attributes("style")).not.toContain("background-color");
    expect(chip.attributes("style")).not.toContain("undefined");
  });

  /** The ink was a three-name map with a near-black fallback, so Konfederacja
   * (#102440) painted #090707 on navy at 1.29:1 and SLD (#D40E20) was one step
   * behind it. Measured against every fill rather than the two that were
   * reported, so that a colour added to `partyColors` cannot arrive
   * unreadable. */
  it.each(Object.keys(partyColors))(
    "gives %s ink that clears AA on its own fill",
    (party) => {
      expect(contrastRatio(inkOf(party), fillOf(party))).toBeGreaterThanOrEqual(
        AA_TEXT,
      );
    },
  );

  /** A fill of its own, not the bare word a party with no colour gets. */
  it("paints Centrum in its own colour, readable", () => {
    expect(fillOf("Centrum")).toBe(partyColors.Centrum);
    expect(
      contrastRatio(inkOf("Centrum"), fillOf("Centrum")),
    ).toBeGreaterThanOrEqual(AA_TEXT);
  });

  /** „Inne” names no party, so it is drawn greyed out - neither black nor
   * white ink, and not the #c3c2b7 its graph dot is - and says on hover what
   * it stands for. No other chip carries a title. */
  it("greys „Inne” out, and explains it", () => {
    expect(fillOf(OTHER_PARTY)).not.toBe(partyColors[OTHER_PARTY]);
    expect(inkOf(OTHER_PARTY)).not.toBe(surface.white);
    expect(inkOf(OTHER_PARTY)).not.toBe(ink.strong);

    const chip = mount(PartyChip, { props: { party: OTHER_PARTY } }).get(
      ".chip",
    );
    expect(chip.text()).toBe("Inne");
    expect(chip.attributes("title")).toContain("spoza głównych partii");
    expect(
      mount(PartyChip, { props: { party: "PiS" } })
        .get(".chip")
        .attributes("title"),
    ).toBeUndefined();
  });

  /** The reported chip: near-black ink on near-black navy. White is the only
   * one of the two inks that reads on it. */
  it("puts white ink on Konfederacja's navy", () => {
    expect(inkOf("Konfederacja")).toBe(surface.white);
  });

  /** A party only a backing PKW recorded ties the person to: its colour thinned
   * and framed in itself, so that it reads as the same party, less. */
  it.each(Object.keys(partyColors))(
    "draws a backing of %s paler than its own chip, in ink that reads",
    (party) => {
      const style = backing(party).style;

      expect(style.backgroundColor).toMatch(/^#[0-9a-f]{6}$/i);
      expect(
        relativeLuminance(hexToRgb(style.backgroundColor)),
      ).toBeGreaterThan(relativeLuminance(hexToRgb(fillOf(party))));
      expect(
        contrastRatio(style.color, style.backgroundColor),
      ).toBeGreaterThanOrEqual(AA_TEXT);
    },
  );

  it("frames a backing in the party's colour, and „Inne” in its ink", () => {
    const chip = mount(PartyChip, {
      props: { party: "PSL", tie: "backing" },
    }).get(".chip");
    expect(chip.classes()).toContain("chip--backing");
    expect(chip.classes()).not.toContain("chip--backer");
    expect(backing("PSL").style.borderColor).toBe(partyColors["PSL"]);
    // Its own grey is too pale to draw a line in.
    expect(backing(OTHER_PARTY).style.borderColor).toBe(inkOf(OTHER_PARTY));
  });

  /** A party the person is tied to through somebody else is drawn as a
   * backing is (decision on 2026-11-28), and its note says which. */
  it("draws a tie through somebody else as a backing", () => {
    const wrapper = mount(PartyChip, {
      props: { party: "SLD", tie: "connected" },
      global: { plugins: [createVuetify({ components, directives })] },
    });
    const style = (wrapper.get(".chip").element as HTMLElement).style;

    expect(wrapper.get(".chip").classes()).toContain("chip--connected");
    expect(style.cssText).toBe(backing("SLD").style.cssText);
    expect(wrapper.get(".d-sr-only").text()).toBe("powiązanie");
    expect(wrapper.findComponent(components.VTooltip).exists()).toBe(true);
  });

  it("draws a backer that is no party grey, whatever its name", () => {
    const chip = mount(PartyChip, {
      props: { party: "Mareckie Stowarzyszenie Gospodarcze", tie: "backing" },
    }).get(".chip");
    const style = (chip.element as HTMLElement).style;

    expect(chip.classes()).toContain("chip--backer");
    expect(style.borderColor).toBe(partyColors[OTHER_PARTY]);
    expect(
      contrastRatio(style.color, style.backgroundColor),
    ).toBeGreaterThanOrEqual(AA_TEXT);
  });

  /** A snippet and a screen reader cannot see the fill, so the word it stands
   * in for stays in the text. */
  it("keeps the word out of sight, and only on a backing", () => {
    const chip = mount(PartyChip, { props: { party: "PSL", tie: "backing" } });
    expect(chip.text()).toMatch(/^poparcie\s+PSL$/);
    expect(chip.get(".d-sr-only").text()).toBe("poparcie");

    const own = mount(PartyChip, { props: { party: "PSL" } });
    expect(own.text()).toBe("PSL");
    expect(own.find(".d-sr-only").exists()).toBe(false);
  });
});

/** The chip of a party that only backed somebody. */
function backing(party: string): HTMLElement {
  return mount(PartyChip, { props: { party, tie: "backing" } }).get(".chip")
    .element as HTMLElement;
}

describe("PartyChip's note", () => {
  const vuetify = createVuetify({ components, directives });
  const mountNote = (note?: string) =>
    mount(PartyChip, {
      props: { party: "PSL", tie: "backing", note },
      global: { plugins: [vuetify] },
    });
  /** A click on the chip, and whether the link it sits in would follow it. */
  const click = (note?: string) => {
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    mountNote(note).get(".chip").element.dispatchEvent(event);
    return event.defaultPrevented ? "stopped" : "followed";
  };
  const touch = (touch: boolean) =>
    vi.stubGlobal("matchMedia", () => ({ matches: touch }));

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("is a tooltip rather than a title, which a phone never shows", () => {
    const wrapper = mountNote("Poparcie kandydatury");

    expect(wrapper.getComponent(components.VTooltip).props()).toMatchObject({
      activator: "parent",
      openOnHover: true,
      openOnClick: false,
    });
    expect(wrapper.get(".chip").attributes("title")).toBeUndefined();
    expect(mountNote().findComponent(components.VTooltip).exists()).toBe(false);
  });

  it("opens on a tap where there is nothing to point with", () => {
    touch(true);
    expect(
      mountNote("Poparcie kandydatury")
        .getComponent(components.VTooltip)
        .props(),
    ).toMatchObject({ openOnHover: false, openOnClick: true });
  });

  it("keeps a tap from following the row the chip is in, and not a click", () => {
    touch(true);
    expect(click("Poparcie kandydatury")).toBe("stopped");
    expect(click()).toBe("followed");
    touch(false);
    expect(click("Poparcie kandydatury")).toBe("followed");
  });
});
