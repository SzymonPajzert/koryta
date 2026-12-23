import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { readyForElementShot } from "./elementShot";
import { personSuccessions } from "./fixtures/personSuccessions";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** „Zmiany na stanowisku” on a person's page: folded as every reader finds it,
 * and opened (board round successions-in-browser-r1, picked 2026-12-23). The
 * browser asks for the answer on the click, so the handler here gives it on a
 * page the server drew. */

const SLUG = { tag: pageTag("[seoType]/[slug]") };

async function openPerson(page: Page) {
  await page.route(
    (url) => url.pathname === "/api/edges/successions",
    (route) => route.fulfill({ json: personSuccessions }),
  );
  await page.goto("/osoba/jan-kowalski-1");
  const section = page.getByTestId("person-successions");
  await expect(section).toBeVisible({ timeout: 30_000 });
  return section;
}

test("osoba-zmiany-zwiniete", SLUG, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const section = await openPerson(page);

  await expect(section.getByTestId("person-successions-open")).toHaveText(
    "Pokaż zmiany",
  );
  await readyForElementShot(page);
  await expect(section).toHaveScreenshot("osoba-zmiany-zwiniete.png");

  await expectFitsThePhone(page, testInfo);
});

test("osoba-zmiany-otwarte", SLUG, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const section = await openPerson(page);

  const open = section.getByTestId("person-successions-open");
  // Retried as a whole: a click before Vue has attached the listener is
  // dropped.
  await expect(async () => {
    if (await open.isVisible()) await open.click({ timeout: 2_000 });
    await expect(section.locator("article")).toHaveCount(2, { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await expect(
    section.getByTestId("person-successions-coverage"),
  ).toContainText("1 z 2 powiązań");

  await readyForElementShot(page);
  await expect(section).toHaveScreenshot("osoba-zmiany-otwarte.png");

  await expectFitsThePhone(page, testInfo);
});
