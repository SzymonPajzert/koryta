import { expect, type Locator, type Page } from "@playwright/test";

/** Type `query` into the header search and wait for `expected` to show up.
 *
 * The suite runs against the dev server, where hydration takes a few seconds
 * and vite may reload the page under a test. Retrying the whole interaction
 * rides that out.
 *
 * Retyping also re-issues the query, which is what a caller waiting on
 * something that is still being written wants: the menu only searches when the
 * search term changes, so waiting longer on a menu that already answered would
 * wait forever. Give those a `timeout` that covers the write. */
export async function omniSearchFor(
  page: Page,
  query: string,
  expected: Locator,
  timeout = 20_000,
) {
  const input = page.locator("input#omni-search");

  await expect(async () => {
    await input.click();
    // Clear first - re-filling the value the DOM already holds emits no input
    // event, so a lost fill would never be retried.
    await input.fill("");
    await input.fill(query);
    await expect(expected).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout });
}

/** Open the header search with no query and wait for its menu to appear.
 *
 * Same hydration race as `omniSearchFor`: before Vue takes over, the click
 * lands on an inert input and opens nothing, so the click is what has to be
 * retried. Waiting for `networkidle` instead does not work - the page keeps
 * Firestore listeners open for as long as it is on screen, so the network
 * never goes quiet. Clicking a live autocomplete toggles its menu, so a retry
 * only clicks again while the menu is still shut. */
export async function openOmniSearch(page: Page, menu: Locator) {
  const input = page.locator("input#omni-search");

  await expect(async () => {
    if (!(await menu.isVisible())) {
      await input.click();
    }
    await expect(menu).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 30_000 });
}
