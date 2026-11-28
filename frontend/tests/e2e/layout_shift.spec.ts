import { test, expect, type Page } from "@playwright/test";
import {
  answerForTheBigArticle,
  BIG_ARTICLE,
} from "../visual/fixtures/bigArticle";
import { searchLineHits } from "../visual/fixtures/searchLine";
import { nearTauron } from "../visual/fixtures/searchNear";
import { openInApp } from "../visual/openInApp";

/** Pages that stand still while they load, and navigations that land without
 * moving what was already on screen.
 *
 * In December 2026 Search Console rated every koryta.pl page as shifting
 * (CLS, Core Web Vitals). The causes were each a first paint that differed
 * from the page a moment later: the server drew the phone's app bar and a
 * desktop swapped in its own, the footer logo had no height until it loaded,
 * the page column slid sideways when a navigation changed its width, the
 * footer jumped into view as a short page replaced a long one, a desktop's
 * graph replaced the phone's button, the table's rows pushed down what sat
 * under them. Each fix keeps the final layout, so nothing else notices if one
 * is undone - a single `v-if` on `useDisplay()` brings the jump back. This
 * does.
 *
 * Counted the way Chrome counts CLS: the largest burst of shifts less than a
 * second apart, shifts within half a second of a click or a key left out.
 * Web fonts are blocked, so a font arriving late is not mistaken for a layout
 * that moved - a machine without Roboto draws the fallback twice as wide. */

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

type Screen = "desktop" | "phone";

const ROWS = ".table-card tbody tr:not(.v-data-table-rows-loading)";
const GRAPH = ".graph-panel";

/** The pages, and what of each arrives after its html, on the screens it
 * arrives on: a page is not done moving until that has landed. A phone keeps
 * the graph behind a button. */
const STILL_PAGES: {
  path: string;
  arrives?: Partial<Record<Screen, string>>;
  only?: Screen;
}[] = [
  { path: "/" },
  { path: "/o-nas" },
  { path: "/tematy" },
  { path: "/pomoc" },
  { path: "/eksploruj/tabela", arrives: { desktop: ROWS, phone: ROWS } },
  { path: "/osoba/jan-kowalski-1", arrives: { desktop: GRAPH } },
  // Not on a phone: company_notes.spec.ts leaves it a note, and the button
  // that comes with one arrives late and moves the page there.
  { path: "/instytucja/orlen-2", arrives: { desktop: GRAPH }, only: "desktop" },
];

/** What a page may still shift while it loads. Each cause this guards was
 * 0.006 or more on its own (the app bar 0.011-0.031 on a desktop, the home
 * page's button 0.006 and the footer logo 0.011 on a phone, the graph 0.07-0.58
 * on a desktop, the table's rows 0.44-0.79); fixed, the pages read
 * 0.000-0.001. */
const LIMIT = 0.005;

for (const [screen, viewport] of [
  ["desktop", { width: 1280, height: 720 }],
  ["phone", PHONE],
] as const) {
  test.describe(`loading on a ${screen}`, () => {
    test.use({ viewport });

    for (const { path, arrives, only } of STILL_PAGES) {
      if (only && only !== screen) continue;
      test(`${path} does not move while it loads`, async ({ page }) => {
        await recordShifts(page);
        await page.goto(path, { waitUntil: "load" });
        const last = arrives?.[screen];
        if (last)
          await expect(page.locator(last).first()).toBeVisible({
            timeout: 30_000,
          });
        await settle(page);
        const shifts = await shiftsOf(page);
        expect(cls(shifts), listed(shifts)).toBeLessThanOrEqual(LIMIT);
      });
    }
  });
}

/** The search box's menu when its results land, which is more than half a
 * second after the last key, so what moves then counts. Taller than the room
 * under the field, the menu used to slide up over it on a phone with its
 * keyboard up (0.40) and flip above it on a short laptop, and the „Dodaj”
 * rows were drawn first and pushed down by the results. */
for (const [screen, viewport] of [
  ["a phone with its keyboard up", { width: 375, height: 420 }],
  ["a short laptop", { width: 1366, height: 657 }],
] as const) {
  for (const { when, hits } of [
    { when: "as results arrive", hits: searchLineHits },
    { when: "when nothing is found", hits: [] },
  ]) {
    test(`the search menu on ${screen} stays under its field ${when}`, async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(viewport);
      await recordShifts(page);
      await page.route("**/api/search/log", (route) =>
        route.fulfill({ status: 204, body: "" }),
      );
      let answer = () => {};
      const held = new Promise<void>((resolve) => (answer = resolve));
      await page.route("**/api/search?**", async (route) => {
        await held;
        await route.fulfill({ json: hits });
      });
      await page.route("**/api/search/near?**", (route) =>
        route.fulfill({ json: nearTauron }),
      );
      await page.goto("/", { waitUntil: "load" });
      await settle(page);

      const asked = page.waitForRequest(/\/api\/search\?/);
      await page.locator("input#omni-search").click();
      await page.keyboard.type("jan kow");
      await asked;
      await page.waitForTimeout(700);
      const answeredAt = await page.evaluate(() => performance.now());
      answer();
      const menu = page.locator(".v-overlay--active .v-autocomplete__content");
      await expect(menu.getByTestId("omni-search-add-person")).toBeAttached();
      await page.waitForTimeout(1_500);

      const after = (await shiftsOf(page)).filter((s) => s.t >= answeredAt);
      expect(after.filter((s) => s.input)).toEqual([]);
      expect(cls(after), listed(after)).toBeLessThanOrEqual(LIMIT);

      const field = (await page.locator(".omni-search").boundingBox())!;
      const box = (await menu.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(field.y + field.height - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(viewport.height - 11);
    });
  }
}

/** The graph of an article that names more than fifty people waits for a click
 * on „Pokaż graf powiązań”. Its answer takes longer than the half a second a
 * click excuses, so the frame is held from the click and the panel is drawn
 * into it whole: drawn before, its legend grew a line or three as the parties
 * came in, and moved the canvas under it. */
for (const [screen, viewport] of [
  ["desktop", { width: 1366, height: 768 }],
  ["phone", PHONE],
] as const) {
  test(`a graph asked for on a ${screen} lands in the place held for it`, async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize(viewport);
    await recordShifts(page);
    const answer = await answerForTheBigArticle(page);
    await openInApp(page, BIG_ARTICLE);
    const button = page.getByRole("button", { name: "Pokaż graf powiązań" });
    await expect(button).toBeVisible({ timeout: 30_000 });
    await settle(page);

    await button.click();
    await expect(
      page.locator(".graph-section").getByText("Ładuję..."),
    ).toBeVisible({ timeout: 30_000 });
    await page.waitForTimeout(700);
    const answeredAt = await page.evaluate(() => performance.now());
    answer();
    await expect(page.locator(".graph-section .v-ng-node")).toHaveCount(204, {
      timeout: 30_000,
    });
    await page.waitForTimeout(3_000);

    const after = (await shiftsOf(page)).filter((s) => s.t >= answeredAt);
    expect(cls(after), listed(after)).toBeLessThanOrEqual(LIMIT);
  });
}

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
