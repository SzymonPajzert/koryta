import { test, expect } from "@playwright/test";

// The Cypress suite these come from also cross-checked the "Łącznie N" figure
// against /api/nodes. The home page no longer carries a totals card, so that
// check has nothing to hang off; the figures it did show now come from
// /api/stats/progress via app/composables/stats/useStats.ts.
test.describe("Home", () => {
  test.beforeEach(async ({ page }) => {
    await page.goto("/", { waitUntil: "domcontentloaded" });
  });

  test("displays at least four cards", async ({ page }) => {
    await expect
      .poll(() => page.locator(".v-card").count(), { timeout: 30_000 })
      .toBeGreaterThanOrEqual(4);
  });

  // „Przeglądaj osoby” and its two cards are gone, so the queue is reached from
  // the call to action now. The table has no card of its own on the home page
  // any more - the search box's „Lista wszystkich osób” is its entry point, and
  // that belongs to OmniSearch's own specs.
  //
  // The whole queue rather than tier 1's: the button only narrows to the
  // easiest tier once tier 1 is counted with somebody in it, and nothing in the
  // seed has been filed under a tier - `stats.queueTier` is written by
  // /api/stats/computeNodes alone. tests/components/card/CallToAction.test.ts
  // covers the other branch.
  test("the call to action leads to the queue", async ({ page }) => {
    const cta = page
      .getByTestId("home-help-cta")
      .getByRole("link", { name: "Sprawdź pierwszą osobę" });
    await expect(cta).toHaveAttribute("href", "/eksploruj/nowe");

    // The link is in the markup before Vue attaches its router link, so an
    // early click navigates nowhere. Retry until one takes.
    await expect(async () => {
      await cta.click();
      await page.waitForURL(/\/eksploruj\/nowe/, { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
  });

  test("the call to action leads to oswiadczenia", async ({ page }) => {
    // By testid, not by accessible name: „Działaj z nami” is also the app bar's
    // label, `.first()` is DOM order, and the app bar comes first - so this was
    // green for anything the home page itself did with the button.
    const cta = page.getByTestId("home-cta");
    await expect(cta).toHaveAttribute("href", "/oswiadczenia");

    await expect(async () => {
      await cta.click();
      await page.waitForURL(/\/oswiadczenia$/, { timeout: 2000 });
    }).toPass({ timeout: 30_000 });
  });

  // Google follows the links it finds in the html the server sends.
  test("the server's html links people and institutions", async ({
    request,
  }) => {
    const html = await (await request.get("/")).text();
    const names = html.slice(
      html.indexOf('data-testid="home-page-links"'),
      html.indexOf("<footer"),
    );
    expect(names).toMatch(/<a [^>]*href="\/osoba\//);
    expect(names).toMatch(/<a [^>]*href="\/instytucja\//);
  });

  // The app bar's and the footer's „Działaj z nami” go the same way as the
  // home page's; /oswiadczenia links /pomoc at its foot.
  test("the app bar's and the footer's Działaj z nami lead to oswiadczenia", async ({
    page,
  }) => {
    await expect(
      page.locator("header").getByRole("link", { name: "Działaj z nami" }),
    ).toHaveAttribute("href", "/oswiadczenia");
    await expect(
      page.locator("footer").getByRole("link", { name: "Działaj z nami" }),
    ).toHaveAttribute("href", "/oswiadczenia");
  });

  test("koryta.pl/start redirects to oswiadczenia", async ({ page }) => {
    const response = await page.goto("/start", {
      waitUntil: "domcontentloaded",
    });
    const url = new URL(page.url());
    expect(url.pathname).toBe("/oswiadczenia");
    // What Plausible files these arrivals under, in Campaigns.
    expect(url.searchParams.get("utm_campaign")).toBe("start");
    expect(response?.request().redirectedFrom()?.url()).toMatch(/\/start$/);
    await expect(
      page.getByTestId("declaration-more-help").getByRole("link"),
    ).toHaveAttribute("href", "/pomoc");
  });

  test("koryta.pl/start keeps the tags a link brings", async ({ page }) => {
    await page.goto(
      "/start?utm_source=newsletter&utm_medium=email&utm_campaign=pilot",
      { waitUntil: "domcontentloaded" },
    );
    const url = new URL(page.url());
    expect(url.pathname).toBe("/oswiadczenia");
    expect(url.searchParams.get("utm_source")).toBe("newsletter");
    expect(url.searchParams.get("utm_campaign")).toBe("pilot");
  });

  test("the search fills most of its line on a desktop", async ({ page }) => {
    // Measured off the DOM rather than left to the page screenshot: the field
    // is one band across a tall fullPage capture, so widening it by 300px sits
    // under the 1% maxDiffPixelRatio the visual project allows and the
    // baseline goes on passing either way.
    //
    // The number this guards is a proportion, not a width. Capped at 400px the
    // search stopped a third of the way across and "Działaj z nami", which the
    // row exists to keep beside it, started near the middle of an empty line,
    // reading as a control that had come loose.
    const field = page.locator(".home-actions .v-input").first();
    await expect(field).toBeVisible({ timeout: 30_000 });

    const ratio = await field.evaluate((el) => {
      const line = el.closest(".home-actions")!;
      const style = getComputedStyle(line);
      const inner =
        line.getBoundingClientRect().width -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      return el.getBoundingClientRect().width / inner;
    });

    expect(ratio).toBeGreaterThan(0.5);
  });
});

// Every page links home from its bar, and Nuxt fetches ahead the page of a
// link in sight: all of the home page's data, on a first visit to any other.
test("another page fetches the home page's data only once its link is reached", async ({
  page,
}) => {
  const home: string[] = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname === "/_payload.json") home.push(request.url());
  });
  await page.goto("/osoba/jan-kowalski-1");
  // The links in sight have their pages fetched in the browser's first idle
  // moment after the page is ready. Nothing says it is over, so a second more.
  await page.waitForFunction(
    () =>
      (window as { useNuxtApp?: () => { isHydrating: boolean } }).useNuxtApp?.()
        .isHydrating === false,
  );
  await page.evaluate(
    () =>
      new Promise((done) => requestIdleCallback(() => setTimeout(done, 1_000))),
  );
  expect(home).toEqual([]);

  await page.locator('header a[href="/"]').first().hover();
  await expect.poll(() => home).toHaveLength(1);
});
