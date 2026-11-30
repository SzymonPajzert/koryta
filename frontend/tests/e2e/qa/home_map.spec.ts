import { test, expect, type Page } from "@playwright/test";
import { openInApp } from "../../visual/openInApp";
import { regionStatsFixture } from "../../visual/fixtures/regionStats";

/** The QA changelog's check of the home map in party colours (shared/qa.ts,
 * mapa-w-kolorach-partii). The seed's handful of powiaty have no party
 * counts until a nightly recount, so the counts are the visual suite's copy
 * of production's, answered in the browser - the page is opened from another
 * with its payload refused, as tests/visual/home-map.spec.ts does. */

const map = (page: Page) => page.locator(".poland-map-container");
const powiat = (page: Page, name: RegExp) =>
  map(page).locator("svg > g:first-child > path", {
    has: page.locator("title", { hasText: name }),
  });

/** A colour's hue, in 30° steps, or null for a grey. Takes `#rrggbb` and
 * `rgb(r, g, b)`. */
function hueFamily(colour: string): number | null {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(colour);
  const rgb = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(colour);
  const parts = hex
    ? hex.slice(1, 4).map((part) => parseInt(part, 16))
    : rgb
      ? rgb.slice(1, 4).map(Number)
      : null;
  if (!parts) return null;
  const [r, g, b] = parts.map((part) => part / 255) as [number, number, number];
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  if (max - min < 0.08) return null;
  const d = max - min;
  const hue =
    max === r
      ? ((g - b) / d) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return Math.floor(((hue * 60 + 360) % 360) / 30);
}

test.describe("QA: home map", () => {
  test.beforeEach(async ({ page }) => {
    await page.route("**/api/stats/regions**", (route) =>
      route.fulfill({ json: regionStatsFixture() }),
    );
    await page.route("**/_payload.json**", (route) => route.abort());
    await page.route("**/api/graph/local/**", (route) =>
      route.fulfill({ json: { nodes: {}, edges: [] } }),
    );
    await openInApp(page, "/?widok=mapa");
    await expect(map(page).getByTestId("map-switch")).toBeVisible({
      timeout: 30_000,
    });
  });

  test("mapa-w-kolorach-partii: powiaty are in several party colours, not one", async ({
    page,
  }) => {
    const fills = await map(page)
      .locator("svg > g:first-child > path")
      .evaluateAll((paths) => paths.map((path) => path.getAttribute("fill")));
    expect(fills.length).toBeGreaterThan(300);
    // Hue, not shade: PO, PiS and PSL each lead somewhere, so the fills fall
    // into at least three hue families.
    const families = new Set(
      fills
        .map((fill) => (fill ? hueFamily(fill) : null))
        .filter((family) => family !== null),
    );
    expect(families.size, [...new Set(fills)].join(" ")).toBeGreaterThanOrEqual(
      3,
    );
  });

  test("mapa-w-kolorach-partii: a party's chip shows its share, with a legend", async ({
    page,
  }) => {
    const before = await map(page)
      .locator("svg > g:first-child > path")
      .evaluateAll((paths) => paths.map((path) => path.getAttribute("fill")));
    await map(page).locator(".map-switch__chip", { hasText: "PiS" }).click();
    await expect(map(page).getByTestId("map-legend")).toContainText(
      "Udział PiS",
    );
    const after = await map(page)
      .locator("svg > g:first-child > path")
      .evaluateAll((paths) => paths.map((path) => path.getAttribute("fill")));
    expect(after).not.toEqual(before);
  });

  test("mapa-w-kolorach-partii: hovering outlines a powiat, a click picks it and a second click lets go", async ({
    page,
  }) => {
    const lubin = powiat(page, /^Powiat lubiński/);
    await lubin.hover();
    await expect(map(page).getByTestId("map-hover")).toHaveCount(1);
    // The hint names the people of each party.
    await expect(lubin.locator("title")).toHaveText(/PiS|PO/);

    await lubin.click();
    await expect(map(page).getByTestId("map-picked")).toHaveCount(1);
    await expect(page.getByTestId("people-list-close")).toBeVisible({
      timeout: 30_000,
    });

    await lubin.click();
    await expect(map(page).getByTestId("map-picked")).toHaveCount(0);

    await lubin.click();
    await expect(map(page).getByTestId("map-picked")).toHaveCount(1);
    await page.getByTestId("people-list-close").click();
    await expect(map(page).getByTestId("map-picked")).toHaveCount(0);
  });
});
