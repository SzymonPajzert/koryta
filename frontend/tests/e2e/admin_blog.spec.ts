import { test, expect } from "@playwright/test";
import { getApp, getApps, initializeApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { authorizationFor, logIn, USERS } from "./helpers/auth";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";

/** A blog post written on the site: from /admin/blog to /blog, past the ways
 * into an article that must not reach a post, and off the site again.
 *
 * Its title carries the run, and so does its address, so nothing an earlier
 * run left in the emulator is in the way. */
const RUN = Date.now();
const TITLE = `Wpis testowy ${RUN}`;
const SLUG = `wpis-testowy-${RUN}`;

const db = () =>
  getFirestore(
    getApps().length === 0
      ? initializeApp({ projectId: "demo-koryta-pl" })
      : getApp(),
    "koryta-pl",
  );

/** Out of the feed and the lists other specs read. */
test.afterAll(async () => {
  const posts = await db()
    .collection("nodes")
    .where("blog.slug", "==", SLUG)
    .get();
  for (const post of posts.docs) {
    const revisions = await db()
      .collection("revisions")
      .where("node_id", "==", post.id)
      .get();
    const batch = db().batch();
    revisions.docs.forEach((doc) => batch.delete(doc.ref));
    batch.delete(post.ref);
    await batch.commit();
  }
});

test("an admin writes a post, puts it live and takes it off", async ({
  page,
  request,
}) => {
  test.setTimeout(180_000);
  await logIn(page, USERS.admin, "/admin/blog");
  await page.locator("[data-blog-new]").click();

  // The address follows the title.
  await page.locator("[data-blog-title] input").fill(TITLE);
  await expect(page.locator("[data-blog-slug] input")).toHaveValue(SLUG);
  await page
    .locator("[data-blog-description] textarea")
    .first()
    .fill("Opis wpisu testowego.");

  // Markdown a save would refuse is named, and cannot be saved.
  const text = page.locator("[data-blog-content] textarea").first();
  await text.fill("# Nagłówek pierwszego stopnia");
  await expect(page.locator("[data-blog-problems]")).toContainText(
    "śródtytuły zaczynaj od „##”",
  );
  await expect(page.locator("[data-blog-save]")).toBeDisabled();

  await text.fill("## Śródtytuł\n\nTreść wpisu testowego.");
  await expect(page.locator("[data-blog-problems]")).toHaveCount(0);
  await page.getByRole("button", { name: "Podgląd", exact: true }).click();
  await expect(
    page.locator("[data-blog-preview]").getByText("Treść wpisu testowego."),
  ).toBeVisible();
  await page.locator("[data-blog-save]").click();
  await expect(page.getByText("Zapisano.")).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/blog\?id=/);
  const id = new URL(page.url()).searchParams.get("id")!;

  // A draft is nobody's to read, a signed-in reader included.
  const headers = await authorizationFor(request, USERS.normal);
  /** What the pickers of a source list. */
  const sources = async () => {
    const url = "/api/nodes?type=article&latest=true";
    return await (await request.get(url, { headers })).text();
  };
  expect((await request.get(`/blog/${SLUG}`)).status()).toBe(404);
  expect(await (await request.get("/api/blog")).text()).not.toContain(SLUG);
  const draft = await request.get(`/api/nodes/${id}?latest=true`, { headers });
  expect(draft.status()).toBe(404);
  expect(await sources()).not.toContain(SLUG);

  await page.locator("[data-blog-publish]").click();
  await page.locator("[data-blog-confirm-yes]").click();
  await expect(page.getByText("Opublikowano.")).toBeVisible();

  // Live at its address, in the list and in the home page's feed.
  const live = await request.get(`/blog/${SLUG}`);
  expect(live.status()).toBe(200);
  expect(await live.text()).toContain("Treść wpisu testowego.");
  expect(await (await request.get("/api/blog")).text()).toContain(SLUG);
  expect(await (await request.get(`/?latest=${RUN}`)).text()).toContain(
    `blog-post-card-${SLUG}`,
  );
  // The article page it would otherwise have leads there for good.
  const article = await request.get(`/artykul/${SLUG}-${id}`, {
    maxRedirects: 0,
  });
  expect(article.status()).toBe(301);
  expect(article.headers()["location"]).toBe(`/blog/${SLUG}`);

  // It is no article to anybody else: not to change, not to add people to,
  // and not a source to file or to cite.
  const edit = await request.post("/api/revisions/create", {
    headers,
    data: { node_id: id, name: "Inny tytuł", content: "Inna treść." },
  });
  expect(edit.status()).toBe(409);
  const mention = await request.post(`/api/articles/${id}/mentions`, {
    headers,
    data: { add: ["1"], remove: [] },
  });
  expect(mention.status()).toBe(409);
  const source = await request.post("/api/ingest/article", {
    headers,
    data: { url: `https://koryta.pl/blog/${SLUG}`, name: TITLE },
  });
  expect(source.status()).toBe(422);
  expect(await sources()).not.toContain(SLUG);
  const cited = await request.post("/api/edges/create", {
    headers,
    data: { type: "connection", source: "1", target: "2", references: [id] },
  });
  expect(cited.status()).toBe(422);

  await page.locator("[data-blog-unpublish]").click();
  await page.locator("[data-blog-confirm-yes]").click();
  await expect(page.getByText("Wycofano.")).toBeVisible();
  expect((await request.get(`/blog/${SLUG}`)).status()).toBe(404);
  expect(await (await request.get("/api/blog")).text()).not.toContain(SLUG);
});
