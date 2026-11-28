import { test, expect } from "./test";
import { nearTauron } from "./fixtures/searchNear";
import { readyForElementShot } from "./elementShot";
import { pageTag } from "./pageTags";

/** The search box's menu when nothing is found, as decided on 2026-11-28:
 * „Nie znaleziono w bazie”, the line on what the list is with its (i), „Lista
 * osób” and the add rows - and where a company is one letter off what was
 * typed, that company under the lead, as a plain row.
 *
 * /api/search answers nothing, and /api/search/near what
 * ./fixtures/searchNear.ts holds. The box sits in the app bar, which every
 * visual test hides, so the shot is of the menu alone; it opens from the
 * hidden field all the same. */

const CASES = [
  { name: "wyszukiwarka-nie-znaleziono", typed: "Zofia Zielińska", near: [] },
  {
    name: "wyszukiwarka-nie-znaleziono-podobne",
    typed: "tauron dystrybcja",
    near: nearTauron,
  },
];

for (const { name, typed, near } of CASES) {
  test(name, { tag: pageTag("o-nas") }, async ({ page }) => {
    await page.route("**/api/search/log", (route) =>
      route.fulfill({ status: 204, body: "" }),
    );
    await page.route("**/api/search?**", (route) =>
      route.fulfill({ json: [] }),
    );
    await page.route("**/api/search/near?**", (route) =>
      route.fulfill({ json: near }),
    );
    await page.goto("/o-nas", { waitUntil: "networkidle" });

    const field = page.locator("input#omni-search");
    await field.click();
    await field.fill(typed);

    const menu = page.locator(".v-overlay--active .v-overlay__content");
    // The add rows come once the answer is in and the box is idle, and a
    // logged out reader's near rows come before that, so the menu is whole by
    // then.
    await expect(menu.getByTestId("omni-search-add-article")).toBeVisible({
      timeout: 30_000,
    });
    await expect(menu.getByTestId("omni-search-miss-lead")).toBeVisible();
    await expect(menu.getByTestId("omni-search-near")).toHaveCount(near.length);

    await readyForElementShot(page);
    // Vuetify fades the menu in by an inline transition the class check in
    // `readyForElementShot` does not see.
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== "running"),
    );
    await expect(menu).toHaveScreenshot(`${name}.png`);
  });
}
