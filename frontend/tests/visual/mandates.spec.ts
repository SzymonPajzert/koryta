import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { freezeClock } from "./clock";
import { readyForElementShot } from "./elementShot";
import {
  councillor,
  deputy,
  MANDATES_PERSON,
  mandatesGraph,
  mandatesNode,
} from "./fixtures/mandates";
import { openInApp } from "./openInApp";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** The line under a candidacy whose mandate ended early or was taken over from
 * the list (board round mandate-ended-r2, picked 2026-12-23), and the pencil on
 * such a row, which has when and why.
 *
 * The seed has no candidacy, so the page is answered by route handlers from
 * ./fixtures/mandates.ts and reached by a client-side navigation. */

const PERSON = { tag: pageTag("[seoType]/[slug]") };

async function openCareer(
  page: Page,
  career: typeof councillor,
  user?: (typeof USERS)[keyof typeof USERS],
) {
  // The bars are scaled to today.
  await freezeClock(page);
  await page.route(
    (url) => url.pathname === `/api/nodes/${MANDATES_PERSON}`,
    (route) => route.fulfill({ json: mandatesNode(career) }),
  );
  await page.route(
    (url) => url.pathname.startsWith("/api/graph/local/"),
    (route) => route.fulfill({ json: mandatesGraph(career) }),
  );
  if (user) {
    await logIn(page, user, `/entity/person/${MANDATES_PERSON}`);
  } else {
    await openInApp(page, `/osoba/${career.slug}-${MANDATES_PERSON}`);
  }
  const relations = page.getByTestId("relations-history");
  await expect(relations.locator(".history-row")).toHaveCount(
    career.edges.length,
    { timeout: 30_000 },
  );
  await readyForElementShot(page);
  /** The row of one of the career's candidacies. */
  const row = (id: string) =>
    relations.locator(".history-row", {
      has: page.getByTestId(`edge-office-${id}`),
    });
  return { relations, row };
}

test("mandat-radnej", PERSON, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  // The admin's row has the most buttons, so on a phone the narrowest text: a
  // period breaks between its two days there, never inside one.
  const { relations, row } = await openCareer(page, councillor, USERS.admin);

  await expect(page.getByTestId("edge-mandate-vismandat2024")).toHaveText(
    "Mandat do 2024-10-31 zrzeczenie się mandatu",
  );
  await expect(page.getByTestId("edge-mandate-vismandat2018")).toHaveText(
    "Mandat od 2023-03-23",
  );
  await expect(page.getByTestId("edge-mandate-vismandat2014")).toContainText(
    "Mandat wygasł naruszenie",
  );
  // Held to the end of its term: the row says no more than that it was won.
  await expect(row("vismandat2010")).toContainText("2010-11-21");
  await expect(page.getByTestId("edge-mandate-vismandat2010")).toHaveCount(0);
  await expect(relations).toHaveScreenshot("mandat-radnej.png");

  await expectFitsThePhone(page, testInfo);
});

test("mandat-posla", PERSON, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const { relations } = await openCareer(page, deputy);

  await expect(page.getByTestId("edge-mandate-vismandatburmistrz")).toHaveText(
    "Mandat do 2019-06-16 odwołanie w referendum",
  );
  await expect(page.getByTestId("edge-mandate-vismandatpowiat")).toHaveText(
    "Mandat 2015-01-19 - 2015-03-23 zrzeczenie się mandatu",
  );
  await expect(relations).toHaveScreenshot("mandat-posla.png");

  await expectFitsThePhone(page, testInfo);
});

/** The pencil's form on one of the councillor's candidacies. */
async function openPencil(page: Page, id: string) {
  // Tall enough for the whole form on a phone: the dialog scrolls inside
  // itself.
  await page.setViewportSize({
    width: page.viewportSize()!.width,
    height: 1000,
  });
  await openCareer(page, councillor, USERS.normal);
  await page.getByTestId(`edge-edit-${id}`).click();
  const dialog = page.getByTestId("edit-relation-dialog");
  const field = (name: string) =>
    dialog.getByTestId(`edit-relation-${name}`).locator("input");
  return { dialog, field };
}

test("mandat-olowek", PERSON, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const { dialog, field } = await openPencil(page, "vismandat2024");

  await expect(field("end")).toHaveValue("2024-10-31");
  await expect(field("end-reason")).toHaveValue("zrzeczenie się mandatu");
  await readyForElementShot(page);
  await expect(dialog).toHaveScreenshot("mandat-olowek.png");

  await expectFitsThePhone(page, testInfo);
});

test("mandat-olowek-z-listy", PERSON, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const { dialog, field } = await openPencil(page, "vismandat2018");

  await expect(field("seat-from")).toHaveValue("2023-03-23");
  await expect(field("end")).toHaveValue("");
  await readyForElementShot(page);
  await expect(dialog).toHaveScreenshot("mandat-olowek-z-listy.png");

  await expectFitsThePhone(page, testInfo);
});
