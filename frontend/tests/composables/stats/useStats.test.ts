import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { h } from "vue";
import { mountSuspended, registerEndpoint } from "@nuxt/test-utils/runtime";
import { useStats } from "../../../app/composables/stats/useStats";

const KEY = "site-progress";
const FIGURES = { total: 100, approved: 40, reviewed: 30, toCheck: 30 };

let asked = 0;
registerEndpoint("/api/stats/progress", () => {
  asked++;
  return FIGURES;
});

let page: Awaited<ReturnType<typeof mountSuspended>> | undefined;

/** Every total a page drew, from its first render on. */
async function drawn(until: number) {
  const totals: number[] = [];
  page = await mountSuspended({
    setup() {
      const { total } = useStats();
      return () => {
        totals.push(total.value);
        return h("i");
      };
    },
  });
  await vi.waitUntil(() => totals.at(-1) === until, { timeout: 2000 });
  return totals;
}

describe("useStats", () => {
  beforeEach(() => {
    asked = 0;
    clearNuxtData(KEY);
  });

  // Nuxt keeps what it read for as long as anything on the page uses it.
  afterEach(() => page?.unmount());

  it("is zero until the figures come", async () => {
    expect(await drawn(100)).toEqual([0, 100]);
  });

  describe("on a page the server rendered while the database was out", () => {
    /** As the browser finds it: the error in the html, and in the payload the
     * figures, or nothing. */
    async function hydrate(figures?: typeof FIGURES) {
      const nuxtApp = useNuxtApp();
      nuxtApp.payload.serverRendered = true;
      nuxtApp.payload._errors[KEY] = createError({ statusCode: 503 });
      if (figures) nuxtApp.payload.data[KEY] = figures;
      nuxtApp.isHydrating = true;
      try {
        return await drawn(100);
      } finally {
        nuxtApp.isHydrating = false;
        nuxtApp.payload.serverRendered = false;
      }
    }

    it("starts without the figures the payload has, as the html does", async () => {
      expect((await hydrate(FIGURES))[0]).toBe(0);
      expect(asked).toBe(0);
    });

    it("asks for the figures itself where the payload has none", async () => {
      expect((await hydrate())[0]).toBe(0);
      expect(asked).toBe(1);
    });
  });
});
