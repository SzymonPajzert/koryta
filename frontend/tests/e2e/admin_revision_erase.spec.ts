import { test, expect } from "@playwright/test";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getFirestore, Timestamp } from "firebase-admin/firestore";
import { logIn, USERS } from "./helpers/auth";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";

const db = () =>
  getFirestore(
    getApps().length === 0
      ? initializeApp({ projectId: "demo-koryta-pl" })
      : getApp(),
    "koryta-pl",
  );

const NODE = `kasowane-pola-${Date.now()}`;
const PROPOSAL = `${NODE}-propozycja`;

const node = () => db().collection("nodes").doc(NODE);

/** A live page, and a proposal filed before it had a birth date and a main
 * party. */
test.beforeAll(async () => {
  await node().set({
    type: "person",
    name: "Halina Testowa",
    parties: ["PSL", "PiS"],
    mainParty: "PSL",
    birthDate: "1962-05-14",
    published: true,
    revision_id: db().collection("revisions").doc(`${NODE}-import`),
  });
  await db()
    .collection("revisions")
    .doc(PROPOSAL)
    .set({
      node_id: NODE,
      collection: "nodes",
      data: { type: "person", name: "Halina Testowa", parties: ["PiS"] },
      update_time: Timestamp.now(),
      update_user: "test-user",
      update_automatic: false,
      status: "pending",
    });
});

test.afterAll(async () => {
  await node().delete();
  await db().collection("revisions").doc(PROPOSAL).delete();
});

test("approving a proposal that would take fields off a page asks first", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await logIn(page, USERS.admin, `/admin/rewizje/${NODE}`);
  const approve = page.getByTestId(`approve-${PROPOSAL}`);
  const dialog = page.getByTestId("erase-dialog");

  await approve.click({ timeout: 30_000 });
  await expect(dialog).toContainText("Zatwierdzenie usunie 2 pola");
  await expect(dialog.locator("dl")).toContainText("data urodzenia");
  await expect(dialog.locator("dl")).toContainText("1962-05-14");
  await expect(dialog.locator("dl")).toContainText("partia główna");

  await dialog.getByRole("button", { name: "Anuluj" }).click();
  await expect(dialog).toBeHidden();
  expect((await node().get()).data()).toMatchObject({
    birthDate: "1962-05-14",
    parties: ["PSL", "PiS"],
  });

  await approve.click();
  await dialog.getByTestId("erase-confirm").click();
  await expect(page.getByText("Zatwierdzono tę wersję.")).toBeVisible({
    timeout: 30_000,
  });
  await expect(dialog).toBeHidden();
  const written = (await node().get()).data()!;
  expect(written).toMatchObject({ parties: ["PiS"], published: true });
  expect(written).not.toHaveProperty("birthDate");
  expect(written).not.toHaveProperty("mainParty");
});
