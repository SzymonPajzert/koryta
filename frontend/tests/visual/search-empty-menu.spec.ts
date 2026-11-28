import { test, expect } from "./test";
import { readyForElementShot } from "./elementShot";
import { pageTag } from "./pageTags";

/** The search box's menu with nothing typed: „Lista wszystkich osób”, then
 * the parties and categories as one list, the one finding the most people
 * first (decision on 2026-11-28). The counts are production's of 2026-11-28,
 * which the seed stores as the night's recount would
 * (scripts/searchEntryPeople.ts). The box sits in the app bar, which every
 * visual test hides, so the shot is of the menu alone. */

test("wyszukiwarka-pusta", { tag: pageTag("o-nas") }, async ({ page }) => {
  await page.route("**/api/search/log", (route) =>
    route.fulfill({ status: 204, body: "" }),
  );
  await page.goto("/o-nas", { waitUntil: "networkidle" });

  await page.locator("input#omni-search").click();

  const menu = page.locator(".v-overlay--active .v-overlay__content");
  const titles = menu.locator(".v-list-item-title");
  await expect(titles.first()).toHaveText("Lista wszystkich osób", {
    timeout: 30_000,
  });
  await expect(titles.nth(1)).toHaveText("Skarb Państwa");
  await expect(titles.nth(2)).toHaveText("PiS");

  await readyForElementShot(page);
  // Vuetify fades the menu in by an inline transition the class check in
  // `readyForElementShot` does not see.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
  await expect(menu).toHaveScreenshot("wyszukiwarka-pusta.png");
});
