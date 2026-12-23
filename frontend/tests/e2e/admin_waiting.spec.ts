import { test, expect, type Page } from "@playwright/test";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { logIn, USERS } from "./helpers/auth";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";

/** „Czekają na odpowiedź” on /admin and the number on „Admin”, as the owner
 * and as another admin see them: whose work is on the list, and that the
 * number is the list's.
 *
 * Here as well as in the unit tests because the work left out is left out by
 * a `not-in` and an `or`, and the owner is found by walking the accounts:
 * only a real Firestore and a real auth service say whether they take that.
 * (Not whether production has the index for it - the emulator needs none.) */
const RUN = Date.now();
const VOLUNTEER = `czeka${RUN}`;
/** Somebody who only sent a request from /rodo, which the owner alone reads. */
const PETITIONER = `wniosek${RUN}`;
const EDITOR = {
  uid: `redaktorka${RUN}`,
  email: `redaktorka${RUN}@example.com`,
  password: "password123",
};

/** The emulator app, created on first use: whether another spec has made one
 * in this worker already is a matter of which ran first. */
const app = () =>
  getApps().length === 0
    ? initializeApp({ projectId: "demo-koryta-pl" })
    : getApp();
const db = () => getFirestore(app(), "koryta-pl");

const written: FirebaseFirestore.DocumentReference[] = [];
async function write(collection: string, id: string, data: object) {
  const ref = db().collection(collection).doc(id);
  written.push(ref);
  await ref.set(data);
}

/** Everything is dated years ago, so that it heads the list whatever other
 * specs file meanwhile. */
const firstOf = (year: number) => new Date(`${year}-01-01T10:00:00Z`);

/** A pending proposal filed by hand, on an entry of its own. */
async function propose(name: string, uid: string, year: number) {
  const id = `czeka${RUN}${name}`;
  const data = { name: `Propozycja ${name}`, type: "person" };
  await write("nodes", id, { ...data, published: false });
  await write("revisions", id, {
    node_id: id,
    collection: "nodes",
    data,
    update_time: Timestamp.fromDate(firstOf(year)),
    update_user: uid,
    update_automatic: false,
    status: "pending",
  });
}

const report = (name: string, uid: string, year: number, kind = "bug") =>
  write("feedback", `czeka${RUN}${name}`, {
    kind,
    message: `Zgłoszenie ${name} ${RUN}`,
    context: { route: "/", pageTitle: "Koryta.pl" },
    createdAt: firstOf(year).toISOString(),
    adminStatus: "new",
    userUid: uid,
    slack: { state: "sent" },
  });

const ownerUid = async () =>
  (await getAuth(app()).getUserByEmail(USERS.admin.email)).uid;

test.beforeAll(async () => {
  await getAuth(app()).createUser(EDITOR);
  await getAuth(app()).setCustomUserClaims(EDITOR.uid, {
    admin: true,
    newAdmin: true,
  });
  // Answered, so the question about mail does not cover the page.
  await write("users", EDITOR.uid, {
    newsletter: { callsToAction: false, recentPeople: false },
  });

  await propose("dawna", VOLUNTEER, 2020);
  await propose("nowsza", VOLUNTEER, 2021);
  await report("czytelniczki", VOLUNTEER, 2021);
  await report("rodo", PETITIONER, 2020, "gdpr");
  // Waiting longer than anybody's, so on top of any list they are on.
  const owner = await ownerUid();
  await propose("wlasciciela", owner, 2019);
  await report("wlasciciela", owner, 2019);
  await propose("redaktorki", EDITOR.uid, 2019);
});

test.afterAll(async () => {
  // A proposal before the entry it is about.
  for (const ref of written.reverse()) await ref.delete();
  await getAuth(app()).deleteUser(EDITOR.uid);
});

const row = (page: Page, uid: string) =>
  page.locator(`[data-waiting-person="${uid}"]`);
const number = (page: Page) => page.locator("[data-admin-waiting]");

/** Opens /admin until the volunteer is on the list: the server keeps an
 * answer for a minute, and another spec may have asked before this one
 * wrote. */
async function openPanel(page: Page) {
  await expect(async () => {
    await page.goto("/admin");
    await expect(row(page, VOLUNTEER)).toBeVisible({ timeout: 10_000 });
  }).toPass({ timeout: 100_000 });
}

/** The proposals and the reports the list says there are, together. */
async function listed(page: Page) {
  const sum = await page.locator(".waiting__sum").innerText();
  return String(
    sum
      .match(/\d+/g)!
      .map(Number)
      .reduce((all, count) => all + count, 0),
  );
}

test("the owner sees what others sent, and opens one person's pile", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await logIn(page, USERS.admin);
  await openPanel(page);

  await expect(row(page, await ownerUid())).toHaveCount(0);
  await expect(row(page, EDITOR.uid)).toBeVisible();
  await expect(row(page, PETITIONER)).toBeVisible();
  await expect(number(page)).toHaveText(await listed(page));

  const reports = row(page, VOLUNTEER).locator("[data-waiting-reports]");
  await expect(reports).toHaveText(/1\s+zgłoszenie/);
  await reports.click();
  await page.waitForURL(/\/admin\/opinie\?author=/, { timeout: 30_000 });
  await expect(page.locator("[data-report-row]")).toHaveCount(1, {
    timeout: 30_000,
  });
  await expect(page.locator("[data-report-row]")).toContainText(
    `Zgłoszenie czytelniczki ${RUN}`,
  );

  await page.goBack();
  const proposals = row(page, VOLUNTEER).locator("[data-waiting-proposals]");
  await expect(proposals).toHaveText(/2\s+propozycje/, { timeout: 30_000 });
  await proposals.click();
  await page.waitForURL(/\/admin\/rewizje\?author=/, { timeout: 30_000 });
  await expect(page.locator("#kolejka [data-proposal-row]")).toHaveCount(2, {
    timeout: 30_000,
  });
});

test("another admin sees neither their own work nor the owner's", async ({
  page,
}) => {
  test.setTimeout(300_000);
  await logIn(page, EDITOR);
  await openPanel(page);

  await expect(row(page, await ownerUid())).toHaveCount(0);
  await expect(row(page, EDITOR.uid)).toHaveCount(0);
  await expect(row(page, PETITIONER)).toHaveCount(0);
  await expect(number(page)).toHaveText(await listed(page));

  // On any other page the number is counted, not added up from the list, and
  // has to come to the same. Retried past the minute both are kept for, in
  // case another spec files something between the two.
  await expect(async () => {
    await page.goto("/admin");
    await expect(number(page)).toBeVisible({ timeout: 10_000 });
    const added = await listed(page);
    await page.goto("/crawler");
    await expect(number(page)).toHaveText(added, { timeout: 10_000 });
  }).toPass({ timeout: 150_000, intervals: [1000, 20_000] });
});
