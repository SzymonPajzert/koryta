import { expect, type Page } from "@playwright/test";

/** Waits until the home map has its outline, which comes in a file of its own
 * (app/utils/polandOutline.ts). Before that every shape is in the page, and
 * empty: a shot taken then is of no map. */
export async function mapDrawn(page: Page) {
  const shape = page.locator(".poland-map-container svg use").first();
  await expect
    .poll(() => shape.evaluate((use: SVGUseElement) => use.getBBox().width))
    .toBeGreaterThan(0);
}
