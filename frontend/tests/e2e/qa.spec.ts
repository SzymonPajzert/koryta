import { test, expect, type Page } from "@playwright/test";
import { getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { logIn, USERS } from "./helpers/auth";
import { QA_ITEMS } from "../../shared/qa";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";

/** Somebody who has judged nothing yet, for every run of a test: a verdict
 * stays with its account, so under a seeded one a retry would find the entry
 * judged already, by the try before it. */
async function newContributor() {
  const app = getApps()[0] ?? initializeApp({ projectId: "demo-koryta-pl" });
  const uid = `qa-${crypto.randomUUID()}`;
  const user = { email: `${uid}@example.com`, password: "password123" };
  await getAuth(app).createUser({ uid, ...user });
  // Answered, so the question about mail does not stand in the way.
  await getFirestore(app, "koryta-pl")
    .doc(`users/${uid}`)
    .set({ newsletter: { callsToAction: false, recentPeople: false } });
  return user;
}

/** A filter chip, by the filter it sets rather than by its name. Every row is
 * a button too, named after its entry, so the entry about „Problemy” on /qa
 * matched the chip's name - and the chip's own name gains a count once
 * something has been reported. */
const filterChip = (page: Page, value: "issue" | "unrated" | "all") =>
  page.locator(`[data-filter="${value}"]`);

/** The newest entry is the one the page opens on, whatever it happens to be. */
const NEWEST = QA_ITEMS[0]!;
/** A second entry, for the spec that reads the report on the admin's side,
 * and a third, for the one that says it works. */
const SECOND = QA_ITEMS[1]!;
const THIRD = QA_ITEMS[2]!;

// None of these waits for the bar that says what became of a verdict: it is up
// for three seconds, and a browser kept waiting for a CPU can miss all of them.
test.describe("QA changelog", () => {
  test("a contributor checks a change and reports what is wrong", async ({
    page,
  }) => {
    test.setTimeout(180_000); // Logs in, then writes to firestore

    // Lands straight on /qa, so the spec does not race a second navigation.
    await logIn(page, await newContributor(), "/qa");

    const card = page.locator(`[data-qa-item="${NEWEST.id}"]`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    await expect(card).toContainText(NEWEST.title);
    // One line until it is opened; open, the instructions are there.
    await expect(card).not.toContainText(NEWEST.steps[0]!);
    await card.locator("[data-row-toggle]").click();
    await expect(card).toContainText(NEWEST.steps[0]!);

    const feedback = `nie działa ${Date.now()}`;
    await card.getByLabel("Uwagi", { exact: false }).fill(feedback);
    // Exact: the line is a button too, and it names the verdict given.
    await card
      .getByRole("button", { name: "Coś nie działa", exact: true })
      .click();

    // Reported problems leave the default list and turn up under "Problemy".
    await expect(card).toBeHidden({ timeout: 30_000 });
    await filterChip(page, "issue").click();
    await expect(card).toBeVisible();

    // The verdict is stored, not just held on the page. Reading it back waits
    // on firebase restoring the session, and until that lands the filter
    // buttons are markup with no listeners on them - a click on one would be
    // dropped and the page would sit on the default filter forever.
    await page.reload();
    await expect(page.locator('[data-qa-loaded="true"]')).toBeVisible({
      timeout: 60_000,
    });

    await filterChip(page, "issue").click();
    // A reload closes every row again.
    await card.locator("[data-row-toggle]").click();
    await expect(card).toContainText("Twoja ocena: Coś nie działa", {
      timeout: 60_000,
    });
    // By label, not by tag: `auto-grow` renders a second, hidden textarea to
    // measure against, and a bare tag selector matches both.
    await expect(card.getByLabel("Uwagi", { exact: false })).toHaveValue(
      feedback,
    );
  });

  test("a reported problem reaches the same queue as the Zgłoś button", async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);

    await logIn(page, await newContributor(), "/qa");

    const card = page.locator(`[data-qa-item="${SECOND.id}"]`);
    await expect(card).toBeVisible({ timeout: 30_000 });
    // Every row starts as one line, whatever its state; the note field is in
    // the open one.
    await card.locator("[data-row-toggle]").click();
    const note = card.getByLabel("Uwagi", { exact: false });

    const feedback = `zgłoszenie z QA ${Date.now()}`;
    await note.fill(feedback);
    const sent = page.waitForResponse("**/api/feedback/create");
    await card
      .getByRole("button", { name: "Coś nie działa", exact: true })
      .click();
    expect((await sent).status()).toBe(200);

    // The point of the whole thing: a verdict left on a changelog entry is
    // feedback, and turns up where feedback turns up - carrying the entry it
    // was written about.
    //
    // In its own context rather than by signing in again on this page:
    // firebase keeps the session in IndexedDB, and every other spec here logs
    // in once, into a browser that was not signed in as somebody else first.
    const adminContext = await browser.newContext();
    try {
      const adminPage = await adminContext.newPage();
      await logIn(adminPage, USERS.admin, "/admin/opinie");

      // Found by its message, which is on the line; the verdict is in the
      // open row.
      const report = adminPage
        .locator("[data-feedback-id]", { hasText: feedback })
        .first();
      await expect(report).toBeVisible({ timeout: 60_000 });
      await report.locator("[data-row-toggle]").click();
      await expect(report).toContainText(`QA: ${SECOND.title}`);
      await expect(report.locator("[data-row-panel]")).toContainText(
        "Coś nie działa",
      );
    } finally {
      await adminContext.close();
    }
  });

  test("one verdict takes an entry off „Nikt nie sprawdził” for everybody, and off nobody else's own list", async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);

    await logIn(page, await newContributor(), "/qa?widok=wszystkie");
    await expect(page.locator('[data-qa-loaded="true"]')).toBeVisible({
      timeout: 60_000,
    });
    const card = page.locator(`[data-qa-item="${THIRD.id}"]`);
    await card.locator("[data-row-toggle]").click();
    await card.getByRole("button", { name: "Działa", exact: true }).click();
    await expect(card).toContainText("Twoja ocena: Działa", {
      timeout: 30_000,
    });
    await filterChip(page, "unrated").click();
    await expect(page.locator("[data-qa-item]").first()).toBeVisible();
    await expect(card).toHaveCount(0);

    // Somebody who has not looked at it, in a browser of their own.
    const adminContext = await browser.newContext();
    try {
      const adminPage = await adminContext.newPage();
      await logIn(adminPage, USERS.admin, "/qa");
      const theirs = adminPage.locator(`[data-qa-item="${THIRD.id}"]`);
      await expect(theirs).toBeVisible({ timeout: 60_000 });
      await filterChip(adminPage, "unrated").click();
      await expect(adminPage.locator("[data-qa-item]").first()).toBeVisible();
      await expect(theirs).toHaveCount(0);
    } finally {
      await adminContext.close();
    }
  });

  test("QA is reached from the admin panel and a menu, never a button on the strip", async ({
    page,
  }) => {
    test.setTimeout(120_000);

    await logIn(page, USERS.admin, "/admin");

    // The panel's tile; the menu's entry is not drawn until it opens.
    await expect(page.locator('a[href="/qa"]').first()).toBeVisible({
      timeout: 30_000,
    });

    // The contributor toolbar used to carry a QA button with a badge that
    // turned red for any reported problem, on every page of the site. Both are
    // gone deliberately, so a link reappearing on the strip is a regression -
    // the way in from there is the "Zespół" menu, which is drawn outside it.
    await expect(page.locator('.user-toolbar a[href="/qa"]')).toHaveCount(0);
    await expect(page.locator(".user-toolbar .v-badge")).toHaveCount(0);
  });
});
