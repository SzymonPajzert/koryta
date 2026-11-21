import { test, expect, type Page } from "@playwright/test";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { logIn, USERS } from "./helpers/auth";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.GCLOUD_PROJECT = "demo-koryta-pl";

const db = () =>
  getFirestore(
    getApps().length === 0
      ? initializeApp({ projectId: "demo-koryta-pl" })
      : getApp(),
    "koryta-pl",
  );

/** Open the composer from a relation section and name the other end.
 *
 * Retried as a whole because the suite runs against the dev server: until the
 * dialog has hydrated a `fill` writes the DOM value without it reaching the
 * component, so no search is ever issued and no option appears. */
async function compose(page: Page, trigger: string, name: string) {
  await page.getByTestId(trigger).click();

  const dialog = page.getByTestId("add-relation-dialog");
  await expect(dialog).toBeVisible({ timeout: 30_000 });

  const input = dialog.getByTestId("add-relation-entity").locator("input");
  const option = page.getByRole("option", { name, exact: true });
  await expect(async () => {
    await input.fill(name);
    await expect(option).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  await option.click();
  return dialog;
}

/** Adding a relation, the way the composer asks for it: who first, then how.
 *
 * The node ids are the ones scripts/seed-emulator.ts writes. Each spec picks a
 * pair the seed leaves unconnected, so what the page shows afterwards can only
 * have come from the form. */
test.describe("Add a relation", () => {
  test("a reader connects two people from the relations section", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    // Jan Kowalski (1) and Piotr Wiśniewski (4).
    await logIn(page, USERS.normal, "/entity/person/1");
    // Scoped to the relations list, not to the whole page: the graph below it
    // draws two hops now, and Piotr is at the second - both of them are linked
    // to Orlen. What this spec is about is whether they are related to each
    // other, and the list is where that is claimed.
    const relations = page.getByTestId("relations-history");
    await expect(relations).not.toContainText("Piotr Wiśniewski");

    const dialog = await compose(
      page,
      "add-relation-employment",
      "Piotr Wiśniewski",
    );

    // Two people can only be joined one way, so the composer settles the verb
    // itself rather than asking.
    await expect(
      dialog.getByTestId("add-relation-verb-connection-outgoing"),
    ).toBeVisible();

    await dialog.getByTestId("add-relation-name").locator("input").fill("żona");
    await dialog.getByTestId("add-relation-submit").click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    // Really stored: an edge awaiting approval is still shown to a logged in
    // reader, so a reload lists it. In the list, again - his name was on the
    // page before the relation existed.
    await page.reload();
    await expect(page.getByTestId("relations-history")).toContainText(
      "Piotr Wiśniewski",
      { timeout: 30_000 },
    );
    await expect(page.locator("body")).toContainText("żona");
  });

  test("a candidacy says which election it was for", async ({ page }) => {
    test.setTimeout(180_000);
    // Krzysztof Wójcik (5) and Województwo Łódzkie, which the seed does not
    // connect.
    await logIn(page, USERS.normal, "/entity/person/5");

    const dialog = await compose(
      page,
      "add-relation-employment",
      "Województwo Łódzkie",
    );
    await expect(
      dialog.getByTestId("add-relation-verb-election-outgoing"),
    ).toBeVisible();

    await dialog.getByTestId("add-relation-position").click();
    await page.getByRole("option", { name: "Sejmik", exact: true }).click();
    await expect(dialog.getByTestId("add-relation-position")).toContainText(
      "Sejmik",
    );
    await dialog.getByTestId("add-relation-submit").click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    // Printed on the row in bold, the way a stored candidacy's kind is - the
    // report was a row that said „kandydatura” and a region, and nothing more.
    await page.reload();
    const row = page
      .getByTestId("relations-history")
      .locator(".history-row")
      .filter({ hasText: "Województwo Łódzkie" });
    await expect(row.locator('[data-testid^="edge-office-"]')).toHaveText(
      "Sejmik",
      { timeout: 30_000 },
    );
  });

  test("the verb offered depends on what was picked", async ({ page }) => {
    test.setTimeout(180_000);
    // Krzysztof Wójcik (5) has no relations in the seed at all.
    await logIn(page, USERS.normal, "/entity/person/5");

    const dialog = await compose(page, "add-relation-employment", "Orlen");

    // A person and a company: employment, not the connection offered above.
    await expect(
      dialog.getByTestId("add-relation-verb-employed-outgoing"),
    ).toBeVisible();
    await expect(
      dialog.getByTestId("add-relation-verb-connection-outgoing"),
    ).toBeHidden();

    await dialog
      .getByTestId("add-relation-name")
      .locator("input")
      .fill("prezes zarządu");
    await dialog.getByTestId("add-relation-submit").click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    await page.reload();
    await expect(page.locator("body")).toContainText("prezes zarządu", {
      timeout: 30_000,
    });
  });

  test("an admin puts one on the site as they add it", async ({ page }) => {
    test.setTimeout(180_000);
    // Krzysztof Wójcik (5) and Firma Testowa, both live and not joined by the
    // seed.
    await logIn(page, USERS.admin, "/entity/person/5");
    const dialog = await compose(
      page,
      "add-relation-employment",
      "Firma Testowa",
    );
    const publish = dialog.getByTestId("relation-publish").locator("input");
    await expect(publish).not.toBeChecked();
    await publish.click({ force: true });
    await expect(publish).toBeChecked();

    await dialog
      .getByTestId("add-relation-name")
      .locator("input")
      .fill("członek zarządu");
    const answer = page.waitForResponse("**/api/edges/create");
    await dialog.getByTestId("add-relation-submit").click();
    const { id } = (await (await answer).json()) as { id: string };
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    const row = page
      .getByTestId("relations-history")
      .locator(".history-row")
      .filter({ hasText: "Firma Testowa" });
    await expect(row).toContainText("członek zarządu", { timeout: 30_000 });
    await expect(row).not.toContainText("szkic");
    // Live, and approved by whoever added it.
    const stored = (await db().collection("edges").doc(id).get()).data()!;
    expect(stored.published).toBe(true);
    const revision = await stored.revision_id.get();
    expect(revision.data()).toMatchObject({ status: "approved" });
  });

  test("an admin cannot put a relation with a draft on the site", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await logIn(page, USERS.admin, "/entity/person/5");
    const dialog = await compose(
      page,
      "add-relation-employment",
      "Nowa Osoba Testowa",
    );

    await expect(
      dialog.getByTestId("relation-publish").locator("input"),
    ).toBeDisabled();
    await expect(dialog).toContainText("Jedna ze stron to szkic.");
  });

  test("a post in a region is filed under the region's urząd", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    // Piotr Wiśniewski (4). Opole is seeded as a region with its TERYT code
    // and no place for its urząd, so saving proposes one from the register.
    await logIn(page, USERS.normal, "/entity/person/4");

    const dialog = await compose(page, "add-relation-employment", "Opole");

    // Beside the candidacy that used to be the only way to join the two.
    await expect(
      dialog.getByTestId("add-relation-verb-election-outgoing"),
    ).toBeVisible();
    await dialog.getByTestId("add-relation-verb-office").click();
    await expect(dialog.getByTestId("region-workplace")).toContainText(
      "Urząd Miasta Opola",
      { timeout: 30_000 },
    );

    await dialog
      .getByTestId("add-relation-name")
      .locator("input")
      .fill("zastępca prezydenta miasta");
    await dialog.getByTestId("add-relation-submit").click();
    await expect(dialog).toBeHidden({ timeout: 30_000 });

    await page.reload();
    await expect(page.getByTestId("relations-history")).toContainText(
      "Urząd Miasta Opola",
      { timeout: 30_000 },
    );
    await expect(page.locator("body")).toContainText(
      "zastępca prezydenta miasta",
    );
  });

  test("a logged out reader is sent to sign in", async ({ page }) => {
    await page.goto("/entity/person/1");
    // The section is there to read; adding is what needs an account.
    await expect(page.getByTestId("add-relation-employment")).toBeHidden();
  });
});
