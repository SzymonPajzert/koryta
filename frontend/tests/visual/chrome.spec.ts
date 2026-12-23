import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { WITH_CHROME } from "./chrome";
import { answerWaiting } from "./fixtures/adminWaiting";

/** The chrome of app/layouts/default.vue on its own: the app bar signed out,
 * the bar with the strip for a signed-in admin, and the footer. Every other
 * test runs without it (./chrome.ts), so a change to a menu or to the footer
 * retakes these and the pages in ./pages.spec.ts with `chrome: true`.
 *
 * All on /crawler, which neither the bar nor the footer links to, so nothing
 * in them is lit. */

const PAGE = "/crawler";

const CHROME = { tag: WITH_CHROME };

const logo = (within: Locator) => within.getByAltText("Koryta.pl");

/** The footer's logo loads lazily, and on a phone it is below the window. */
async function pictureLoaded(img: Locator) {
  await img.scrollIntoViewIfNeeded();
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.naturalWidth))
    .toBeGreaterThan(0);
}

/** The bar and the „Zgłoś” button are fixed, so where they land in the
 * footer's shot depends on the scroll. The `crawler` page shows the button
 * where it sits. */
async function hideFloatingChrome(page: Page) {
  await page.addStyleTag({
    content: ".v-app-bar, .feedback-fab { visibility: hidden !important; }",
  });
}

test("pasek", CHROME, async ({ page }) => {
  await page.goto(PAGE);
  const bar = page.locator(".v-app-bar");
  await pictureLoaded(logo(bar));

  await expect(bar).toHaveScreenshot("pasek.png");
});

/** Signs in as an admin others wait for, and hands back their „Admin”: the
 * number on it is ./fixtures/adminWaiting.ts's, since in the seed nobody
 * waits. */
async function adminButton(page: Page) {
  await answerWaiting(page);
  await logIn(page, USERS.admin, PAGE);
  const admin = page
    .locator(".user-toolbar")
    .getByRole("button", { name: "Admin" });
  await expect(admin.locator("[data-admin-waiting]")).toHaveText("235", {
    timeout: 30_000,
  });
  await pictureLoaded(logo(page.locator(".v-app-bar")));
  // Off the strip: the pointer is left where the sign-in button was.
  await page.mouse.move(0, 0);
  return admin;
}

/** The band from the top of the window down to the end of `last`, once it has
 * stopped moving: a menu or a tooltip that is still opening is smaller than it
 * is going to be. */
async function bandDownTo(page: Page, last: Locator) {
  await expect(last).toBeVisible();
  await expect(page.locator('[class*="-enter-active"]')).toHaveCount(0);
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
  const box = (await last.boundingBox())!;
  return {
    x: 0,
    y: 0,
    width: page.viewportSize()!.width,
    height: Math.ceil(box.y + box.height),
  };
}

/** The bar and the strip as one band, as a reader only ever sees them
 * together. An admin's strip has every button a strip can have; anybody
 * else's lacks „Admin”. */
test("pasek-zalogowany", CHROME, async ({ page }) => {
  test.setTimeout(120_000);
  await adminButton(page);

  await expect(page).toHaveScreenshot("pasek-zalogowany.png", {
    clip: await bandDownTo(page, page.locator(".user-toolbar")),
  });
});

/** What the number on „Admin” counts: a tooltip for a pointer, and the open
 * menu for a phone, that has none. All that lies behind the two, the footer
 * included, is taken away, so that a change to it does not retake them. */
const alone = (page: Page) =>
  page.addStyleTag({
    content: ".v-main > :not(.user-toolbar) { visibility: hidden !important; }",
  });

test("pasek-czeka-dymek", CHROME, async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "visual-mobile", "a phone cannot hover");
  test.setTimeout(120_000);
  const admin = await adminButton(page);
  await alone(page);

  await admin.hover();
  const tip = page.locator(".admin-waiting-tip");
  await expect(tip).toContainText("187 propozycji");
  await expect(page).toHaveScreenshot("pasek-czeka-dymek.png", {
    clip: await bandDownTo(page, tip),
  });
});

test("pasek-czeka-menu", CHROME, async ({ page }) => {
  test.setTimeout(120_000);
  const admin = await adminButton(page);
  await alone(page);

  await admin.click();
  const list = page.locator(".user-toolbar-menu .v-list");
  await expect(list).toContainText("248 decyzji");
  await page.mouse.move(0, 0);
  await expect(page).toHaveScreenshot("pasek-czeka-menu.png", {
    clip: await bandDownTo(page, list),
  });
});

test("stopka", CHROME, async ({ page }) => {
  await page.goto(PAGE);
  const footer = page.locator(".v-main > .v-footer");
  await pictureLoaded(logo(footer));
  await hideFloatingChrome(page);

  await expect(footer).toHaveScreenshot("stopka.png");
});
