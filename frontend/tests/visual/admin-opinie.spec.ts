import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { freezeClock } from "./clock";
import { feedbackReports } from "./fixtures/feedbackReports";
import { readyForFullPage } from "./fullPage";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** /admin/opinie, the reports people sent, as the team works through them:
 * the ones nobody has placed yet, the queue, and the closed ones folded away,
 * with one report open.
 *
 * The seed has no reports - it clears the collection - so the list is
 * answered from ./fixtures/feedbackReports.ts. The page is rendered in the
 * browser only (`ssr: false` on /admin/**), which is what lets a route handler
 * answer it, and the clock is frozen so each row's age reads the same every
 * day. */

const OPINIE = { tag: pageTag("admin/opinie") };

test("opinie", OPINIE, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await freezeClock(page);
  await page.route("**/api/feedback/list**", (route) =>
    route.fulfill({
      json: { feedback: feedbackReports, openTruncated: false },
    }),
  );
  await logIn(page, USERS.admin, "/admin/opinie");

  // A report only the fixture has, so a run that drew the empty seed fails
  // here instead of banking „Nic jeszcze nie wpłynęło”.
  const report = page.locator("#fb-wizfb4");
  await expect(report).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("#fb-wizfb1")).toBeVisible();

  // The report sent from /qa, open: the row carries the entry it was written
  // about, and the open row is where the status and the note are set.
  await report.locator("[data-row-toggle]").click();
  await expect(report.locator("[data-row-panel]")).toBeVisible();

  await readyForFullPage(page);
  await expect(page).toHaveScreenshot("opinie.png", { fullPage: true });

  await expectFitsThePhone(page, testInfo);
});

/** Where „Czekają na odpowiedź” on /admin leads: one writer's reports and how
 * many there are, with the way back to everybody's. */
test("opinie-jednej-osoby", OPINIE, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await freezeClock(page);
  const hers = ["wizfb2", "wizfb3", "wizfb5"];
  await page.route("**/api/feedback/list**", (route) =>
    route.fulfill({
      json: {
        feedback: feedbackReports.map((report) =>
          hers.includes(report.id!)
            ? { ...report, userUid: "wizautorka" }
            : report,
        ),
        openTruncated: false,
      },
    }),
  );
  await page.route("**/api/users/lookup**", (route) =>
    route.fulfill({
      json: {
        users: {
          wizautorka: {
            displayName: "Barbara Przykładowa",
            email: null,
            photoURL: null,
          },
        },
      },
    }),
  );
  await logIn(page, USERS.admin, "/admin/opinie?author=wizautorka");

  await expect(page.locator("[data-report-row]")).toHaveCount(2, {
    timeout: 30_000,
  });
  await expect(page.locator("[data-author-filter]")).toContainText(
    "Barbara Przykładowa",
  );

  // Off the rows: the pointer is left where the sign-in button was.
  await page.mouse.move(0, 0);
  await readyForFullPage(page);
  await expect(page).toHaveScreenshot("opinie-jednej-osoby.png", {
    fullPage: true,
  });

  await expectFitsThePhone(page, testInfo);
});
