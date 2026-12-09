import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./test";
import { roundSize } from "./elementShot";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** What the site says about who publishes a page and what the scoring models
 * count, where a reader has to open it: the (i) beside „Zostało jeszcze dużo
 * osób do sprawdzenia” and beside „Możesz sprawdzać osoby”, and the FAQ on
 * /pomoc (board round publish-claim-copy-r1, decided 2026-12-23). The third
 * place, step 3 of /o-nas, is in ./pages.spec.ts's shot of that page. */

/** Points at the (i) in `section` until its bubble is up: before Vue has the
 * listener on it, nothing answers. */
async function openBubble(page: Page, section: Locator) {
  const bubble = page.locator(".v-tooltip > .v-overlay__content:visible");
  await expect(async () => {
    await page.mouse.move(0, 0);
    await section.getByTestId("section-info").first().hover();
    await expect(bubble).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 60_000 });
  await expect(bubble).toContainText("Niczego tym nie publikujesz");
  await page.evaluate(() => document.fonts.ready);
  return bubble;
}

test(
  "publikuje-dymek-strona-glowna",
  { tag: pageTag("index") },
  async ({ page }) => {
    test.setTimeout(120_000);
    await roundSize(page);
    await page.goto("/?widok=mapa");

    const bubble = await openBubble(page, page.getByTestId("home-help-cta"));
    await expect(bubble).toHaveScreenshot("publikuje-dymek-strona-glowna.png");
  },
);

test("publikuje-dymek-pomoc", { tag: pageTag("pomoc") }, async ({ page }) => {
  test.setTimeout(120_000);
  await roundSize(page);
  await page.goto("/pomoc");

  const bubble = await openBubble(page, page.locator("#sprawdzanie"));
  await expect(bubble).toHaveScreenshot("publikuje-dymek-pomoc.png");
});

test(
  "pomoc-faq-modele",
  { tag: pageTag("pomoc") },
  async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await roundSize(page);
    await page.goto("/pomoc");

    const panel = page
      .locator("#faq .v-expansion-panel")
      .filter({ hasText: "Co liczą Wasze modele?" });
    await expect(async () => {
      await panel.getByRole("button").click();
      await expect(panel).toHaveClass(/v-expansion-panel--active/, {
        timeout: 1_500,
      });
    }).toPass({ timeout: 60_000 });
    await expect(panel).toContainText("Szansa publikacji - ");
    await page.mouse.move(0, 0);
    await expect(
      page.locator('[class*="-enter-active"], [class*="-leave-active"]'),
    ).toHaveCount(0);
    await page.evaluate(() => document.fonts.ready);
    await expect(panel).toHaveScreenshot("pomoc-faq-modele.png");

    await expectFitsThePhone(page, testInfo);
  },
);
