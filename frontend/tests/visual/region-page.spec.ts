import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { readyForElementShot } from "./elementShot";
import { emptyGmina, powiat, type RegionFixture } from "./fixtures/regionPage";
import { openInApp } from "./openInApp";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** A region's page as a logged out reader sees it (decision on 2026-12-24): a
 * powiat with its people, its companies and its gminy, and a gmina with none
 * of them, which sends the reader to its powiat. Another gmina has that one's
 * name, so its title says which powiat it lies in.
 *
 * The shot is of the page's card, not of the window around it. */

/** Opens the page in the app, so that the browser asks for what it shows and
 * the handlers here answer it. Returns its card. */
async function openRegion(
  page: Page,
  path: string,
  { node, page: lists }: RegionFixture,
) {
  await page.route(
    (url) => url.pathname === `/api/nodes/${node.id}`,
    (route) => route.fulfill({ json: { node } }),
  );
  await page.route(
    (url) => url.pathname === `/api/nodes/${node.id}/region`,
    (route) => route.fulfill({ json: lists }),
  );
  await openInApp(page, path);
  const card = page.locator(".v-card").filter({
    has: page.getByRole("heading", { level: 1, name: lists.title }),
  });
  await expect(card).toBeVisible({ timeout: 30_000 });
  return card;
}

test.describe("A region's page", { tag: pageTag("[seoType]/[slug]") }, () => {
  test("region-powiat", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const card = await openRegion(
      page,
      "/region/powiat-wejherowski-teryt2215",
      powiat,
    );
    await expect(card.getByTestId("region-all-people")).toHaveText(
      "Wszystkie osoby (61)",
    );
    await expect(card.getByTestId("region-more-seated")).toHaveText(
      "… i 23 inne z siedzibą tutaj",
    );
    await expect(card.locator(".region-inside .v-list-item")).toHaveCount(10);

    await readyForElementShot(page);
    await expect(card).toHaveScreenshot("region-powiat.png");
    await expectFitsThePhone(page, testInfo);
  });

  test("region-gmina-bez-danych", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    // In a window shorter than the page the card starts at the top of the
    // column. Where a taller one puts it is up to the layout, and half a pixel
    // of that shows in the shot.
    await page.setViewportSize({
      width: page.viewportSize()!.width,
      height: 200,
    });
    const card = await openRegion(
      page,
      "/region/gmina-piaski-teryt3004052",
      emptyGmina,
    );
    await expect(card.getByTestId("region-powiat")).toHaveText(
      "Kandydaci w wyborach i spółki stąd: Powiat gostyński.",
    );

    await readyForElementShot(page);
    await expect(card).toHaveScreenshot("region-gmina-bez-danych.png");
    await expectFitsThePhone(page, testInfo);
  });
});
