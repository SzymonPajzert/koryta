import { test, expect } from "@playwright/test";
import { logIn, USERS } from "./helpers/auth";

test.describe("Wniosek RODO", () => {
  test("osoba składa wniosek na /rodo, a właściciel widzi go na /admin/opinie", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    const message = `Sprzeciw z testu ${Date.now()}`;

    await page.goto("/rodo");
    const submit = page.locator("[data-rodo-submit]");
    const objection = page
      .locator("[data-rodo-types] .v-chip")
      .filter({ hasText: "Sprzeciw" });
    await expect(submit).toBeVisible({ timeout: 30_000 });
    // Retried: what is typed before the form hydrates does not count.
    await expect(async () => {
      // A second click would take the choice back.
      if (!(await objection.getAttribute("class"))?.includes("type--on"))
        await objection.click();
      await page.getByLabel("Kogo dotyczy wniosek").fill("Jan Testowy");
      await page.getByLabel("E-mail do odpowiedzi").fill("jan@example.com");
      await page.locator("[data-rodo-message] textarea").first().fill(message);
      await expect(submit).toBeEnabled({ timeout: 1000 });
    }).toPass({ timeout: 30_000 });
    await submit.click();
    await expect(page.locator("[data-rodo-sent]")).toContainText(
      "jan@example.com",
      { timeout: 30_000 },
    );

    await logIn(page, USERS.admin, "/admin/opinie");
    await expect(page.locator('[data-section="requests"]')).toBeVisible({
      timeout: 30_000,
    });
    const row = page.locator("[data-report-row]", { hasText: message });
    await expect(row).toBeVisible();
    await expect(row).toContainText("Sprzeciw");
  });
});
