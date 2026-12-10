import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { readyForDialogShot, roundSize } from "./elementShot";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** The two dialogs that add a relation, on a person's page and on an
 * article's, with the switch an admin gets to put it on the site at once
 * (board round relation-switch-r1, decided 2026-12-23).
 *
 * Each photographed alone, in a window of the sizes the round was drawn at,
 * and none of them submitted: the pages and the articles are the seed's, which
 * the rest of this suite is drawn from too. */

const PERSON = { tag: pageTag("[seoType]/[slug]") };

async function openDialog(
  page: Page,
  user: (typeof USERS)[keyof typeof USERS],
  { path, button, dialog }: { path: string; button: string; dialog: string },
) {
  await roundSize(page);
  await logIn(page, user, path);
  const opened = page.getByTestId(dialog);
  // Retried: the button is in the page before Vue has its listener on it.
  await expect(async () => {
    if (!(await opened.isVisible())) await page.getByTestId(button).click();
    await expect(opened).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 60_000 });
  return opened;
}

const onPerson = (page: Page, user: (typeof USERS)[keyof typeof USERS]) =>
  openDialog(page, user, {
    path: "/entity/person/1",
    button: "add-relation-employment",
    dialog: "add-relation-dialog",
  });

/** Types `name` into a picker and takes the entry it finds. */
async function pick(page: Page, picker: Locator, name: string) {
  const input = picker.locator("input").first();
  const entry = page.getByRole("option", { name, exact: true });
  await expect(async () => {
    await input.fill(name);
    await expect(entry).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await entry.click();
}

/** A job at Orlen, with an article behind it. */
async function fillJob(page: Page, dialog: Locator) {
  await pick(page, dialog.getByTestId("add-relation-entity"), "Orlen");
  const field = (id: string) => dialog.getByTestId(id).locator("input").first();
  await field("add-relation-name").fill("członek zarządu");
  await field("add-relation-start").fill("2022-11-01");
  await field("add-relation-end").fill("2024-02-29");
  await pick(
    page,
    dialog.getByTestId("add-relation-reference"),
    "Sample Article",
  );
}

async function expectShot(page: Page, dialog: Locator, name: string) {
  // Off the field filled last, which is drawn focused.
  await dialog.locator(".v-card-title").click();
  await readyForDialogShot(page);
  await expect(dialog).toHaveScreenshot(`${name}.png`);
}

test("powiazanie-admin", PERSON, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const dialog = await onPerson(page, USERS.admin);
  await fillJob(page, dialog);

  await expect(
    dialog.getByTestId("relation-publish").locator("input"),
  ).not.toBeChecked();
  await expectShot(page, dialog, "powiazanie-admin");

  await expectFitsThePhone(page, testInfo);
});

test("powiazanie-admin-szkic", PERSON, async ({ page }) => {
  test.setTimeout(120_000);
  const dialog = await onPerson(page, USERS.admin);
  await pick(
    page,
    dialog.getByTestId("add-relation-entity"),
    "Nowa Osoba Testowa",
  );

  await expect(dialog).toContainText("Jedna ze stron to szkic.");
  await expectShot(page, dialog, "powiazanie-admin-szkic");
});

test("powiazanie-czytelnik", PERSON, async ({ page }) => {
  test.setTimeout(120_000);
  const dialog = await onPerson(page, USERS.normal);
  await fillJob(page, dialog);

  await expect(dialog.getByTestId("relation-publish")).toHaveCount(0);
  await expectShot(page, dialog, "powiazanie-czytelnik");
});

test("powiazanie-admin-artykul", PERSON, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const dialog = await openDialog(page, USERS.admin, {
    path: "/entity/article/6",
    button: "article-add-sourced-edge",
    dialog: "add-sourced-edge-dialog",
  });
  await pick(page, dialog.getByTestId("sourced-edge-from"), "Jan Kowalski");
  await pick(page, dialog.getByTestId("sourced-edge-to"), "Firma Testowa");
  await dialog
    .getByTestId("sourced-edge-name")
    .locator("input")
    .fill("członek zarządu");

  const publish = dialog.getByTestId("relation-publish").locator("input");
  await publish.click({ force: true });
  await expect(publish).toBeChecked();
  await expectShot(page, dialog, "powiazanie-admin-artykul");

  await expectFitsThePhone(page, testInfo);
});
