import { test, expect } from "@playwright/test";

test("/eksploruj/staz, a page until 2027, leads to /eksploruj", async ({
  page,
}) => {
  // The filter it kept in its address came along in links people sent.
  await page.goto("/eksploruj/staz?zakres=minione", {
    waitUntil: "domcontentloaded",
  });

  await expect(page).toHaveURL(/\/eksploruj(\?|$)/);
  await expect(
    page.getByRole("heading", { name: "Eksploruj dane" }),
  ).toBeVisible();
});
