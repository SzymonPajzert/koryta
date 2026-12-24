import type { Locator, Page } from "@playwright/test";
import type { GraphLayout } from "../../shared/graph/util";
import { test, expect } from "./test";
import { holdingsGraph, ownedGraph, stakesGraph } from "./fixtures/founders";
import { expectSliceShot } from "./fullPage";
import { openInApp } from "./openInApp";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** Who owns a company, and what it owns, on its page as a logged out reader
 * sees it. Nobody is on the board, so the lists stand close under the header.
 * The relations are ./fixtures/founders.ts's. */

const COMPANY = { tag: pageTag("[seoType]/[slug]") };
const COMPANY_ID = "sukspolka";
const COMPANY_URL = "/instytucja/wojewodzki-zaklad-testowy-sukspolka";
const NOBODY = { successions: [], current: [], hidden: 0 };

/** The company's page with these relations. */
async function openCompany(page: Page, graph: GraphLayout) {
  await page.route(
    (url) => url.pathname === `/api/graph/local/${COMPANY_ID}`,
    (route) => route.fulfill({ json: graph }),
  );
  await page.route(
    (url) => url.pathname === "/api/edges/successions",
    (route) => route.fulfill({ json: NOBODY }),
  );
  // Reached in the app, so the graph and the board are the browser's to ask
  // for and the handlers above answer them.
  await openInApp(page, COMPANY_URL);
  // Above the lists, which it moves when it comes.
  await expect(page.getByTestId("successions-empty")).toBeVisible({
    timeout: 30_000,
  });
}

/** The list under the heading `title`, as `CardConnectionList` draws it. */
const list = (page: Page, title: string) =>
  page
    .locator("div.mb-4")
    .filter({ has: page.locator("h3", { hasText: new RegExp(`^${title}$`) }) });

const names = (rows: Locator) => rows.locator(".v-list-item-title");
const labels = (rows: Locator) => rows.getByTestId("relation-label");

/** A region that holds shares is among the owners, and the town the company is
 * registered in is not: that is „Lokalizacja” in the header (board round
 * owners-list-ui-r1, approved 2026-12-23). From the header down to the list,
 * so both are in one shot. */
test("instytucja-wlasciciele", COMPANY, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await openCompany(page, ownedGraph(COMPANY_ID));

  const header = page.getByTestId("company-summary");
  await expect(header).toContainText("Lokalizacja: Miasto Testowe", {
    timeout: 30_000,
  });
  const owners = list(page, "Właściciele");
  await expect(names(owners)).toHaveText([
    "Gmina Przykładowa",
    "SPÓŁKA MATKA TESTOWA (Warszawa)",
  ]);
  // Nor does the town come back as a relation of its own.
  await expect(page.getByTestId("relations-history")).toHaveCount(0);

  await expectSliceShot(page, header, owners, "instytucja-wlasciciele.png");
  await expectFitsThePhone(page, testInfo);
});

/** Whoever has 10% or less stands under „Udział”, and a former owner comes
 * last, with the year it left (decisions on 2026-12-23 and 2026-12-24). */
test("instytucja-wlasciciele-udzial", COMPANY, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await openCompany(page, stakesGraph(COMPANY_ID));

  const owners = list(page, "Właściciele");
  await expect(names(owners)).toHaveText(
    ["SPÓŁKA MATKA TESTOWA (Warszawa)", "DAWNA SPÓŁKA MATKA TESTOWA (Płock)"],
    { timeout: 30_000 },
  );
  await expect(labels(owners)).toHaveText(["do 2023"]);
  const small = list(page, "Udział");
  await expect(names(small)).toHaveText(["FUNDUSZ TESTOWY (Warszawa)"]);
  // The heading has said it.
  await expect(labels(small)).toHaveCount(0);

  await expectSliceShot(
    page,
    owners,
    small,
    "instytucja-wlasciciele-udzial.png",
  );
  await expectFitsThePhone(page, testInfo);
});

/** The same two on the owner's page, where no heading says either: under the
 * company's name. */
test("instytucja-spolki-zalezne", COMPANY, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await openCompany(page, holdingsGraph(COMPANY_ID));

  const subsidiaries = list(page, "Spółki zależne");
  await expect(names(subsidiaries)).toHaveText(
    [
      "SPÓŁKA ZALEŻNA TESTOWA (Kraków)",
      "ZAKŁAD TESTOWY (Łódź)",
      "DAWNA SPÓŁKA ZALEŻNA TESTOWA (Gdynia)",
    ],
    { timeout: 30_000 },
  );
  await expect(labels(subsidiaries)).toHaveText(["udział", "do 2023"]);

  await expectSliceShot(
    page,
    subsidiaries,
    subsidiaries,
    "instytucja-spolki-zalezne.png",
  );
  await expectFitsThePhone(page, testInfo);
});
