import { expect, type Page } from "@playwright/test";

/** Get a page ready for a shot of one element, after the clicks that set it
 * up: the pointer is taken off whatever it was left over (a hover tint), a
 * row that just opened has to finish its transition (see `readyForFullPage`),
 * and the fonts have to be in. */
export async function readyForElementShot(page: Page) {
  await page.mouse.move(0, 0);
  await expect(
    page.locator('[class*="-enter-active"], [class*="-leave-active"]'),
  ).toHaveCount(0);
  await page.evaluate(() => document.fonts.ready);
}

/** The same for a dialog, which scales in through an inline transition that
 * no class names. */
export async function readyForDialogShot(page: Page) {
  await readyForElementShot(page);
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
}

/** Gives the window the size a round on the design board was drawn at, for a
 * shot of what the round approved: 1440 on a computer, 393 on a phone. */
export async function roundSize(page: Page) {
  await page.setViewportSize(
    page.viewportSize()!.width < 600
      ? { width: 393, height: 852 }
      : { width: 1440, height: 900 },
  );
}
