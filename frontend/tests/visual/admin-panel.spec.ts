import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { freezeClock } from "./clock";
import { adminSummary, answerWaiting } from "./fixtures/adminWaiting";
import { readingActivity } from "./fixtures/activityReadings";
import { readyForFullPage } from "./fullPage";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** /admin, opening with „Czekają na odpowiedź”: who waits for an answer, the
 * longest first, as round czekaja-naglowki-i-qa-r1 approved it on 2026-12-31.
 *
 * Nothing in the seed waits, so all the page asks for is answered from
 * ./fixtures/adminWaiting.ts. It is rendered in the browser only (`ssr: false`
 * on /admin/**), which is what lets a route handler answer it, and the clock
 * is frozen so that each wait reads the same every day. */

const PANEL = { tag: pageTag("admin/index") };

test("panel", PANEL, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await freezeClock(page);
  await answerWaiting(page);
  await page.route("**/api/admin/summary**", (route) =>
    route.fulfill({ json: adminSummary }),
  );
  await page.route("**/api/stats/activity**", (route) =>
    route.fulfill({ json: { ...readingActivity, identified: true } }),
  );
  await logIn(page, USERS.admin, "/admin");

  // Eight of the ten, and the names looked up for them.
  await expect(page.locator("[data-waiting-person]")).toHaveCount(8, {
    timeout: 30_000,
  });
  await expect(page.locator("[data-waiting-all]")).toHaveText(
    "Pokaż wszystkich (10)",
  );
  await expect(page.locator('[data-waiting-person="wizcz1"]')).toContainText(
    "Barbara Przykładowa",
  );
  await expect(page.getByText("Brakuje kadencji")).toBeVisible();
  await expect(page.getByText("Uczestnik #1", { exact: true })).toBeVisible();
  await expect(page.getByText("Nowi administratorzy")).toBeVisible();

  // Off the rows: the pointer is left where the sign-in button was.
  await page.mouse.move(0, 0);
  await readyForFullPage(page);
  await expect(page).toHaveScreenshot("panel.png", { fullPage: true });

  await expectFitsThePhone(page, testInfo);
});
