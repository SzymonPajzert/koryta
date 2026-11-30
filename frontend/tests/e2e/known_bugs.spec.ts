import { test, expect, type Page, type Request } from "@playwright/test";
import {
  cropDate,
  ReadingDesk,
  readingCrops,
} from "../visual/fixtures/declarations";
import { serveDesk } from "./helpers/readingDesk";

/** Bugs found on 2026-11-28, each pinned by the behaviour that is expected.
 * Every test here is `test.fail()` while the bug is in the code, so the suite
 * stays green; once a fix lands its test passes, Playwright reports the
 * `test.fail()` as broken, and the marker comes off.
 *
 * KNOWN_BUGS_STRICT=1 runs them as ordinary tests, to see how each fails. */

const known = !process.env.KNOWN_BUGS_STRICT;

/** The API and payload requests the page sends from now on, as
 * `pathname?search`. */
function recordRequests(page: Page) {
  const seen: string[] = [];
  const listener = (request: Request) => {
    const url = new URL(request.url());
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname.endsWith("_payload.json")
    ) {
      seen.push(`${url.pathname}${url.search}`);
    }
  };
  page.on("request", listener);
  return {
    seen,
    count: (pathname: string) =>
      seen.filter((entry) => entry.split("?")[0] === pathname).length,
    stop: () => page.off("request", listener),
  };
}

/** Lets the page go quiet: every request answered and nothing new for a
 * while, so a late duplicate is counted too. */
async function settle(page: Page) {
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(2_000);
}

test.describe("Known bugs (2026-11-28)", () => {
  test("Enter in an empty date field does not skip the scan; a second Enter does", async ({
    page,
  }) => {
    test.fail(
      known,
      "TaskCard.vue enter() answers skip on the first Enter in an empty field",
    );
    test.setTimeout(120_000);

    const desk = new ReadingDesk(readingCrops(), {
      open: 1284,
      mine: { today: 0, total: 0, found: 0 },
    });
    await serveDesk(page, desk);
    await page.goto("/oswiadczenia");

    const crop = page.getByTestId("declaration-crop-date");
    await expect(crop).toHaveAttribute("src", cropDate(1), { timeout: 30_000 });
    const field = page.getByTestId("declaration-date-input");
    // Hydrated: the field says back what it read only once Vue owns it.
    await expect(async () => {
      await field.fill("1");
      await expect(page.getByTestId("declaration-skip")).toHaveText("Pomiń", {
        timeout: 500,
      });
    }).toPass({ timeout: 30_000 });
    await field.fill("");
    await expect(field).toHaveValue("");

    await field.press("Enter");
    await page.waitForTimeout(500);
    expect(desk.answers, "the first Enter sent an answer").toEqual([]);
    await expect(crop).toHaveAttribute("src", cropDate(1));

    // Within the two seconds the second Enter is the one that skips.
    await field.press("Enter");
    await expect(crop).toHaveAttribute("src", cropDate(2), { timeout: 10_000 });
    expect(desk.answers).toEqual([
      { id: "wycinek-1", body: { verdict: "skip" } },
    ]);
  });

  test("client-side navigation to an institution asks for its node, graph and notes once each", async ({
    page,
  }) => {
    test.fail(
      known,
      "the institution page requests /api/nodes/:id, /api/graph/local/:id and /api/notes twice",
    );
    test.setTimeout(120_000);

    // Compiled first, so the dev server's first visit (and any reload vite
    // does for it) is not what gets counted.
    await page.goto("/instytucja/orlen-2");
    await settle(page);
    await page.goto("/osoba/jan-kowalski-1");
    await settle(page);

    const requests = recordRequests(page);
    await page.locator('a[href^="/instytucja/orlen-2"]').first().click();
    await expect(page).toHaveURL(/\/instytucja\/orlen-2/);
    await expect(page.locator("h1").first()).toContainText("Orlen");
    await settle(page);
    requests.stop();

    expect
      .soft(requests.count("/api/nodes/2"), requests.seen.join("\n"))
      .toBe(1);
    expect
      .soft(requests.count("/api/graph/local/2"), requests.seen.join("\n"))
      .toBe(1);
    expect.soft(requests.count("/api/notes"), requests.seen.join("\n")).toBe(1);
  });

  test("the table opened from /eksploruj/szpitale never asks for /api/graph/local/undefined", async ({
    page,
  }) => {
    test.fail(
      known,
      "useEdges(focusedPersonId) in tabela.vue fetches /api/graph/local/undefined before a row is opened",
    );
    test.setTimeout(120_000);

    await page.goto("/eksploruj/szpitale");
    await settle(page);

    const requests = recordRequests(page);
    await page
      .locator('a[href^="/eksploruj/tabela?category=szpitale"]')
      .first()
      .click();
    await expect(page).toHaveURL(/\/eksploruj\/tabela\?category=szpitale/);
    await settle(page);
    requests.stop();

    expect(
      requests.seen.filter((entry) => entry.includes("undefined")),
    ).toEqual([]);
  });

  test("visiting a page other than the home page does not fetch the home page's payload", async ({
    page,
  }) => {
    test.fail(
      known,
      "the app bar's NuxtLinks to / prefetch /_payload.json once they are visible",
    );
    test.setTimeout(120_000);

    const requests = recordRequests(page);
    await page.goto("/pomoc");
    await settle(page);
    requests.stop();

    expect(requests.count("/_payload.json"), requests.seen.join("\n")).toBe(0);
  });
});
