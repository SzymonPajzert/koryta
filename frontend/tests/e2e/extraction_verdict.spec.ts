import { test, expect } from "@playwright/test";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { logIn, USERS } from "./helpers/auth";
import { waitForLoginFormHydrated } from "./helpers/login";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

const db = getFirestore(
  getApps().length === 0
    ? initializeApp({ projectId: "demo-koryta-pl" })
    : getApp(),
  "koryta-pl",
);

/** A verdict has to move the queue on. "Błędny" used to hold the card and open
 * the comment box instead, which on a phone opens below the fold and so read as
 * a button that does nothing. */
test.describe("Kategoryzacja - werdykt", () => {
  test('"Błędny" moves on to the next card', async ({ page }) => {
    const target = "/ekstrakcje/kategoryzacja";
    await page.goto(`/login?redirect=${encodeURIComponent(target)}`);

    await waitForLoginFormHydrated(page);
    await page.locator("input#email").fill("admin@koryta.pl");
    await page.locator("input#password").fill("password123");
    await page.locator('button[type="submit"]').click({ force: true });

    await page.waitForURL("**/ekstrakcje/kategoryzacja**", { timeout: 15_000 });

    const quote = page.locator(".swipe-card .extraction-quote");
    await expect(quote).toBeVisible({ timeout: 15_000 });
    const judged = await quote.innerText();

    await page.getByRole("button", { name: "Błędny" }).click();

    // Whatever comes next - another fact or the end of the queue - the card
    // just judged must be off the screen.
    await expect(quote.filter({ hasText: judged })).toHaveCount(0, {
      timeout: 15_000,
    });
    // The comment box is opt-in, so a verdict must not have opened one.
    await expect(page.getByLabel("Komentarz (opcjonalny)")).toHaveCount(0);
  });

  test("a comment is saved beside the verdict", async ({ page }) => {
    test.setTimeout(120_000);

    // A fact of this spec's own, already judged by somebody, so no other spec
    // is dealt it and the link opens it all the same.
    const factId = `e2e-verdict-comment-${Date.now()}`;
    const fact = db.collection("extractions").doc(factId);
    const vote = db.collection("votes").doc(`${factId}_test-user`);
    await fact.set({
      url: "http://verdict-comment.example",
      articleUrl: "http://verdict-comment.example",
      articleDomain: "verdict-comment.example",
      fact_type: "employment",
      person: "Ewa Komentowana",
      organization: "Spolka Z Komentarzem",
      role: "prezes zarzadu",
      justification: "Fakt oceniony razem z komentarzem.",
      tag: "e2e",
      createdAt: new Date("2026-01-01T09:00:00.000Z"),
      stats: { votes: { interesting: 0, quality: 0, humanVoted: true } },
    });

    try {
      await logIn(
        page,
        USERS.normal,
        `/ekstrakcje/kategoryzacja?fact=${factId}`,
      );
      await expect(
        page.getByText("Fakt oceniony razem z komentarzem."),
      ).toBeVisible({ timeout: 30_000 });

      await page.getByRole("button", { name: "Skomentuj" }).click();
      await page.getByLabel("Komentarz (opcjonalny)").fill("To inna spolka.");
      await page.getByRole("button", { name: "Błędny" }).click();

      await expect
        .poll(async () => (await vote.get()).data(), { timeout: 15_000 })
        .toMatchObject({
          categoryVotes: { correct: -1 },
          comment: "To inna spolka.",
        });
    } finally {
      await vote.delete();
      await fact.delete();
    }
  });
});
