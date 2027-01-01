import { test, expect } from "@playwright/test";

/** What a phone reader meets first. The report this answers - "brakuje w sumie
 * jakiegoś tekstu wprowadzającego na górze, co strona robi" and "usuńmy
 * przycisk działaj z nami dla telefonów, żeby mapa koryciarstwa była głównym
 * punktem zaczepienia" - is about order and presence, which is what this
 * asserts; how it looks is the visual suite's business.
 *
 * The button came back on 2026-11-01, once it led to /oswiadczenia - a task a
 * reader can start without an account - and once it no longer stood 8px left
 * of the search it wraps under. The explorer still has to start on the
 * first screen.
 */
const PHONE = { width: 375, height: 667 };

/** The page's one headline, the same at every width. `\s` where a no-break
 * space keeps two words together, which a literal space would not match. */
const HEADLINE =
  /^Sprawdzamy, którymi\sstanowiskami w\spublicznych spółkach podzielili się politycy$/;

test.describe("the home page on a phone", () => {
  test.use({ viewport: PHONE });

  test("leads with a sentence, a search, the button and the map", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "load" });

    const headline = page.getByRole("heading", { level: 1, name: HEADLINE });
    await expect(headline).toBeVisible();

    // Above the search field, not tucked in beside it.
    const search = page
      .getByLabel("Szukaj osób, spółek, regionów...", { exact: true })
      .first();
    await expect(search).toBeVisible();
    const headlineBox = await headline.boundingBox();
    const searchBox = await search.boundingBox();
    expect(headlineBox!.y).toBeLessThan(searchBox!.y);

    // Under the search and exactly as wide: a few pixels off its edge is what
    // read as „dziwnie po lewej” the first time round. The edges are the
    // field's, the drawn pill, not the input's, which starts at the
    // placeholder.
    const field = page.locator(".home-actions .v-field");
    const fieldBox = await field.boundingBox();
    const cta = page.getByTestId("home-cta");
    await expect(cta).toBeVisible();
    const ctaBox = await cta.boundingBox();
    expect(ctaBox!.y).toBeGreaterThan(fieldBox!.y + fieldBox!.height);
    expect(Math.abs(ctaBox!.x - fieldBox!.x)).toBeLessThanOrEqual(1);
    expect(Math.abs(ctaBox!.width - fieldBox!.width)).toBeLessThanOrEqual(1);

    // And the explorer still starts on the first screen: its tabs, over the
    // panel that opens first (the pay panel in its week, decision on
    // 2026-11-30; the map otherwise).
    const tabs = page.getByRole("tab", { name: "Mapa" });
    await expect(tabs).toBeInViewport();
    const tabsBox = await tabs.boundingBox();
    expect(tabsBox!.y).toBeGreaterThan(ctaBox!.y + ctaBox!.height);
  });

  // The ask with an account behind it, below the map: the hero button above
  // is the one without. Pinned, because the thing that made it worth
  // rewriting was a reader not finding the ask at all.
  test("carries the help section on a phone", async ({ page }) => {
    await page.goto("/", { waitUntil: "load" });

    const cta = page.getByTestId("home-help-cta");
    await cta.scrollIntoViewIfNeeded();
    await expect(cta).toBeVisible();
    await expect(
      cta.getByRole("link", { name: "Sprawdź pierwszą osobę" }),
    ).toBeVisible();
  });

  // The footer is the phone's way to helping on every page but this one. It
  // leads to /oswiadczenia, and /pomoc is one link further: at that page's
  // foot, or on the card saying nothing is left to read, which takes the
  // foot's line away.
  test("keeps /pomoc reachable, from the footer through /oswiadczenia", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "load" });

    const footerLink = page
      .locator("footer")
      .getByRole("link", { name: "Działaj z nami" });
    await expect(footerLink).toBeVisible();
    await footerLink.click();
    await expect(page).toHaveURL(/\/oswiadczenia$/);

    // The server's render carries the foot's line whatever the queue holds,
    // so wait for the client to show a crop or the done card first.
    const done = page.getByTestId("declaration-done");
    await expect(page.getByTestId("declaration-task").or(done)).toBeVisible();
    const moreHelp = (await done.isVisible())
      ? done.getByRole("link", { name: "Zobacz, w czym jeszcze możesz pomóc" })
      : page
          .getByTestId("declaration-more-help")
          .getByRole("link", { name: "koryta.pl/pomoc" });
    await expect(moreHelp).toBeVisible();
    await moreHelp.click();
    await expect(page).toHaveURL(/\/pomoc$/);
  });
});

test.describe("the home page on a desktop", () => {
  test.use({ viewport: { width: 1280, height: 800 } });

  test("leads with the same sentence, the search under it at its edge", async ({
    page,
  }) => {
    await page.goto("/", { waitUntil: "load" });

    const headline = page.getByRole("heading", { level: 1, name: HEADLINE });
    await expect(headline).toBeVisible();
    await expect(page.locator("h1")).toHaveCount(1);

    const field = page.locator(".home-actions .v-field");
    const headlineBox = (await headline.boundingBox())!;
    const fieldBox = (await field.boundingBox())!;
    const ctaBox = (await page.getByTestId("home-cta").boundingBox())!;
    expect(fieldBox.y).toBeGreaterThan(headlineBox.y + headlineBox.height);
    expect(Math.abs(fieldBox.x - headlineBox.x)).toBeLessThanOrEqual(1);
    // On the search's line, after it.
    expect(ctaBox.x).toBeGreaterThan(fieldBox.x + fieldBox.width);
    expect(ctaBox.y).toBeLessThan(fieldBox.y + fieldBox.height);
  });
});
