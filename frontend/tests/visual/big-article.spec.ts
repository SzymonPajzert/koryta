import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { readyForElementShot } from "./elementShot";
import { answerForTheBigArticle, BIG_ARTICLE } from "./fixtures/bigArticle";
import { openInApp } from "./openInApp";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** The graph of an article that names more than fifty people, as approved on
 * the design board (article-freeze-r1, 2026-12-23): behind „Pokaż graf
 * powiązań” on every screen, then its frame with a spinner in the middle, then
 * the whole of it. Past 200 nodes the canvas is laid out once, not animated, so
 * that one does not wait for the nodes as ./graph-panel.spec.ts does. */

const ARTICLE = { tag: pageTag("[seoType]/[slug]") };

const section = (page: Page) => page.getByTestId("article-graph-section");

async function openArticle(page: Page) {
  const answer = await answerForTheBigArticle(page);
  await openInApp(page, BIG_ARTICLE);
  await expect(page.getByTestId("article-mention-chip")).toHaveCount(60, {
    timeout: 30_000,
  });
  const button = section(page).getByRole("button", {
    name: "Pokaż graf powiązań",
  });
  await expect(button).toBeVisible();
  await button.scrollIntoViewIfNeeded();
  return { answer, button };
}

test("artykul-duzy-graf-przycisk", ARTICLE, async ({ page }) => {
  test.setTimeout(120_000);
  await openArticle(page);

  await readyForElementShot(page);
  await expect(section(page)).toHaveScreenshot(
    "artykul-duzy-graf-przycisk.png",
  );
});

test("artykul-duzy-graf-czeka", ARTICLE, async ({ page }) => {
  test.setTimeout(120_000);
  const { button } = await openArticle(page);
  await button.click();
  await expect(section(page).getByText("Ładuję...")).toBeVisible({
    timeout: 30_000,
  });

  await readyForElementShot(page);
  await expect(section(page)).toHaveScreenshot("artykul-duzy-graf-czeka.png");
});

test("artykul-duzy-graf", ARTICLE, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  const { answer, button } = await openArticle(page);
  answer();
  await button.click();
  await expect(section(page).locator(".v-ng-node")).toHaveCount(204, {
    timeout: 30_000,
  });
  // The canvas takes its frame 1.6 s after the graph is in (graph/Canvas.vue).
  await page.waitForTimeout(3_000);

  await readyForElementShot(page);
  await expect(section(page)).toHaveScreenshot("artykul-duzy-graf.png");

  await expectFitsThePhone(page, testInfo);
});
