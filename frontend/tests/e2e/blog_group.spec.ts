import { test, expect, type Page } from "@playwright/test";
import { getApp, getApps, initializeApp } from "firebase-admin/app";
import { FieldPath, getFirestore } from "firebase-admin/firestore";
import { authorizationFor, logIn, USERS } from "./helpers/auth";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";

/** A post written on the site that shows a group of people: what a logged out
 * reader is shown of it, and what a signed-in one is shown besides.
 *
 * It seeds its own people, invented, because the group is about which pages
 * and relations are published. The post, its group and its publication go
 * through the admin's own endpoints. Ids carry no dash: `parseEntityUrlSlug`
 * splits a page's address on the last one. */
const PREFIX = "bloggroup";
const RUN = Date.now();
const SLUG = `zz-grupa-${RUN}`;
const id = (who: string) => `${PREFIX}${RUN}${who}`;
const name = (who: string) => `${who} Grupowy ${RUN}`;

/** Members: `Tied` has a published relation to `Kin` and a draft one to
 * `Hidden`, whose page is a draft; `Alone` has nobody; `Draft` is a member
 * whose own page is a draft. */
const MEMBERS = ["Tied", "Alone", "Draft"] as const;
const DRAFT_PAGES = new Set(["Draft", "Hidden"]);

const db = () =>
  getFirestore(
    getApps().length === 0
      ? initializeApp({ projectId: "demo-koryta-pl" })
      : getApp(),
    "koryta-pl",
  );

/** Everything any run of this spec has left: its people and relations by the
 * prefix of their ids, its post and the group's edges by the post. */
async function clear() {
  const stale: FirebaseFirestore.DocumentReference[] = [];
  for (const collection of ["nodes", "edges"]) {
    const found = await db()
      .collection(collection)
      .where(FieldPath.documentId(), ">=", PREFIX)
      .where(FieldPath.documentId(), "<", `${PREFIX}￿`)
      .get();
    stale.push(...found.docs.map((doc) => doc.ref));
  }
  const posts = await db()
    .collection("nodes")
    .where("blog.slug", ">=", "zz-grupa-")
    .where("blog.slug", "<", "zz-grupa-￿")
    .get();
  for (const post of posts.docs) {
    const edges = await db()
      .collection("edges")
      .where("source", "==", post.id)
      .get();
    stale.push(post.ref, ...edges.docs.map((doc) => doc.ref));
  }
  const batch = db().batch();
  stale.forEach((ref) => batch.delete(ref));
  await batch.commit();
}

// One post for the file: `RUN` is a module's own, and each worker is a fresh
// module, so tests spread over workers would each seed a group of theirs.
test.describe.configure({ mode: "serial" });

let postId = "";

test.beforeAll(async ({ request }) => {
  await clear();
  const batch = db().batch();
  for (const who of [...MEMBERS, "Kin", "Hidden"]) {
    batch.set(db().collection("nodes").doc(id(who)), {
      type: "person",
      name: name(who),
      published: !DRAFT_PAGES.has(who),
      revision_id: "seeded",
      stats: { nodeGroupSize: 1, isApproved: !DRAFT_PAGES.has(who) },
    });
  }
  batch.set(db().collection("nodes").doc(id("Firma")), {
    type: "place",
    name: `Firma Grupowa ${RUN}`,
    published: true,
    isPublic: true,
    stats: { nodeGroupSize: 1, isApproved: true },
  });
  const relate = (key: string, data: Record<string, unknown>) =>
    batch.set(db().collection("edges").doc(id(key)), data);
  relate("e1", {
    type: "connection",
    source: id("Kin"),
    target: id("Tied"),
    name: "brat",
    published: true,
  });
  relate("e2", {
    type: "connection",
    source: id("Hidden"),
    target: id("Tied"),
    name: "siostra",
    published: false,
  });
  relate("e3", {
    type: "employed",
    source: id("Kin"),
    target: id("Firma"),
    name: "Prezes zarządu",
    start_date: "2024-05-13",
    published: true,
  });
  await batch.commit();

  const headers = await authorizationFor(request, USERS.admin);
  const saved = await request.post("/api/admin/blog/save", {
    headers,
    data: {
      meta: {
        title: `Grupa testowa ${RUN}`,
        slug: SLUG,
        description: "Wpis z grupą osób.",
        date: "2026-01-02",
        authors: ["Zespół Koryta.pl"],
      },
      content: 'Tekst nad listą.\n\n::group{title="Kto głosował"}\n::\n',
    },
  });
  expect(saved.ok()).toBe(true);
  postId = ((await saved.json()) as { id: string }).id;

  // By id and by the page's address, as the editor's pasted list may have it.
  const changed = await request.post("/api/admin/blog/group", {
    headers,
    data: {
      id: postId,
      add: [
        { ref: id("Tied"), label: "za" },
        { ref: `https://koryta.pl/osoba/alone-grupowy-${id("Alone")}` },
        { ref: id("Draft"), label: "za" },
      ],
    },
  });
  expect(await changed.json()).toMatchObject({
    changed: { unresolved: [], published: [] },
    group: { counts: { total: 3, public: 0 } },
  });

  const published = await request.post("/api/admin/blog/publish", {
    headers,
    data: { id: postId, published: true },
  });
  expect(await published.json()).toMatchObject({
    published: true,
    membersPublished: 2,
  });
});

