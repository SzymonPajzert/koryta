import { test, expect, type Page } from "@playwright/test";

/** Pages that stand still while they load, and navigations that land without
 * moving what was already on screen.
 *
 * In December 2026 Search Console rated every koryta.pl page as shifting
 * (CLS, Core Web Vitals). The causes were each a first paint that differed
 * from the page a moment later: the server drew the phone's app bar and a
 * desktop swapped in its own, the footer logo had no height until it loaded,
 * the page column slid sideways when a navigation changed its width, the
 * footer jumped into view as a short page replaced a long one. Each fix keeps
 * the final layout, so nothing else notices if one is undone - a single `v-if`
 * on `useDisplay()` brings the jump back. This does.
 *
 * Counted the way Chrome counts CLS: the largest burst of shifts less than a
 * second apart, shifts within half a second of a click or a key left out.
 * Web fonts are blocked, so a font arriving late is not mistaken for a layout
 * that moved - a machine without Roboto draws the fallback twice as wide.
 *
 * Not here yet: a person's or a company's page on a desktop, whose graph still
 * replaces the phone's button after hydration (task
 * stop-desktop-person-pages-jumping-on-load). */

type Shift = {
  t: number;
  value: number;
  input: boolean;
  sources: { selector: string; layout: boolean; footer: boolean }[];
};

const PHONE = { width: 375, height: 667 };

async function recordShifts(page: Page) {
  await page.route(/\/_fonts\/.*\.woff2/, (route) => route.abort());
  await page.addInitScript(() => {
    const shifts: Shift[] = [];
    (window as unknown as { __shifts: Shift[] }).__shifts = shifts;
    const describe = (node: Node | null) => {
      if (!(node instanceof Element)) return String(node?.nodeName ?? "?");
      const classes = [...node.classList].slice(0, 4).join(".");
      return `${node.tagName.toLowerCase()}${classes ? `.${classes}` : ""}`;
    };
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries() as unknown as {
        startTime: number;
        value: number;
        hadRecentInput: boolean;
        sources?: { node: Node | null }[];
      }[]) {
        shifts.push({
          t: Math.round(entry.startTime),
          value: entry.value,
          input: entry.hadRecentInput,
          sources: (entry.sources ?? []).map(({ node }) => ({
            selector: describe(node),
            layout:
              node instanceof Element && node.matches(".v-main > .v-container"),
            footer: node instanceof Element && !!node.closest("footer"),
          })),
        });
      }
    }).observe({ type: "layout-shift", buffered: true });
  });
}

/** Once Nuxt has hydrated the page and the client has had a moment to redraw
 * whatever it draws differently. */
async function settle(page: Page) {
  await page.waitForFunction(
    () =>
      (
        document.querySelector("#__nuxt") as unknown as {
          __vue_app__?: {
            config: { globalProperties: { $nuxt?: { isHydrating?: boolean } } };
          };
        } | null
      )?.__vue_app__?.config.globalProperties.$nuxt?.isHydrating === false,
  );
  await page.waitForTimeout(2_000);
}

const shiftsOf = (page: Page) =>
  page.evaluate(() => (window as unknown as { __shifts: Shift[] }).__shifts);

/** CLS: the largest window of shifts, each less than 1s after the one before
 * and the window at most 5s long. */
function cls(shifts: Shift[]): number {
  let worst = 0;
  let sum = 0;
  let first = -Infinity;
  let last = -Infinity;
  for (const shift of shifts.filter((s) => !s.input)) {
    if (shift.t - last < 1_000 && shift.t - first < 5_000) sum += shift.value;
    else {
      sum = shift.value;
      first = shift.t;
    }
    last = shift.t;
    worst = Math.max(worst, sum);
  }
  return worst;
}

const listed = (shifts: Shift[]) =>
  shifts
    .map(
      (s) =>
        `${s.t}ms ${s.value.toFixed(4)}${s.input ? " (input)" : ""}: ` +
        s.sources.map((source) => source.selector).join(", "),
    )
    .join("\n");

const STILL_PAGES = ["/", "/o-nas", "/tematy", "/pomoc"];

/** What a page may still shift while it loads. Each cause this guards was
 * 0.006 or more on its own (the app bar 0.011-0.031 on a desktop, the home
 * page's button 0.006 and the footer logo 0.011 on a phone); fixed, the pages
 * read 0.000-0.001. */
const LIMIT = 0.005;

for (const [screen, viewport] of [
  ["desktop", { width: 1280, height: 720 }],
  ["phone", PHONE],
] as const) {
  test.describe(`loading on a ${screen}`, () => {
    test.use({ viewport });

    for (const path of STILL_PAGES) {
      test(`${path} does not move while it loads`, async ({ page }) => {
        await recordShifts(page);
        await page.goto(path, { waitUntil: "load" });
        await settle(page);
        const shifts = await shiftsOf(page);
        expect(cls(shifts), listed(shifts)).toBeLessThanOrEqual(LIMIT);
      });
    }
  });
}

test.describe("loading a person's page on a phone", () => {
  test.use({ viewport: PHONE });

  test("does not move while it loads", async ({ page }) => {
    await recordShifts(page);
    await page.goto("/osoba/jan-kowalski-1", { waitUntil: "load" });
    await settle(page);
    const shifts = await shiftsOf(page);
    expect(cls(shifts), listed(shifts)).toBeLessThanOrEqual(LIMIT);
  });
});

/** A client-side navigation from the home page, as wide as the window, to a
 * person, drawn more than half a second after it started, as most are on a
 * phone: every shift in it counts, and Chrome charges it to the page the
 * reader landed on. The page's own data is held back to get there. Pushed
 * through the router rather than clicked, so nothing is excused as input.
 * Without the fixes the page column slid 83px on a desktop (0.056) and the
 * footer jumped into view on a phone (0.43). */
for (const [screen, viewport] of [
  ["desktop", { width: 1366, height: 768 }],
  ["phone", PHONE],
] as const) {
  test(`navigating to a person on a ${screen}, the page column and the footer stay put`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    await recordShifts(page);
    await page.goto("/", { waitUntil: "load" });
    await settle(page);

    await page.route(/\/api\/nodes\//, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 1_200));
      await route.fallback();
    });
    const pushedAt = await page.evaluate(() => {
      const root = document.querySelector("#__nuxt") as unknown as {
        __vue_app__: {
          config: {
            globalProperties: { $router: { push: (to: string) => unknown } };
          };
        };
      };
      root.__vue_app__.config.globalProperties.$router.push(
        "/osoba/jan-kowalski-1",
      );
      return performance.now();
    });
    await page.waitForURL(/\/osoba\/jan-kowalski-1/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Jan Kowalski",
      { timeout: 30_000 },
    );
    await page.waitForTimeout(3_000);

    const after = (await shiftsOf(page)).filter(
      (s) => s.t >= pushedAt && !s.input,
    );
    const moved = after.filter((s) =>
      s.sources.some((source) => source.layout || source.footer),
    );
    expect(moved, listed(after)).toEqual([]);
  });
}
