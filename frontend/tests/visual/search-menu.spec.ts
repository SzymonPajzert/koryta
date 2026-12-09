import { test, expect } from "./test";
import { searchLineHits } from "./fixtures/searchLine";
import { readyForElementShot } from "./elementShot";
import { pageTag } from "./pageTags";

/** The home page's search box with its results, on a phone whose keyboard is
 * up and on a short laptop: the menu stays under the field, as tall as the
 * room there, and its rows scroll inside it. Approved on the design board
 * (search-menu-cls-r1, 2026-12-23). That nothing moves as they arrive is
 * tests/e2e/layout_shift.spec.ts. */

/** What a phone's keyboard, or a laptop's own bars, leave of the window. */
const WINDOW = {
  "visual-mobile": { width: 375, height: 420 },
  "visual-desktop": { width: 1366, height: 657 },
} as const;

test(
  "wyszukiwarka-pod-polem",
  { tag: pageTag("index") },
  async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const window = WINDOW[testInfo.project.name as keyof typeof WINDOW];
    await page.setViewportSize(window);
    await page.route("**/api/search/log", (route) =>
      route.fulfill({ status: 204, body: "" }),
    );
    await page.route("**/api/search?**", (route) =>
      route.fulfill({ json: searchLineHits }),
    );
    await page.goto("/", { waitUntil: "networkidle" });

    const input = page.locator("input#omni-search");
    await input.click();
    await input.fill("jan kow");
    const menu = page.locator(".v-overlay--active .v-autocomplete__content");
    // The add rows come once the answer is in and the rows are laid out, so
    // the menu is whole by then. Out of its sight here, under the results.
    await expect(
      menu.locator('[data-testid="omni-search-add-person"]'),
    ).toBeAttached({ timeout: 30_000 });

    await readyForElementShot(page);
    // Vuetify fades the menu in by an inline transition the class check in
    // `readyForElementShot` does not see.
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== "running"),
    );
    // The field and the menu, whichever way they stand, and nothing of the
    // page under the menu, whose figures move with the data.
    const field = (await page.locator(".omni-search").boundingBox())!;
    const box = (await menu.boundingBox())!;
    const top = Math.min(field.y, box.y);
    const left = Math.min(field.x, box.x);
    const right = Math.max(field.x + field.width, box.x + box.width);
    const bottom = Math.max(field.y + field.height, box.y + box.height);
    await expect(page).toHaveScreenshot("wyszukiwarka-pod-polem.png", {
      clip: {
        x: Math.round(left),
        y: Math.round(top),
        width: Math.round(right - left),
        height: Math.round(bottom - top),
      },
    });
  },
);
