import { test, expect } from "./test";
import type { Page } from "@playwright/test";
import type {
  RecentEmployment,
  RecentEmployments,
} from "../../server/api/edges/recentEmployments.get";
import { readyForElementShot } from "./elementShot";
import { openInApp } from "./openInApp";
import { pageTag } from "./pageTags";

/** „Co nowego” when the jobs cannot be read: on the first load, and after a
 * click on „Pokaż więcej”. Answered in the browser, as in ./home-map.spec.ts.
 * Everybody here is invented. */
const employment = (
  id: string,
  personName: string,
  start_date: string,
): RecentEmployment => ({
  id,
  personId: `os${id}`,
  personName,
  parties: [],
  companyId: "wodociagi",
  companyName: "Wodociągi Przykładowe",
  companyIsPublic: true,
  role: "Członek zarządu",
  start_date,
  end_date: null,
});

const firstPage: RecentEmployments = {
  employments: [
    employment("z1", "Anna Przykładowa", "2026-08-28"),
    employment("z2", "Jan Testowy", "2026-08-18"),
  ],
  nextCursor: "2026-08-18|z2",
};

/** Opens the home page with the jobs answered by `answer`, 503 for null. */
async function openHome(
  page: Page,
  answer: (url: URL) => RecentEmployments | null,
) {
  await page.route("**/api/edges/recentEmployments**", (route) => {
    const json = answer(new URL(route.request().url()));
    return json ? route.fulfill({ json }) : route.fulfill({ status: 503 });
  });
  // No blog posts among them: a build holds as many as it holds.
  await page.route("**/api/blog", (route) => route.fulfill({ json: [] }));
  // `/` is swr, so a client-side visit takes its data from the page's
  // payload, rendered on the server. Without one the feed fetches here.
  await page.route("**/_payload.json**", (route) => route.abort());
  await openInApp(page, "/?widok=mapa");
}

test("home-feed-error", { tag: pageTag("index") }, async ({ page }) => {
  await openHome(page, () => null);

  const alert = page.getByTestId("home-event-feed-error");
  await expect(alert).toBeVisible({ timeout: 30_000 });
  await readyForElementShot(page);
  await expect(alert).toHaveScreenshot("home-feed-error.png");
});

test("home-feed-error-more", { tag: pageTag("index") }, async ({ page }) => {
  await openHome(page, (url) =>
    url.searchParams.has("cursor") ? null : firstPage,
  );

  const feed = page.getByTestId("home-event-feed");
  await feed.getByRole("button", { name: "Pokaż więcej" }).click();
  await expect(
    feed.getByRole("button", { name: "Spróbuj ponownie" }),
  ).toBeVisible();
  await readyForElementShot(page);
  await expect(feed).toHaveScreenshot("home-feed-error-more.png");
});
