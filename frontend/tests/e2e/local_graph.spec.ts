import { test, expect } from "@playwright/test";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { logIn, USERS } from "./helpers/auth";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

const app =
  getApps().length === 0
    ? initializeApp({ projectId: "demo-koryta-pl" })
    : getApp();
const db = getFirestore(app, "koryta-pl");

/** v-network-graph draws the labels as SVG text, which `getByText` will not
 * find - it reads innerText, and SVG elements have none. */
const label = (page: import("@playwright/test").Page, name: string) =>
  page.locator("svg text").filter({ hasText: name });

test.describe("Local graph", () => {
  test("an entity page shows the node and its neighbours", async ({ page }) => {
    test.setTimeout(60_000); // The force directed layout takes a while to settle

    await page.goto("/osoba/jan-kowalski-1", { waitUntil: "domcontentloaded" });

    await expect(label(page, "Jan Kowalski").first()).toBeVisible({
      timeout: 30_000,
    });
    // Both seeded neighbours: the employer and the person he is linked to
    await expect(label(page, "Orlen").first()).toBeVisible({ timeout: 30_000 });
    await expect(label(page, "Anna Nowak").first()).toBeVisible({
      timeout: 30_000,
    });
  });

  test("/graf draws the graph around the node it is given", async ({
    page,
  }) => {
    test.setTimeout(60_000); // The force directed layout takes a while to settle

    // Orlen, seeded as node 2, in the shape everything linking here uses: the
    // "Graf połączeń" button on a place and the omni search both name the node
    // in `?miejsce=`. The page used to ignore the query and centre on a
    // hardcoded id of "0", which nothing in the data carries, so it drew an
    // empty canvas whatever you clicked.
    await page.goto("/graf?miejsce=2", { waitUntil: "domcontentloaded" });

    await expect(label(page, "Orlen").first()).toBeVisible({ timeout: 30_000 });
    await expect(label(page, "Jan Kowalski").first()).toBeVisible({
      timeout: 30_000,
    });
  });

  test("a company with no people is on its own graph", async ({ page }) => {
    test.setTimeout(60_000);

    await page.goto("/graf?miejsce=company-empty", {
      waitUntil: "domcontentloaded",
    });

    await expect(label(page, "Firma Pusta").first()).toBeVisible({
      timeout: 30_000,
    });
  });

  /** The server renders /graf for nobody in particular, so a full load opens on
   * the public graph. Signing in through /login reaches the page inside the
   * app, with the token there from the start, so the page is loaded again. */
  test("/graf shows a signed in reader the drafts on a full load", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const stamp = `${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    const company = `e2e-graf-spolka-${stamp}`;
    const person = `e2e-graf-osoba-${stamp}`;
    const post = `e2e-graf-etat-${stamp}`;
    await db.collection("nodes").doc(company).set({
      type: "place",
      name: "Zakład Szkicowy",
      published: true,
    });
    await db.collection("nodes").doc(person).set({
      type: "person",
      name: "Halina Szkicowa",
      published: false,
    });
    await db.collection("edges").doc(post).set({
      type: "employed",
      source: person,
      target: company,
      name: "Zarząd",
      published: false,
    });

    try {
      const target = `/graf?miejsce=${company}`;
      await logIn(page, USERS.normal, target);
      await page.goto(target, { waitUntil: "domcontentloaded" });

      await expect(label(page, "Halina Szkicowa").first()).toBeVisible({
        timeout: 30_000,
      });
    } finally {
      await db.collection("edges").doc(post).delete();
      await db.collection("nodes").doc(person).delete();
      await db.collection("nodes").doc(company).delete();
    }
  });
});
