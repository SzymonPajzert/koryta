import { test, expect } from "@playwright/test";
import { logIn, USERS } from "../helpers/auth";
import { serveDesk } from "../helpers/readingDesk";
import {
  cropDate,
  FIRST_DATE,
  ReadingDesk,
  readerFinds,
  readingCrops,
} from "../../visual/fixtures/declarations";

/** The QA changelog's checks around /oswiadczenia (shared/qa.ts), one test
 * per entry, titled by the entry's id. The crops are the visual suite's
 * synthetic ones; the people snapshot (420 read, 90 waiting) is the seed's. */

test.describe("QA: declarations", () => {
  test("linia-postepu-pod-licznikiem: after a reading the tally ends in a line that opens to its numbers", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const desk = new ReadingDesk(readingCrops(), {
      open: 1284,
      mine: { today: 0, total: 0, found: 0 },
    });
    await serveDesk(page, desk);
    await logIn(page, USERS.normal, "/oswiadczenia");

    const crop = page.getByTestId("declaration-crop-date");
    await expect(crop).toHaveAttribute("src", cropDate(1), { timeout: 30_000 });
    const field = page.getByTestId("declaration-date-input");
    await expect(async () => {
      await field.fill("");
      await field.pressSequentially(FIRST_DATE.replaceAll(".", ""));
      await expect(page.getByTestId("declaration-submit")).toBeVisible({
        timeout: 1_000,
      });
    }).toPass({ timeout: 30_000 });
    await page.getByTestId("declaration-submit").click();
    await expect(crop).toHaveAttribute("src", cropDate(2), { timeout: 30_000 });
    expect(desk.answers).toHaveLength(1);

    const line = page
      .getByTestId("declaration-tally")
      .getByTestId("declaration-progress");
    await expect(line).toBeVisible({ timeout: 30_000 });
    await line.hover();
    const words = page.getByTestId("declaration-progress-legend");
    await expect(words).toBeVisible();
    await expect(words).toHaveText(/gotowe\s*420\s*czekają\s*90/);
    await expect(words).toContainText("Twoje odczyty: 1");
  });

  test("odczyty-oswiadczen-w-statystykach: the ranking opens on „Skany” and the tile leads to /oswiadczenia", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/eksploruj/statystyki");
    // „Skany” is the tab the ranking opens on.
    const readings = page.getByTestId("contributors-tab-readings");
    await expect(readings).toHaveText("Skany", { timeout: 30_000 });
    await expect(readings).toHaveClass(/v-tab--selected/);
    await expect(page.getByTestId("contributors-tab-changes")).toHaveText(
      "Zmiany",
    );

    const tile = page.locator('a[href="/oswiadczenia"]', {
      hasText: "Odczyt oświadczenia",
    });
    await expect(tile).toBeVisible({ timeout: 30_000 });
    await tile.click();
    await expect(page).toHaveURL(/\/oswiadczenia$/);
  });

  test("odczyty-oswiadczen-w-statystykach: /oswiadczenia/znalezione links to the statistics", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const desk = new ReadingDesk(readingCrops(), {
      open: 1284,
      mine: { today: 3, total: 12, found: 3 },
    });
    await serveDesk(page, desk, readerFinds());
    await logIn(page, USERS.normal, "/oswiadczenia/znalezione");
    await expect(
      page.locator('a[href="/eksploruj/statystyki"]').first(),
    ).toBeVisible({ timeout: 30_000 });
  });
});
