import { expect, type Locator, type Page } from "@playwright/test";

/** Get a page ready for a `fullPage` shot, after the clicks that set it up.
 *
 * A full-page shot draws each fixed or sticky element once, wherever the
 * window was when it was taken, and a click scrolls what it opens into view,
 * so the window goes back to the top first.
 *
 * And nothing may still be opening. `v-expand-transition` holds a row's panel
 * at a whole number of pixels while it runs and only then lets it take its
 * real height, 538.4375px for the open row on /qa on a phone. A shot taken on
 * the wrong side of that came out a pixel short, along with everything below
 * the panel. `toBeVisible()` on the panel passes on the transition's first
 * frame, so this waits for Vue to take the transition's classes off. */
export async function readyForFullPage(page: Page) {
  await expect(
    page.locator('[class*="-enter-active"], [class*="-leave-active"]'),
  ).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.evaluate(() => document.fonts.ready);
}

/** Shoots a slice of the page: from the top of `first` to the end of `last`,
 * as wide as the window, wherever on the page the two stand. */
export async function expectSliceShot(
  page: Page,
  first: Locator,
  last: Locator,
  name: string,
) {
  // A button that was clicked is drawn darker under the pointer, and until the
  // click's ripple has played out.
  await page.mouse.move(0, 0);
  await expect(page.locator(".v-ripple__animation")).toHaveCount(0);
  await readyForFullPage(page);
  // Page coordinates: `readyForFullPage` has the window back at the top.
  const top = (await first.boundingBox())!;
  const bottom = (await last.boundingBox())!;
  await expect(page).toHaveScreenshot(name, {
    fullPage: true,
    timeout: 20_000,
    clip: {
      x: 0,
      y: top.y,
      width: page.viewportSize()!.width,
      height: bottom.y + bottom.height - top.y,
    },
  });
}
