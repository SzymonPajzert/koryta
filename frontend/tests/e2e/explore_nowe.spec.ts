import { test, expect } from "@playwright/test";
import { waitForLoginFormHydrated } from "./helpers/login";
import { logIn, USERS } from "./helpers/auth";

test.describe("Eksploruj Nowe", () => {
  test("displays data when logged in as admin on dev:prod-data", async ({
    page,
  }) => {
    // 1. Go to login page with redirect to target page
    await page.goto("/login?redirect=/eksploruj/nowe");

    // Wait for Vue hydration to complete before filling inputs
    await waitForLoginFormHydrated(page);

    // 2. Fill credentials for seeded admin
    await page.locator("input#email").fill("admin@koryta.pl");
    await page.locator("input#password").fill("password123");

    // 3. Submit login
    await page.locator('button[type="submit"]').click({ force: true });

    // Wait for the client-side redirect to /eksploruj/nowe. Not the whole
    // url: once the queue answers, it names the person on screen.
    await page.waitForURL(/\/eksploruj\/nowe(\?|$)/, { timeout: 15000 });

    // Wait for hydration
    await expect(page.locator(".v-main")).toBeVisible();

    // The table shows a progress bar while loading
    await expect(page.locator(".v-data-table__progress")).not.toBeVisible({
      timeout: 15000,
    });

    // Wait for table body rows to appear
    const firstRowName = page
      .locator(".table-card tbody tr:first-child .text-primary")
      .first();

    // Assert that we see at least one person in the list
    await expect(firstRowName).toBeVisible({ timeout: 15000 });

    // Assert that it actually contains text
    const nameText = await firstRowName.innerText();
    expect(nameText.length).toBeGreaterThan(0);

    // The queue opens on the most recent hires above the default threshold,
    // which is the state no filter writes into the url. What the url holds is
    // the person on screen.
    await expect(page.getByLabel("Min. suma głosów")).toHaveValue("3");
    await expect
      .poll(() => [...new URL(page.url()).searchParams.keys()])
      .toEqual(["osoba"]);

    // The other order is still reachable, and says so in the url so the choice
    // survives a reload.
    await page
      .getByRole("button", { name: "Najwyżej oceniane" })
      .click({ force: true });
    await page.waitForURL(/order=votes/);
    await expect(page.getByLabel("Min. suma głosów")).toHaveCount(0);
    await expect(firstRowName).toBeVisible({ timeout: 15000 });
  });

  test("opens from the table's „Pomóż sprawdzać” at once, while the queue is on its way", async ({
    page,
  }) => {
    await logIn(page, USERS.admin, "/eksploruj/tabela");
    const link = page.getByRole("link", { name: "Pomóż sprawdzać" });
    await expect(link).toBeVisible({ timeout: 30_000 });

    // The queue is held back until its page has shown, as a slow /api/nodes
    // holds it for a reader working through a big category.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/api\/nodes\?type=person/, async (route) => {
      await held;
      await route.continue().catch(() => {});
    });

    // Marked, so the test fails on a full page load, which never waited.
    await page.evaluate(() => {
      (window as { queueMark?: boolean }).queueMark = true;
    });
    await link.click();

    await expect(page).toHaveURL(/\/eksploruj\/nowe/);
    await expect(page.getByTestId("queue-brief")).toBeVisible();
    await expect(page.locator(".table-card")).toContainText("Ładowanie...");
    expect(
      await page.evaluate(() => (window as { queueMark?: boolean }).queueMark),
    ).toBe(true);

    release();
    await expect(page.locator(".table-card")).not.toContainText(
      "Ładowanie...",
      { timeout: 30_000 },
    );
  });
});
