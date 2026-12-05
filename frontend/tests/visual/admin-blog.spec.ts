import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import {
  editedPost,
  editorGroup,
  editorPosts,
  editorPreview,
} from "./fixtures/blogEditor";
import { readyForFullPage } from "./fullPage";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** /admin/blog with a saved draft open: the fields beside the post as readers
 * would see it on a desktop, and one of the two at a time on a phone, over the
 * panel with the post's group.
 *
 * Answered from ./fixtures/blogEditor.ts: /admin/** is drawn in the browser
 * only (`ssr: false`), where a route can answer it. */

const BLOG = { tag: pageTag("admin/blog") };

async function openEditor(page: Page) {
  const answers: Record<string, unknown> = {
    "/api/admin/blog/posts": editorPosts,
    "/api/admin/blog/post": editedPost,
    "/api/admin/blog/group": editorGroup,
    "/api/admin/blog/preview": editorPreview,
  };
  await page.route("**/api/admin/blog/**", (route) => {
    const json = answers[new URL(route.request().url()).pathname];
    return json
      ? route.fulfill({ json })
      : route.fulfill({ status: 404, json: { message: "fixture" } });
  });
  await logIn(page, USERS.admin, `/admin/blog?id=${editedPost.id}`);
  await expect(page.locator("[data-blog-title] input")).toHaveValue(
    editedPost.meta.title,
    { timeout: 30_000 },
  );
  await expect(page.getByTestId("blog-callout")).toHaveCount(1);
  await expect(page.locator("[data-group-member]")).toHaveCount(6);
  // The preview draws the panel's group.
  await expect(page.getByTestId("blog-group-row")).toHaveCount(4);
}

test("admin-blog", BLOG, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await openEditor(page);

  await readyForFullPage(page);
  await expect(page).toHaveScreenshot("admin-blog.png", {
    fullPage: true,
    // Set in the system's monospace, which differs between machines.
    mask: [page.locator("[data-blog-content] textarea")],
  });
  await expectFitsThePhone(page, testInfo);
});

test("admin-blog-podglad", BLOG, async ({ page }, testInfo) => {
  test.skip(
    testInfo.project.name !== "visual-mobile",
    "a desktop shows the preview beside the fields",
  );
  test.setTimeout(120_000);
  await openEditor(page);
  await page
    .locator("[data-blog-panes]")
    .getByRole("button", { name: "Podgląd" })
    .click();
  await expect(page.locator("[data-blog-preview]")).toBeVisible();
  // Off the switch: its hover tint.
  await page.mouse.move(0, 0);

  await readyForFullPage(page);
  await expect(page).toHaveScreenshot("admin-blog-podglad.png", {
    fullPage: true,
  });
  await expectFitsThePhone(page, testInfo);
});
