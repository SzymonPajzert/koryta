import { test, expect } from "./test";
import { nameInPowiat } from "../../shared/teryt";
import { readyForElementShot } from "./elementShot";
import { pageTag } from "./pageTags";

/** The search box's menu with two gminy of one name, told apart by the powiat
 * in brackets (decision on 2026-12-24). The seed has no gmina, so the route
 * handler answers as /api/search does. The box sits in the app bar, which
 * every visual test hides, so the shot is of the menu alone. */

const NAME = "Gmina Piaski";
const HITS = [
  { teryt: "3004052", powiat: "Powiat gostyński" },
  { teryt: "0617033", powiat: "Powiat świdnicki (Świdnik)" },
].map(({ teryt, powiat }) => ({
  id: `teryt${teryt}`,
  name: NAME,
  label: nameInPowiat(NAME, powiat),
  type: "region",
  published: true,
}));

test(
  "wyszukiwarka-gminy-o-jednej-nazwie",
  { tag: pageTag("o-nas") },
  async ({ page }) => {
    await page.route("**/api/search/log", (route) =>
      route.fulfill({ status: 204, body: "" }),
    );
    await page.route("**/api/search?**", (route) =>
      route.fulfill({ json: HITS }),
    );
    await page.goto("/o-nas", { waitUntil: "networkidle" });

    const field = page.locator("input#omni-search");
    await field.click();
    await field.fill("gmina piaski");

    const menu = page.locator(".v-overlay--active .v-overlay__content");
    // The add rows come once the answer is in and the box is idle, so the
    // menu is whole by then.
    await expect(
      menu.locator('[data-testid="omni-search-add-person"]'),
    ).toBeVisible({ timeout: 30_000 });
    const titles = menu.locator(".v-list-item-title");
    await expect(titles.nth(0)).toHaveText("Gmina Piaski (powiat gostyński)");
    await expect(titles.nth(1)).toHaveText("Gmina Piaski (powiat świdnicki)");

    await readyForElementShot(page);
    // Vuetify fades the menu in by an inline transition the class check in
    // `readyForElementShot` does not see.
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== "running"),
    );
    await expect(menu).toHaveScreenshot(
      "wyszukiwarka-gminy-o-jednej-nazwie.png",
    );
  },
);
