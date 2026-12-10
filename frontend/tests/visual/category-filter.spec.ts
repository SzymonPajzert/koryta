import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { answerWithMatches } from "./fixtures/matchedCompanies";
import { answerForTheSector } from "./fixtures/obronnosc";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** „Typ podmiotu” with several categories picked, as approved on the design
 * board (category-filter-r1, 2026-12-23): on the table a chip for each, and
 * the companies in the rows wearing the icon of the one they are there for;
 * the list they are ticked in, with a line over what narrows the sectors; and
 * the field over the queue.
 *
 * Nothing in the seed is filed under a category, so ./fixtures/obronnosc.ts
 * and ./fixtures/matchedCompanies.ts answer the requests with a seeded
 * company's own people. */

const NOWE = { tag: pageTag("eksploruj/nowe") };
const TABELA = { tag: pageTag("eksploruj/tabela") };

/** The first category in the url, which the fixtures answer to. */
const FIRST = "koleje";
const TABLE = `/eksploruj/tabela?category=${FIRST}`;
const QUEUE = `/eksploruj/nowe?category=${FIRST}&category=skarb-panstwa&currentlyEmployed=selected&minVotes=0`;

/** After the clicks: the pointer off the last control, every ripple and
 * transition played out, and the fonts in. */
async function settle(page: Page) {
  await page.mouse.move(0, 0);
  await expect(page.locator(".v-ripple__animation")).toHaveCount(0);
  await expect(
    page.locator('[class*="-enter-active"], [class*="-leave-active"]'),
  ).toHaveCount(0);
  await page.waitForFunction(() =>
    document.getAnimations().every((a) => a.playState !== "running"),
  );
  await page.evaluate(() => document.fonts.ready);
}

test("tabela-kategorie", TABELA, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await answerWithMatches(page, FIRST);
  await page.goto(`${TABLE}&category=obronnosc&category=skarb-panstwa`);

  const bar = page.getByTestId("tabela-query-bar");
  await expect(bar.locator(".v-chip")).toHaveText(
    ["Koleje", "Obronność", "Skarb Państwa"],
    { timeout: 30_000 },
  );
  const table = page.locator(".table-card");
  for (const match of ["company", "owner"]) {
    await expect(
      table.locator(`.company-chip[data-match="${match}"]:visible`).first(),
    ).toBeVisible({ timeout: 30_000 });
  }

  await settle(page);
  await expect(page).toHaveScreenshot("tabela-kategorie.png");

  await expectFitsThePhone(page, testInfo);
});

test("tabela-kategorie-lista", TABELA, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  // Tall enough to show all thirteen.
  await page.setViewportSize({
    width: page.viewportSize()!.width,
    height: 900,
  });
  await answerWithMatches(page, FIRST);
  await page.goto(TABLE);
  await expect(
    page.locator('.company-chip[data-match="company"]:visible').first(),
  ).toBeVisible({ timeout: 30_000 });

  // The desktop menu or the phone's fullscreen dialog, whichever the width
  // draws: both activators are in the DOM, and a display class picks one.
  const phone = testInfo.project.name === "visual-mobile";
  await page
    .locator(phone ? "button.d-md-none" : "button.d-md-inline-flex", {
      hasText: "Filtry",
    })
    .click();
  await page
    .locator(".v-overlay__content .v-card")
    .filter({ hasText: "Osoba i podmiot" })
    .locator(".v-select", { hasText: "Typ podmiotu" })
    .click();

  const list = page.getByRole("listbox");
  await list.getByRole("option", { name: "Skarb Państwa" }).click();
  for (const name of ["Koleje", "Skarb Państwa"]) {
    await expect(
      list.getByRole("option", { name, selected: true }),
    ).toBeVisible();
  }

  await settle(page);
  await expect(page).toHaveScreenshot("tabela-kategorie-lista.png");
});

test("kolejka-kategorie", NOWE, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await answerForTheSector(page, { queue: true, category: FIRST });
  await logIn(page, USERS.normal, QUEUE);

  const filters = page.getByTestId("queue-filters");
  await expect(filters.locator(".v-chip")).toHaveText(
    ["Koleje", "Skarb Państwa"],
    { timeout: 30_000 },
  );
  await expect(filters.getByText(/W kolejce: 4 osoby/)).toBeVisible({
    timeout: 30_000,
  });

  await settle(page);
  await expect(filters).toHaveScreenshot("kolejka-kategorie.png");

  await expectFitsThePhone(page, testInfo);
});