test.afterAll(clear);

const row = (page: Page) => page.getByTestId("blog-group-row");

test("shows a logged out reader the published people and ties alone", async ({
  page,
  request,
}) => {
  // The document itself: a draft hidden by the browser would still be in it.
  const html = await (await request.get(`/blog/${SLUG}`)).text();
  expect(html).toContain(name("Tied"));
  expect(html).toContain(name("Kin"));
  expect(html).not.toContain(name("Draft"));
  expect(html).not.toContain(name("Hidden"));

  await page.goto(`/blog/${SLUG}`);
  await expect(page.getByTestId("blog-embed-error")).toHaveCount(0);
  await expect(row(page)).toHaveCount(1);
  await expect(row(page)).toContainText(name("Tied"));
  await expect(row(page)).toContainText(
    `Firma Grupowa ${RUN} · Prezes zarządu · 2024-05-13 - obecnie`,
  );
  await expect(row(page)).toContainText("1 osoba");

  // Nobody known is a line that opens the names, not a „0”.
  const rest = page.getByTestId("blog-group-rest");
  await expect(rest).toContainText("i 1 osoba bez znanych powiązań");
  // Clicked until it takes: before hydration the button does nothing.
  await expect(async () => {
    if ((await rest.getAttribute("aria-expanded")) !== "true") {
      await rest.click();
    }
    await expect(page.getByRole("link", { name: name("Alone") })).toBeVisible({
      timeout: 1_000,
    });
  }).toPass({ timeout: 30_000 });
  await expect(page.getByText(name("Draft"))).toHaveCount(0);
});

test("shows a signed-in reader the drafts too, marked", async ({ page }) => {
  await logIn(page, USERS.normal);
  await page.goto(`/blog/${SLUG}`);

  await expect(page.getByText("Szkice widzą tylko zalogowani.")).toBeVisible({
    timeout: 30_000,
  });
  await expect(row(page)).toContainText("2 osoby");
  await row(page).getByRole("button", { name: "osoby" }).click();
  await expect(
    row(page)
      .getByRole("listitem")
      .filter({ hasText: name("Hidden") }),
  ).toContainText("szkic");

  await page.getByTestId("blog-group-rest").click();
  await expect(
    page.getByRole("listitem").filter({ hasText: name("Draft") }),
  ).toContainText("szkic");
});

test("leaves the group to the editor, which shows who is waiting", async ({
  page,
  request,
}) => {
  // The generic relation form cannot add a member.
  const added = await request.post("/api/edges/create", {
    headers: await authorizationFor(request, USERS.normal),
    data: { type: "mentions", source: postId, target: id("Kin") },
  });
  expect(added.status()).toBe(409);

  await logIn(page, USERS.admin, `/admin/blog?id=${postId}`);
  await expect(page.locator("[data-group-counts]")).toHaveText(
    "2 publicznie · 1 szkic",
    { timeout: 30_000 },
  );
  await expect(
    page.locator(`[data-group-member="${id("Draft")}"]`),
  ).toContainText("szkic strony");
  // The preview draws the panel's group.
  await page.getByRole("button", { name: "Podgląd", exact: true }).click();
  const row = page.locator("[data-blog-preview]").getByTestId("blog-group-row");
  await expect(row).toBeVisible();
  await expect(row).toContainText(name("Tied"));
});
