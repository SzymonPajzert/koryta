import { test, expect } from "@playwright/test";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";

const app =
  getApps().length === 0
    ? initializeApp({ projectId: "demo-koryta-pl" })
    : getApp();
const db = getFirestore(app, "koryta-pl");

/** Two published articles stored without a name, the two ways production
 * has them: an empty `name`, and no `name` field at all. Written for this
 * spec and removed after it. No `publishedDate`, so /zrodla, which orders on
 * it, never lists them to another spec. */
const run = `${Date.now()}${Math.floor(Math.random() * 1e6)}`;
const ARTICLES = {
  empty: `e2eNamelessEmpty${run}`,
  missing: `e2eNamelessMissing${run}`,
};

test.beforeAll(async () => {
  const article = {
    type: "article",
    published: true,
    sourceURL: "https://example.pl/artykul-bez-tytulu",
  };
  await db
    .collection("nodes")
    .doc(ARTICLES.empty)
    .set({ ...article, name: "" });
  await db.collection("nodes").doc(ARTICLES.missing).set(article);
});

test.afterAll(async () => {
  await Promise.all(
    Object.values(ARTICLES).map((id) =>
      db.collection("nodes").doc(id).delete(),
    ),
  );
});

test.describe("An article stored without a name", () => {
  for (const [shape, id] of Object.entries(ARTICLES)) {
    test(`opens at its /entity/ address (${shape} name)`, async ({ page }) => {
      // It has no readable url to be sent on to, so it is drawn here - with a
      // 200, not the 404 of a page that cannot be read.
      const response = await page.goto(`/entity/article/${id}`, {
        waitUntil: "domcontentloaded",
      });
      expect(response?.status()).toBe(200);
      expect(response?.request().redirectedFrom()).toBeNull();
      await expect(page.getByTestId("entity-article-card")).toContainText(
        "Artykuł bez tytułu",
        { timeout: 30_000 },
      );
    });
  }

  test("is answered by the api with an empty name, not a 500", async ({
    request,
  }) => {
    const response = await request.get(`/api/nodes/${ARTICLES.missing}`);
    expect(response.status()).toBe(200);
    expect((await response.json()).node.name).toBe("");
  });
});
