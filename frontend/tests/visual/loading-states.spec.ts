import { test, expect } from "./test";
import { pageTag } from "./pageTags";
import { readyForElementShot } from "./elementShot";

/** What a page shows while a part of it is still on its way (decision on
 * 2026-12-03). Each holds the place of what is coming, so the page does not
 * move when it lands; tests/e2e/layout_shift.spec.ts counts that, and this
 * keeps the look. Every other shot in the suite waits for the data, so none
 * of them has these.
 *
 * The request each part waits for is held for the whole test, so the shot is
 * of the waiting state and not of a race with the answer. */

const PERSON = "/osoba/jan-kowalski-1";

test.describe("Ładowanie", () => {
  /** The graph's place before its first answer: the panel's frame, with the
   * bar and foot tinted on a computer, the border only on a phone, where the
   * graph waits behind its button. */
  test(
    "graf-czeka",
    { tag: pageTag("[seoType]/[slug]") },
    async ({ page }, testInfo) => {
      test.setTimeout(120_000);
      await page.route(/\/api\/graph\/local\//, () => {});
      await page.goto(PERSON);

      const panel = page.locator(".graph-section .graph-panel");
      if (testInfo.project.name === "visual-mobile") {
        const button = page.getByRole("button", {
          name: "Pokaż graf powiązań",
        });
        // Clicked again until it takes: until the page has hydrated a click
        // reaches nothing.
        await expect(async () => {
          if (await button.isVisible()) await button.click();
          await expect(panel).toBeAttached({ timeout: 2_000 });
        }).toPass({ timeout: 30_000 });
      } else {
        await expect(panel).toBeAttached({ timeout: 30_000 });
      }

      await readyForElementShot(page);
      await expect(page.locator(".graph-section")).toHaveScreenshot(
        "graf-czeka.png",
      );
    },
  );

  /** The table before its first rows: the query bar and one loading row as
   * tall as the screen, with what sits under the table waiting for them. */
  test(
    "tabela-czeka-na-wiersze",
    { tag: pageTag("eksploruj/tabela") },
    async ({ page }) => {
      test.setTimeout(120_000);
      await page.route(/\/api\/nodes(\?|$)/, () => {});
      await page.goto("/eksploruj/tabela");

      await expect(
        page.locator(".table-card .v-data-table-rows-loading"),
      ).toBeVisible({ timeout: 30_000 });
      await readyForElementShot(page);
      await expect(page).toHaveScreenshot("tabela-czeka-na-wiersze.png");
    },
  );
});
