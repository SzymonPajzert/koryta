import type { SetupContext } from "vue";
import { describe, it, expect, vi } from "vitest";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { flushPromises } from "@vue/test-utils";
import CallToAction from "../../../app/components/card/CallToAction.vue";

// Vuetify's tooltips observe their activator, and happy-dom ships no
// ResizeObserver. The section's own IntersectionObserver is not in happy-dom
// either, and it fires an analytics goal, so it is stubbed rather than left to
// throw on mount.
global.ResizeObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
};
global.IntersectionObserver = class {
  observe() {}
  unobserve() {}
  disconnect() {}
} as never;

let stats = { total: 100, approved: 40, reviewed: 30, toCheck: 30 };
registerEndpoint("/api/stats/progress", () => stats);

// No tier counted by default - what production answers until the tiers'
// index is deployed and /api/stats/computeNodes has filed people under them.
type TierRow = { tier: number; toCheck: number | null; examples: never[] };
let tiers: TierRow[] = [];
registerEndpoint("/api/stats/queueTiers", () => ({ tiers }));

// `useStats()` does not await its `useAsyncData` - it is documented as zero
// until the request lands, which under SSR never shows and on a client-side
// navigation is one frame. `mountSuspended` resolves before that, so the flush
// is what puts the test on the far side of the fetch rather than in that frame.
const mount = async () => {
  const wrapper = await mountSuspended(CallToAction);
  await flushPromises();
  return wrapper;
};

/** The home page's one ask. It was reported by a first-time visitor as not
 * saying what it wanted - „«Zostało nam jeszcze dużo osób» – do czego?” - and
 * as offering two buttons that asked for the same thing in different words.
 * These pin the three things that answer her: the heading names the work, one
 * button is visibly the primary one, and the number beside it is the one that
 * grows. */
describe("CardCallToAction", () => {
  it("says what the people are still needed for", async () => {
    const wrapper = await mount();

    expect(wrapper.get("h2").text()).toContain("do sprawdzenia");
  });

  it("counts what has been checked, not what is merely unpublished", async () => {
    const wrapper = await mount();

    // approved + reviewed, out of total. The old copy printed `reviewed`
    // alone, which is the smallest of the three and *falls* every time
    // somebody publishes one of them.
    expect(wrapper.text()).toContain("70 z 100 osób");
  });

  // Rounded, a first handful of checks out of thousands would print „0%” next
  // to the bar - which reads as nobody having started - and the last few left
  // would print „100%” beside a legend that still lists them.
  it("prints the share checked, and never rounds either end to 0% or 100%", async () => {
    expect((await mount()).get(".cta__percent").text()).toBe("70%");

    try {
      stats = { total: 1000, approved: 3, reviewed: 1, toCheck: 996 };
      clearNuxtData("site-progress");
      expect((await mount()).get(".cta__percent").text()).toBe("<1%");

      stats = { total: 1000, approved: 996, reviewed: 1, toCheck: 3 };
      clearNuxtData("site-progress");
      expect((await mount()).get(".cta__percent").text()).toBe(">99%");
    } finally {
      stats = { total: 100, approved: 40, reviewed: 30, toCheck: 30 };
      clearNuxtData("site-progress");
    }
  });

  it("offers exactly one primary button, and it leads to the queue", async () => {
    const wrapper = await mount();

    // Filled is what „primary” means here: of the two beside it one is
    // outlined and one is a text link, so which one the section wants taken is
    // visible before it is read.
    const filled = wrapper.findAll(".v-btn--variant-flat");
    expect(filled).toHaveLength(1);
    expect(filled[0]!.text()).toContain("Sprawdź pierwszą osobę");

    // Read off the props, not off `href`: with no router mounted a `v-btn` with
    // a `to` renders an `<a>` with no href at all, so an href assertion here
    // passes for a button that leads nowhere.
    const destinations = wrapper
      .findAllComponents({ name: "VBtn" })
      .map((btn) => btn.props("to"));
    expect(destinations).toContain("/eksploruj/nowe");
    expect(destinations).toContain("/pomoc");
  });

  // The owner's idea: „Sprawdź pierwszą osobę” should open the easiest people
  // rather than the head of the whole queue. Only once tier 1 is known to have
  // somebody in it, though - before the tiers are computed that link would
  // open an empty queue, which is a worse first check than the one the button
  // gave before. The same link as tier 1's card on /pomoc, score order and
  // all: that is the order in which the queue shows everybody the count
  // gating it includes.
  it("sends the first check to the easiest tier, once that tier has people in it", async () => {
    const primary = async () =>
      (await mount())
        .findAllComponents({ name: "VBtn" })
        .find((btn) => btn.text().includes("Sprawdź pierwszą osobę"))!
        .props("to");

    try {
      for (const [toCheck, to] of [
        [12, "/eksploruj/nowe?tier=1&order=votes"],
        [0, "/eksploruj/nowe"],
        [null, "/eksploruj/nowe"],
      ] as const) {
        tiers = [
          { tier: 1, toCheck, examples: [] },
          { tier: 2, toCheck: 40, examples: [] },
        ];
        clearNuxtData("queue-tiers");
        expect(await primary(), `tier 1 at ${toCheck}`).toBe(to);
      }
    } finally {
      tiers = [];
      clearNuxtData("queue-tiers");
    }
  });

  it("has dropped the two asks that competed with each other", async () => {
    const wrapper = await mount();

    expect(wrapper.text()).not.toContain("Albo zacznij działać");
    expect(wrapper.text()).not.toContain("znaleźliśmy już");
  });

  // The section used to render a skeleton whenever `total` was falsy, which
  // covers a *failed* /api/stats/progress as well as a slow one - and „/” has
  // `swr: 3600`, so an hour of readers would have got a bone where the page's
  // only ask should be. The ask does not depend on the numbers, so it no longer
  // waits for them.
  it("keeps the ask when the figures do not arrive, and never says „0 z 0”", async () => {
    stats = { total: 0, approved: 0, reviewed: 0, toCheck: 0 };
    // Every caller of `useStats()` shares one `useAsyncData` key, which is the
    // point of it - and it means the figures from the mount above are still
    // cached. Clearing the key is what makes this a second measurement rather
    // than a second look at the first one.
    clearNuxtData("site-progress");
    try {
      const wrapper = await mount();

      expect(wrapper.get("h2").text()).toContain("do sprawdzenia");
      expect(
        wrapper
          .findAllComponents({ name: "VBtn" })
          .map((btn) => btn.props("to")),
      ).toContain("/eksploruj/nowe");
      expect(wrapper.text()).not.toContain("0 z 0");
      expect(wrapper.text()).not.toContain("sprawdziliśmy dopiero");
    } finally {
      stats = { total: 100, approved: 40, reviewed: 30, toCheck: 30 };
      clearNuxtData("site-progress");
    }
  });

  it("opens the form for a new person", async () => {
    const open = vi.fn();
    const wrapper = await mountSuspended(CallToAction, {
      global: {
        stubs: {
          DialogProposeEditNode: {
            props: ["createType", "hideActivator"],
            setup: (_: unknown, { expose }: SetupContext) => expose({ open }),
            template: `<i data-propose :data-type="createType" />`,
          },
        },
      },
    });

    expect(wrapper.get("[data-propose]").attributes("data-type")).toBe(
      "person",
    );
    const add = wrapper
      .findAll("button")
      .find((b) => b.text() === "Dodaj osobę");
    await add!.trigger("click");
    expect(open).toHaveBeenCalledOnce();
  });
});
