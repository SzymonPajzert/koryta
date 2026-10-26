import { test, expect } from "./test";
import { readyForElementShot } from "./elementShot";
import { feedEmployments, feedPosts, noMilestones } from "./fixtures/homeFeed";
import { openInApp } from "./openInApp";
import { pageTag } from "./pageTags";

/** The blog's posts among the cards of „Co nowego”, on their own: `home.png`
 * has them too, as a band of a page thousands of pixels tall, where a change
 * to one passes under the share of pixels a shot may differ by.
 *
 * One post with a picture, which by date falls inside a row and is drawn after
 * the card that finishes it, and one without, between two rows. Answered in
 * the browser, as in ./home-map.spec.ts. */
test("home-blog", { tag: pageTag("index") }, async ({ page }) => {
  await page.route("**/api/blog", (route) =>
    route.fulfill({ json: feedPosts }),
  );
  await page.route("**/api/edges/recentEmployments**", (route) =>
    route.fulfill({ json: feedEmployments }),
  );
  await page.route("**/api/edges/serviceMilestones**", (route) =>
    route.fulfill({ json: noMilestones }),
  );
  // `/` is swr, so a client-side visit takes its data from the page's
  // payload, rendered on the server. Without one the feed fetches here.
  await page.route("**/_payload.json**", (route) => route.abort());
  await openInApp(page, "/?widok=mapa");

  const feed = page.locator(".event-feed__grid");
  await expect(feed.locator("> *")).toHaveCount(7, { timeout: 30_000 });
  await feed.scrollIntoViewIfNeeded();
  // The picture is lazy, and its card frames it whole or cut to the frame
  // only once it has loaded.
  const picture = feed.locator("img");
  await picture.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      picture.evaluate(
        (img: HTMLImageElement) => img.complete && img.naturalWidth > 0,
      ),
    )
    .toBe(true);
  await readyForElementShot(page);
  await expect(feed).toHaveScreenshot("home-blog.png");
});
