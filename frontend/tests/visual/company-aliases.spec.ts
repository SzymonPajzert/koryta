import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { pageTag } from "./pageTags";
import { readyForElementShot } from "./elementShot";
import { logIn, USERS } from "../e2e/helpers/auth";
import { expectFitsThePhone } from "./phoneWidth";

/** A company's other names in the three places that draw them: bare under its
 * register name in the search box (decision on 2026-11-28), under the heading
 * of its own page, and as chips in „Zaproponuj zmianę”.
 *
 * The companies are made up. One name is longer than a phone is wide: cut at
 * its end in the search box and on its chip, wrapped on the page. */

const LONG = "Wojewódzkie Przedsiębiorstwo Testów i Pomiarów w Testowie SA";

test("wyszukiwarka-inna-nazwa", { tag: pageTag("o-nas") }, async ({ page }) => {
  await page.route("**/api/search/log", (route) =>
    route.fulfill({ status: 204, body: "" }),
  );
  // What /api/search sends: `alias` only where the name does not answer.
  await page.route("**/api/search?**", (route) =>
    route.fulfill({
      json: [
        {
          id: "wzt",
          name: "WOJEWÓDZKI ZAKŁAD TESTOWY (Testów)",
          type: "place",
          published: true,
          alias: "WZT",
        },
        {
          id: "pomiary",
          name: "PRZEDSIĘBIORSTWO TESTÓW I POMIARÓW (Testowo)",
          type: "place",
          published: true,
          alias: `WZT, dawniej ${LONG}`,
        },
        {
          id: "serwis",
          name: "WZT SERWIS (Testów)",
          type: "place",
          published: true,
        },
      ],
    }),
  );
  await page.goto("/o-nas", { waitUntil: "networkidle" });

  const field = page.locator("input#omni-search");
  await field.click();
  await field.fill("wzt");

  const menu = page.locator(".v-overlay--active .v-overlay__content");
  // The add rows come once the answer is in and the box is idle, so the
  // menu is whole by then. Out of its sight on a phone, under the results.
  await expect(menu.getByTestId("omni-search-add-article")).toBeAttached({
    timeout: 30_000,
  });
  await expect(menu.getByTestId("omni-search-alias")).toHaveText([
    "WZT",
    `WZT, dawniej ${LONG}`,
  ]);

  await readyForElementShot(page);
  // Vuetify fades the menu in by an inline transition the class check in
  // `readyForElementShot` does not see.
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
  await expect(menu).toHaveScreenshot("wyszukiwarka-inna-nazwa.png");
});

const COMPANY_ID = "sukspolka";
const COMPANY_URL = "/instytucja/wojewodzki-zaklad-testowy-sukspolka";
const ALIASES = ["WZT", "Zakład Testowy", LONG, "WZT Testów"];

/** The seeded company, answered with other names on the one response, as
 * `company-wikipedia.spec.ts` gives it its link: signed in, because only a
 * client-side fetch reaches the handler. */
async function openWithAliases(page: Page) {
  await page.route(
    (url) => url.pathname === `/api/nodes/${COMPANY_ID}`,
    async (route) => {
      const response = await route.fetch();
      const body = await response.json();
      body.node.aliases = ALIASES;
      await route.fulfill({ response, json: body });
    },
  );

  await logIn(page, USERS.normal, COMPANY_URL);

  const card = page.getByTestId("company-summary");
  await expect(card).toBeVisible({ timeout: 30_000 });
  // Only the handler puts it there, so a run that drew the seeded node fails
  // here rather than banking a card without the names.
  await expect(card.getByTestId("company-aliases")).toHaveText(
    `Inne nazwy: ${ALIASES.join(", ")}`,
    { timeout: 30_000 },
  );
  return card;
}

test.describe("Inne nazwy firmy", { tag: pageTag("[seoType]/[slug]") }, () => {
  test("instytucja-inne-nazwy", async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    const card = await openWithAliases(page);

    await readyForElementShot(page);
    await expect(card).toHaveScreenshot("instytucja-inne-nazwy.png");

    await expectFitsThePhone(page, testInfo);
  });

  test("instytucja-zmiana-inne-nazwy", async ({ page }) => {
    test.setTimeout(120_000);
    const card = await openWithAliases(page);

    const field = page.getByTestId("propose-aliases");
    // Retried as a whole: a click before Vue has attached the listener is
    // dropped, as `company-wikipedia.spec.ts` says of the same dialog.
    await expect(async () => {
      if (await field.isVisible()) return;
      await card.getByRole("button", { name: "Zaproponuj zmianę" }).click();
      await expect(field).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 20_000 });
    await expect(field.locator(".v-chip")).toHaveText(ALIASES);

    await readyForElementShot(page);
    // The dialog scales in, and a shot mid-transition catches it smaller.
    await page.waitForFunction(() =>
      document.getAnimations().every((a) => a.playState !== "running"),
    );
    await expect(field).toHaveScreenshot("instytucja-zmiana-inne-nazwy.png");
  });
});
