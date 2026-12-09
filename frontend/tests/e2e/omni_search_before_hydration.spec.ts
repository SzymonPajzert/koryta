import { test, expect, type Page } from "@playwright/test";

/** Whether Nuxt is done hydrating, which it starts only once its scripts are
 * in. */
const hydrated = () => {
  const { useNuxtApp } = window as unknown as {
    useNuxtApp?: () => { isHydrating: boolean };
  };
  return useNuxtApp?.().isHydrating === false;
};

/** Opens `path` as a slow phone shows it at first, drawn and with no scripts
 * yet, and returns what lets the scripts in. */
async function openWithoutScripts(page: Page, path: string) {
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route("**/*", async (route) => {
    if (route.request().resourceType() === "script") await held;
    await route.continue();
  });
  // Not "domcontentloaded", which waits for the scripts.
  await page.goto(path, { waitUntil: "commit" });
  return release;
}

test.describe("a search box clicked before the page hydrates", () => {
  // The home page has a box of its own, every other page the one in the bar.
  for (const path of ["/", "/eksploruj/tabela"]) {
    test.describe(`on ${path}`, () => {
      test("opens its menu for what is typed after", async ({ page }) => {
        const release = await openWithoutScripts(page, path);
        const input = page.locator("input#omni-search");
        await input.click();
        expect(await page.evaluate(hydrated)).toBe(false);

        release();
        await page.waitForFunction(hydrated);
        await expect(input).toBeFocused();
        // To the page, not to the input, which would focus it again.
        await page.keyboard.type("Jan Kow");

        await expect(
          page.locator(".v-overlay--active .v-list-item", {
            hasText: "Jan Kowalski",
          }),
        ).toBeVisible();
      });

      test("searches for what is typed before", async ({ page }) => {
        const release = await openWithoutScripts(page, path);
        const input = page.locator("input#omni-search");
        await input.click();
        await page.keyboard.type("Jan Kow");
        expect(await page.evaluate(hydrated)).toBe(false);

        release();
        await page.waitForFunction(hydrated);
        await expect(
          page.locator(".v-overlay--active .v-list-item", {
            hasText: "Jan Kowalski",
          }),
        ).toBeVisible();
        await expect(input).toHaveValue("Jan Kow");
      });
    });
  }

  test("opens its menu between the field and a phone's keyboard", async ({
    page,
  }) => {
    // The keyboard is up by then, so no change of the window tells the box.
    await page.setViewportSize({ width: 375, height: 420 });
    const release = await openWithoutScripts(page, "/");
    await page.locator("input#omni-search").click();
    await page.keyboard.type("Jan Kow");
    expect(await page.evaluate(hydrated)).toBe(false);

    release();
    const menu = page.locator(".v-overlay--active .v-autocomplete__content");
    await expect(
      menu.locator(".v-list-item", { hasText: "Jan Kowalski" }).first(),
    ).toBeVisible();
    const field = (await page.locator(".omni-search").boundingBox())!;
    await expect
      .poll(async () => (await menu.boundingBox())?.y)
      .toBeGreaterThanOrEqual(field.y + field.height - 1);
    const box = (await menu.boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(420 - 11);
    expect(box.width).toBe(375 - 24);
  });
});
