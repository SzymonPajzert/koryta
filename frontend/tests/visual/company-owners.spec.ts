import { test, expect } from "./test";
import { ownedGraph } from "./fixtures/founders";
import { readyForFullPage } from "./fullPage";
import { openInApp } from "./openInApp";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** „Właściciele” on a company's page as a logged out reader sees it: who owns
 * it, a region that holds shares among them, and not the town it is registered
 * in, which is „Lokalizacja” in the header (board round owners-list-ui-r1,
 * approved 2026-12-23). From the header down to the list, with nobody on the
 * board, so both are in one shot. */

const COMPANY_ID = "sukspolka";
const COMPANY_URL = "/instytucja/wojewodzki-zaklad-testowy-sukspolka";
const NOBODY = { successions: [], current: [], hidden: 0 };

test(
  "instytucja-wlasciciele",
  { tag: pageTag("[seoType]/[slug]") },
  async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.route(
      (url) => url.pathname === `/api/graph/local/${COMPANY_ID}`,
      (route) => route.fulfill({ json: ownedGraph(COMPANY_ID) }),
    );
    await page.route(
      (url) => url.pathname === "/api/edges/successions",
      (route) => route.fulfill({ json: NOBODY }),
    );
    // Reached in the app, so the graph and the board are the browser's to ask
    // for and the handlers above answer them.
    await openInApp(page, COMPANY_URL);

    const header = page.getByTestId("company-summary");
    await expect(header).toContainText("Lokalizacja: Miasto Testowe", {
      timeout: 30_000,
    });
    const owners = page
      .locator("div.mb-4")
      .filter({ has: page.locator("h3", { hasText: /^Właściciele$/ }) });
    await expect(owners.locator(".v-list-item-title")).toHaveText([
      "Gmina Przykładowa",
      "SPÓŁKA MATKA TESTOWA (Warszawa)",
    ]);
    // Nor does the town come back as a relation of its own.
    await expect(page.getByTestId("relations-history")).toHaveCount(0);
    await expect(page.getByTestId("successions-empty")).toBeVisible();

    await page.mouse.move(0, 0);
    await readyForFullPage(page);
    // Page coordinates: `readyForFullPage` has the window back at the top.
    const top = (await header.boundingBox())!;
    const bottom = (await owners.boundingBox())!;
    await expect(page).toHaveScreenshot("instytucja-wlasciciele.png", {
      fullPage: true,
      clip: {
        x: 0,
        y: top.y,
        width: page.viewportSize()!.width,
        height: bottom.y + bottom.height - top.y,
      },
    });

    await expectFitsThePhone(page, testInfo);
  },
);
