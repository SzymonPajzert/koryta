import { test, expect, type Page } from "@playwright/test";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { waitForLoginFormHydrated } from "./helpers/login";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";

/** An account of its own, which has answered the newsletter question, so
 * nothing is left to ask it on /login. */
async function account(emailVerified: boolean) {
  const admin =
    getApps().length === 0
      ? initializeApp({ projectId: "demo-koryta-pl" })
      : getApp();
  const email = `goes-on-${Date.now()}@example.com`;
  const { uid } = await getAuth(admin).createUser({
    email,
    emailVerified,
    password: "password123",
  });
  await getFirestore(admin, "koryta-pl")
    .collection("users")
    .doc(uid)
    .set({ newsletter: { callsToAction: false, recentPeople: false } });
  return email;
}

async function signIn(page: Page, email: string) {
  await page.goto("/login?redirect=%2Fo-nas", {
    waitUntil: "domcontentloaded",
  });
  await waitForLoginFormHydrated(page);
  await page.locator("input#email").fill(email);
  await page.locator("input#password").fill("password123");

  // Whether the greeting was there at any moment, however short.
  await page.evaluate(() => {
    const seen = window as { greeted?: boolean };
    new MutationObserver(() => {
      seen.greeted ||= document.body.textContent.includes("Cześć");
    }).observe(document.body, { childList: true, subtree: true });
  });
  await page.locator('button[type="submit"]').click({ force: true });
}

const greeted = (page: Page) =>
  page.evaluate(() => !!(window as { greeted?: boolean }).greeted);

test.describe("Signing in on /login", () => {
  test("goes on at once, without a greeting", async ({ page }) => {
    await signIn(page, await account(true));
    await page.waitForURL((url) => url.pathname === "/o-nas");
    expect(await greeted(page)).toBe(false);
  });

  test("greets a reader whose address is not confirmed", async ({ page }) => {
    await signIn(page, await account(false));
    await expect(page.getByText("Zweryfikuj swój adres email.")).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Wyślij ponownie" }),
    ).toBeVisible();
    await page.getByRole("button", { name: "Wróć do przeglądania" }).click();
    await page.waitForURL((url) => url.pathname === "/o-nas");
    expect(await greeted(page)).toBe(true);
  });
});
