import { expect, type Locator, type Page } from "@playwright/test";

/** How much of an open `v-select` menu a shot keeps, from its left edge.
 *
 * The menu is as wide as the widest option its virtual list has rendered, and
 * which options those are depends on timing. The „Typ podmiotu” menu comes out
 * 316.8 px wide with „Przychodnie i opieka ambulatoryjna” out of the list and
 * 318.1 px with it in, so a shot of the whole box would be a pixel or two wider
 * on one run than on the next. Every option shown ends inside this strip, and
 * the strip stops before the menu's rounded corner. */
const STRIP = 312;

/** Opens „Typ podmiotu” in the queue's `filters` and returns its list, with
 * the picked row in sight.
 *
 * Not before the progress bar above them has its counts. They push the field
 * down, and the list is made as tall as the room under the field when it opens.
 *
 * The list scrolls to the picked row by itself, but on a busy machine Vuetify
 * now and then draws it again after that and leaves it at the top. Then it is
 * closed and opened once more. */
export async function openCategoryMenu(page: Page, filters: Locator) {
  await expect(
    page.getByTestId("explore-progress").getByText(/sprawdzono \d+ z/),
  ).toBeVisible({ timeout: 30_000 });

  const field = filters.locator(".v-select", { hasText: "Typ podmiotu" });
  const menu = page.getByRole("listbox");
  const picked = menu.getByRole("option", { selected: true }).first();
  await expect(async () => {
    if (await menu.isVisible()) {
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
    await field.click();
    // Not `toBeVisible`, which is true of a row scrolled out of sight.
    await expect(picked).toBeInViewport({ timeout: 3_000 });
    await page.waitForTimeout(1_000);
    await expect(picked).toBeInViewport({ timeout: 1 });
  }).toPass();
  return menu;
}

/** Shoots the open menu `menu` (its listbox) as a fixed-width strip. */
export async function expectSelectMenuShot(
  page: Page,
  menu: Locator,
  name: string,
) {
  // The menu scales in through an inline transition, which the class check in
  // the specs' `settle` does not see, and its box is smaller until it ends.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
  // The list draws the rows by the picked one first and the rest a frame or
  // more later. Until then the menu is only as wide as its field, and the
  // strip would take in the page behind it.
  await expect
    .poll(async () => (await menu.boundingBox())?.width ?? 0)
    .toBeGreaterThanOrEqual(STRIP + 4);
  const box = (await menu.boundingBox())!;
  await expect(page).toHaveScreenshot(name, {
    clip: {
      x: Math.round(box.x),
      y: Math.round(box.y),
      width: STRIP,
      height: Math.round(box.height),
    },
  });
}
