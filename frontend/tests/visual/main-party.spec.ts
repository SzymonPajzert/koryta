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
 * connected one in the backing's frame. The page of ./pkw-statements.spec.ts,
 * its node given the three party fields. */

const PERSON = { tag: pageTag("[seoType]/[slug]") };

test("partia-glowna-naglowek", PERSON, async ({ page }) => {
  test.setTimeout(120_000);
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
  await expect(head.getByTestId("main-party")).toHaveText("Nowoczesna", {
    timeout: 30_000,
  });
  await expect(head.locator(".chip--connected")).toHaveText("PiS");
  await page.mouse.move(0, 0);
  await page.evaluate(() => document.fonts.ready);
  await expect(head).toHaveScreenshot("partia-glowna-naglowek.png");
});
