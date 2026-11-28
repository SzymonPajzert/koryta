import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { RAZEM_PERSON, razemGraph, razemNode } from "./fixtures/razemColour";
import { pageTag } from "./pageTags";

/** Razem in its own wine: the header's chip between PO and SLD, and the graph
 * legend naming Razem for a dot painted in it (board round razem-kolor-r1,
 * approved 2026-11-28). Before, the chip was bare text and the dot was drawn
 * as „Inne”.
 *
 * The seed has nobody in Razem, so the page is answered by route handlers
 * from ./fixtures/razemColour.ts, reached by the client-side navigation
 * `logIn` ends in. */

const PERSON = { tag: pageTag("[seoType]/[slug]") };

async function openPage(page: Page) {
  // By path: the page asks with a query string.
  await page.route(
    (url) => url.pathname === `/api/nodes/${RAZEM_PERSON}`,
    (route) => route.fulfill({ json: razemNode }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/graph/local/"),
    (route) => route.fulfill({ json: razemGraph() }),
  );
  await logIn(page, USERS.normal, `/entity/person/${RAZEM_PERSON}`);
  await expect(page.locator("h1")).toHaveText("Jacek Przykładowy", {
    timeout: 30_000,
  });
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
}

test("kolor-razem-naglowek", PERSON, async ({ page }) => {
  test.setTimeout(120_000);
  await openPage(page);

  const head = page.locator(".v-card-title", { has: page.locator("h1") });
  await expect(head.getByText("Razem", { exact: true })).toBeVisible();
  await expect(head).toHaveScreenshot("kolor-razem-naglowek.png");
});

test("kolor-razem-graf-pasek", PERSON, async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== "visual-desktop",
    "the phone keeps the graph behind a button, so there is no bar",
  );
  test.setTimeout(120_000);
  await openPage(page);

  // The bar alone: the canvas settles somewhere slightly different every run.
  const bar = page.locator("[data-testid='graph-panel'] .graph-panel__bar");
  await expect(
    bar.locator("[data-testid='graph-legend']").getByText("Razem"),
  ).toBeVisible({ timeout: 30_000 });
  await expect(bar).toHaveScreenshot("kolor-razem-graf-pasek.png");
});
