import { readFileSync } from "node:fs";
import { test, expect } from "./test";
import { readyForElementShot } from "./elementShot";
import { openInApp } from "./openInApp";
import { pageTag } from "./pageTags";
import { publicPayPeople, summarisePay } from "../../shared/coalitionPay";
import {
  PAY_FIXTURE_COMPANIES,
  PAY_FIXTURE_PEOPLE,
} from "./fixtures/coalitionPay";

/** The home explorer's 2025 pay panel, as picked on board rounds
 * zarobki-2025-r1 to r5 (decisions on 2026-11-30): the total and the facts,
 * the mosaic of who took how much (the party bar on a phone), the party
 * table, the ranking in the side column, the whole list searched, and the
 * card a name opens, with the figure's proof.
 *
 * From a frozen slice of the data (fixtures/coalitionPay.ts), answered in the
 * browser: the real figures are edited by hand, and `/` is server rendered
 * and cached, so the page is opened from another with its payload refused. */
const SUMMARY = summarisePay(
  publicPayPeople(PAY_FIXTURE_PEOPLE),
  PAY_FIXTURE_COMPANIES,
);

const CROPS: Record<string, Buffer> = {
  "fixture-report": readFileSync(
    new URL("./fixtures/pay/fixture-report.webp", import.meta.url),
  ),
  "fixture-declaration": readFileSync(
    new URL("./fixtures/pay/fixture-declaration.webp", import.meta.url),
  ),
};

test.describe("home pay panel", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/_payload.json**", (route) => route.abort());
    await page.route("**/api/pay-2025**", (route) =>
      route.fulfill({ json: SUMMARY }),
    );
    await page.route("**/api/pay-evidence/**", (route) => {
      const id = new URL(route.request().url()).pathname.split("/").at(-1)!;
      return CROPS[id]
        ? route.fulfill({ body: CROPS[id], contentType: "image/webp" })
        : route.fulfill({ status: 404 });
    });
    await openInApp(page, "/");
  });

  test("home-pay", { tag: pageTag("index") }, async ({ page }) => {
    // The panel the page opens on, while the pay week lasts.
    await expect(page.getByTestId("home-pay")).toBeVisible();
    await expect(
      page.getByTestId("home-pay-side").locator(".prow").first(),
    ).toBeVisible();
    await readyForElementShot(page);
    await expect(page.getByTestId("home-explorer")).toHaveScreenshot(
      "home-pay.png",
    );
  });

  test("home-pay-card", { tag: pageTag("index") }, async ({ page }) => {
    // The first name, a documented figure: the card shows its crop.
    await page
      .getByTestId("home-pay-side")
      .locator(".prow__name")
      .first()
      .click();
    const card = page.locator(".payc-sheet");
    await expect(card.locator(".ow-crop__img").first()).toBeVisible();
    await readyForElementShot(page);
    await expect(card).toHaveScreenshot("home-pay-card.png");
  });

  test("home-pay-list", { tag: pageTag("index") }, async ({ page }) => {
    const side = page.getByTestId("home-pay-side");
    await side.getByTestId("home-pay-more").click();
    await side.locator(".payc__search input").fill("pkp");
    await expect(side.locator(".prow")).toHaveCount(3);
    await readyForElementShot(page);
    await expect(side).toHaveScreenshot("home-pay-list.png");
  });
});
