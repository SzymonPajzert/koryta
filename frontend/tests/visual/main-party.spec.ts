import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { freezeClock } from "./clock";
import {
  STATEMENTS_PERSON,
  statementsGraph,
  statementsNode,
} from "./fixtures/pkwStatements";
import { pageTag } from "./pageTags";

/** A person's header with a main party among several, and a party the person
 * is tied to through somebody else (board rounds partia-glowna-r1..r4,
 * decided 2026-11-28): the main party first and no bigger than the rest, the
 * connected one pale, as a backing is. Signed in, each is a menu that corrects
 * it (round party-tags-r1, picked 2026-12-10). The page of
 * ./pkw-statements.spec.ts, its node given the three party fields. */

const PERSON = { tag: pageTag("[seoType]/[slug]") };

async function openPage(page: Page) {
  await freezeClock(page);
  await page.route(
    (url) => url.pathname === `/api/nodes/${STATEMENTS_PERSON}`,
    (route) =>
      route.fulfill({
        json: {
          node: {
            ...statementsNode.node,
            parties: ["PO", "Nowoczesna"],
            mainParty: "Nowoczesna",
            connectedParties: ["PiS"],
          },
        },
      }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/graph/local/"),
    (route) => route.fulfill({ json: statementsGraph() }),
  );
  await logIn(page, USERS.normal, `/entity/person/${STATEMENTS_PERSON}`);
  const head = page.locator(".v-card-title", { has: page.locator("h1") });
  await expect(head.getByTestId("party-tag-PiS")).toBeVisible({
    timeout: 30_000,
  });
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  return head;
}

test("partia-glowna-naglowek", PERSON, async ({ page }) => {
  test.setTimeout(120_000);
  const head = await openPage(page);

  await expect(head.locator(".chip").first()).toHaveText("Nowoczesna");
  await expect(head.locator(".chip--connected")).toContainText("PiS");
  await expect(head).toHaveScreenshot("partia-glowna-naglowek.png");
});

test("partia-tag-menu", PERSON, async ({ page }) => {
  test.setTimeout(120_000);
  const head = await openPage(page);

  await head.getByTestId("party-tag-PiS").click();
  await expect(page.getByTestId("party-tag-menu")).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(page).toHaveScreenshot("partia-tag-menu.png");
});

test("partia-tag-dodaj", PERSON, async ({ page }) => {
  test.setTimeout(120_000);
  const head = await openPage(page);

  await head.getByTestId("party-tag-add").click();
  await expect(page.getByTestId("party-tag-add-menu")).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(page).toHaveScreenshot("partia-tag-dodaj.png");
});
