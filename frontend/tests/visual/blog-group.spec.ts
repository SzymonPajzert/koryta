import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { draftsGroup, groupPost, publicGroup } from "./fixtures/blogGroup";
import { readyForFullPage } from "./fullPage";
import { openInApp } from "./openInApp";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** A blog post with a `::group` embed: the post's people, each beside the best
 * of the people tied to them.
 *
 * The seed has no post written on the site, so the post and its group are
 * answered from ./fixtures/blogGroup.ts, on a navigation inside the site,
 * which is when the page asks for both from the browser. */

const POST = { tag: pageTag("blog/[slug]") };

async function openPost(page: Page) {
  await page.route(`**/api/blog/${groupPost.slug}`, (route) =>
    route.fulfill({ json: groupPost }),
  );
  // The flag a signed-in reader's request carries; see useBlogGroup.
  await page.route(`**/api/blog/${groupPost.slug}/group**`, (route) =>
    route.fulfill({
      json:
        new URL(route.request().url()).searchParams.get("latest") === "true"
          ? draftsGroup
          : publicGroup,
    }),
  );
  await openInApp(page, groupPost.path);
  await expect(page.getByTestId("blog-group-row")).toHaveCount(10, {
    timeout: 30_000,
  });
}

test("blog-grupa", POST, async ({ page }, testInfo) => {
  await openPost(page);

  await readyForFullPage(page);
  await expect(page).toHaveScreenshot("blog-grupa.png", { fullPage: true });
  await expectFitsThePhone(page, testInfo);
});

/** Every row, one member's other people, and the names with no known tie. */
test("blog-grupa-otwarta", POST, async ({ page }, testInfo) => {
  await openPost(page);
  await page
    .getByTestId("blog-group-row")
    .first()
    .getByRole("button", { name: "osoby" })
    .click();
  await page.getByTestId("blog-group-more").click();
  await expect(page.getByTestId("blog-group-row")).toHaveCount(11);
  await page.getByTestId("blog-group-rest").click();
  await expect(page.getByText("Leon Bezpowiązany")).toBeVisible();
  // Off the last button: its hover, and the focus ring its click left.
  await page.mouse.move(0, 0);
  await page.evaluate(() =>
    (document.activeElement as HTMLElement | null)?.blur(),
  );

  await readyForFullPage(page);
  await expect(page).toHaveScreenshot("blog-grupa-otwarta.png", {
    fullPage: true,
  });
  await expectFitsThePhone(page, testInfo);
});

/** What a signed-in reader sees besides, marked „szkic”. */
test("blog-grupa-szkice", POST, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await logIn(page, USERS.normal);
  await openPost(page);
  await expect(page.getByText("Szkice widzą tylko zalogowani.")).toBeVisible({
    timeout: 30_000,
  });

  await readyForFullPage(page);
  await expect(page).toHaveScreenshot("blog-grupa-szkice.png", {
    fullPage: true,
  });
  await expectFitsThePhone(page, testInfo);
});
