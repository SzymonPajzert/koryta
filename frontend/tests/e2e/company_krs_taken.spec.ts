import { test, expect } from "@playwright/test";
import { logIn, USERS } from "./helpers/auth";
import { omniSearchFor } from "./helpers/omniSearch";

test("a new institution with a KRS number the site has is turned down with a link to its page", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await logIn(page, USERS.normal, "/");
  const add = page.locator('[data-testid="omni-search-add-place"]');
  await omniSearchFor(page, "Spolka Nieistniejaca Testowa", add);
  await add.click();

  const dialog = page.locator(
    '.v-dialog:has-text("Zaproponuj dodanie instytucji")',
  );
  await expect(dialog).toBeVisible({ timeout: 20_000 });
  // Orlen's, seeded as 0000357114, typed without its zeros.
  await dialog.getByLabel("Numer KRS").fill("357114");
  await dialog.getByRole("button", { name: "Zaproponuj", exact: true }).click();

  await expect(dialog.locator(".v-alert")).toContainText(
    "Ten numer KRS ma już strona „Orlen”.",
    { timeout: 30_000 },
  );
  await dialog.getByRole("link", { name: "Otwórz tę stronę" }).click();
  await expect(page).toHaveURL(/\/instytucja\/orlen-2$/, { timeout: 30_000 });
  await expect(dialog).toBeHidden();
});
