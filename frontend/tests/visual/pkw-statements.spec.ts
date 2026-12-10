import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { freezeClock } from "./clock";
import { openInApp } from "./openInApp";
import {
  STATEMENTS_PERSON,
  statementsGraph,
  statementsNode,
} from "./fixtures/pkwStatements";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** What PKW says of a candidacy beyond its list, on a person's page, in chips
 * without a word: full for the candidate's own party, pale for one that only
 * backed the run, grey for a backer that is no party of the site's, each once
 * a row, and the header's chip for a party only a backing names (board rounds
 * popierana-r1..r3, approved 2026-11-17, and party-fill-r1, picked
 * 2026-12-10).
 *
 * The seed has no candidacy carrying any of it, so the page is answered by
 * route handlers from ./fixtures/pkwStatements.ts, reached by a client-side
 * navigation: the one `logIn` ends in, or `openInApp` for the header as a
 * reader sees it, whose tags are no menus. */

const PERSON = { tag: pageTag("[seoType]/[slug]") };

async function openPage(page: Page, { signedIn = false } = {}) {
  // The rows' bars are scaled to today: frozen, so the shot is the same
  // tomorrow.
  await freezeClock(page);
  // By path: the page asks with a query string.
  await page.route(
    (url) => url.pathname === `/api/nodes/${STATEMENTS_PERSON}`,
    (route) => route.fulfill({ json: statementsNode }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/graph/local/"),
    (route) => route.fulfill({ json: statementsGraph() }),
  );
  if (signedIn) {
    await logIn(page, USERS.normal, `/entity/person/${STATEMENTS_PERSON}`);
  } else {
    await openInApp(page, `/osoba/barbara-przykladowa-${STATEMENTS_PERSON}`);
  }
  await expect(page.getByTestId("edge-statements-visrunopole2018")).toBeVisible(
    { timeout: 30_000 },
  );
  // The pointer is left where the login form's button was, over a row.
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
}

test("poparcie-pkw-powiazania", PERSON, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await openPage(page, { signedIn: true });

  const relations = page.getByTestId("relations-history");
  const statements = (run: string) =>
    relations.getByTestId(`edge-statements-${run}`).locator(".chip");
  await expect(statements("visrunmarki2024")).toHaveClass(/chip--backer/);
  await expect(statements("visrunsejm2019")).toHaveText("Nowoczesna");
  await expect(statements("visrunopole2014")).toContainText(
    "Przykładowe Stronnictwo Samorządowe",
  );
  // The candidate's own party, once, though PKW names it as the backer too.
  await expect(statements("visrunopole2024")).toHaveCount(0);
  await expect(statements("visrunopole2010")).toHaveText("PO");
  await expect(relations).toHaveScreenshot("poparcie-pkw-powiazania.png");

  await expectFitsThePhone(page, testInfo);
});

test("poparcie-pkw-naglowek", PERSON, async ({ page }) => {
  test.setTimeout(120_000);
  await openPage(page);

  const head = page.locator(".v-card-title", { has: page.locator("h1") });
  await expect(head.locator(".chip--backing")).toContainText("PSL");
  await expect(head).toHaveScreenshot("poparcie-pkw-naglowek.png");
});

test.describe("na ekranie dotykowym", () => {
  test.use({ hasTouch: true, isMobile: true });

  test("poparcie-pkw-dotkniecie", PERSON, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "visual-mobile", "a phone's test");
    test.setTimeout(120_000);
    await openPage(page);
    const address = page.url();
    const note = (text: string) =>
      page
        .getByTestId("party-chip-note")
        .locator(".v-overlay__content", { hasText: text });

    const head = page.locator(".v-card-title", { has: page.locator("h1") });
    await head.locator(".chip--backing").tap();
    await expect(
      note("Poparcie kandydatury w wyborach 2018 (PKW)"),
    ).toBeVisible();
    await expect(page).toHaveScreenshot("poparcie-pkw-dotkniecie.png");

    // In a row, which is a link, the tap says what the chip is and stays.
    await page
      .getByTestId("edge-statements-visrunopole2018")
      .locator(".chip")
      .tap();
    await expect(
      note("Poparcie kandydatury (PKW: Polskie Stronnictwo Ludowe)"),
    ).toBeVisible();
    expect(page.url()).toBe(address);
  });
});
