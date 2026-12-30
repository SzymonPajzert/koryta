import {
  test,
  expect,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { authorizationFor, logIn, USERS } from "./helpers/auth";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.GCLOUD_PROJECT = "demo-koryta-pl";

const db = () =>
  getFirestore(
    getApps().length === 0
      ? initializeApp({ projectId: "demo-koryta-pl" })
      : getApp(),
    "koryta-pl",
  );

/** An article of its own for each test, which names Anna Nowak (3) and is the
 * source of the post Piotr Wiśniewski (4) has at the seeded company (2), all of
 * it published. */
async function publishedArticle() {
  // No hyphen: a page's address ends in one and the id.
  const id = `usuwanie${Date.now()}${Math.floor(Math.random() * 1e6)}`;
  await db()
    .collection("nodes")
    .doc(id)
    .set({
      type: "article",
      name: "Nowy zarząd spółki wodociągowej",
      sourceURL: `https://example.com/${id}`,
      published: true,
    });
  await db().collection("edges").doc(`${id}-m`).set({
    source: id,
    target: "3",
    type: "mentions",
    published: true,
  });
  await db()
    .collection("edges")
    .doc(`${id}-r`)
    .set({
      source: "4",
      target: "2",
      type: "employed",
      name: "Rada Nadzorcza",
      start_date: "2024-05-06",
      references: [id],
      published: true,
    });
  return id;
}

/** What is waiting for an administrator about one relation. */
async function proposalsAbout(edgeId: string) {
  const { docs } = await db()
    .collection("revisions")
    .where("node_id", "==", edgeId)
    .get();
  return docs.filter((doc) => doc.data().status === "pending");
}

async function approve(request: APIRequestContext, revisionId: string) {
  const response = await request.post("/api/revisions/approve", {
    headers: await authorizationFor(request, USERS.admin),
    data: { revision_id: revisionId },
  });
  expect(response.ok()).toBe(true);
}

const chip = (page: Page) =>
  page.getByTestId("article-mention-chip").filter({ hasText: "Anna Nowak" });

test.describe("Taking something published off, as a reader", () => {
  test("a mention stays until an administrator agrees", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    const article = await publishedArticle();
    // As whoever is signed in reads it: a logged out reader's answer is kept
    // for hours.
    const named = async () => {
      const response = await request.get(
        `/api/articles/${article}/relations?latest=true`,
        { headers: await authorizationFor(request) },
      );
      const { mentions } = (await response.json()) as {
        mentions: { nodeId: string }[];
      };
      return mentions.map((mention) => mention.nodeId);
    };

    await logIn(page, USERS.normal, `/entity/article/${article}`);
    await expect(chip(page)).toBeVisible({ timeout: 30_000 });
    await chip(page).getByTestId("article-mention-remove").click();

    await expect(page.getByTestId("article-mention-notice")).toHaveText(
      "Usunięcie czeka na administratora.",
      { timeout: 30_000 },
    );
    await expect(chip(page)).toBeVisible();
    expect(await named()).toEqual(["3"]);

    // Asked again, it is the same proposal.
    await chip(page).getByTestId("article-mention-remove").click();
    await expect(page.getByTestId("article-mention-notice")).toBeVisible();
    const waiting = await proposalsAbout(`${article}-m`);
    expect(waiting).toHaveLength(1);

    await approve(request, waiting[0]!.id);
    await expect.poll(named, { timeout: 30_000 }).toEqual([]);
  });

  test("a source stays until an administrator agrees", async ({
    page,
    request,
  }) => {
    test.setTimeout(180_000);
    const article = await publishedArticle();
    const sources = async () => {
      const response = await request.get(
        `/api/edges/${article}-r/references?latest=true`,
        { headers: await authorizationFor(request) },
      );
      const body = (await response.json()) as { sources: { id: string }[] };
      return body.sources.map((source) => source.id);
    };

    await logIn(page, USERS.normal, `/entity/article/${article}`);
    await page.getByTestId(`sourced-edge-detach-${article}-r`).click({
      timeout: 30_000,
    });

    await expect(page.getByTestId("article-source-notice")).toHaveText(
      "Usunięcie czeka na administratora.",
      { timeout: 30_000 },
    );
    await expect(page.getByTestId(`sourced-edge-${article}-r`)).toBeVisible();
    expect(await sources()).toEqual([article]);

    const waiting = await proposalsAbout(`${article}-r`);
    expect(waiting).toHaveLength(1);
    await approve(request, waiting[0]!.id);
    await expect.poll(sources, { timeout: 30_000 }).toEqual([]);
  });
});
