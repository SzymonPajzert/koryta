import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { readyForElementShot } from "./elementShot";
import { unstaffedGraph } from "./fixtures/unstaffedCompany";
import { openInApp } from "./openInApp";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** The bar above the graph: the legend, and the controls that change what the
 * canvas says.
 *
 * Nothing else in the suite covers it. `instytucja-strona.png` does contain
 * this bar, but it is a full page shot whose last element is a force-directed
 * canvas, caught somewhere slightly different every run, so it is the wrong
 * instrument for a change to the bar - a legend row that stopped rendering
 * would be lost among the nodes that moved. The bar alone is deterministic: no
 * simulation, no dates, no counts.
 *
 * What it is here to catch, all of it added or removed recently and none of it
 * previously photographed:
 *   - the node legend, which stands on the bar with nothing to fold it away
 *     (the "Ukryj legendę" button used to sit to its left);
 *   - the edge legend, which names what a dashed line means - a reader wrote
 *     in to ask, and it renders only when the canvas is actually drawing those
 *     kinds, so a shot of an empty graph would prove nothing;
 *   - "Opisy na liniach", off by default, which writes the relation along each
 *     line when its box is ticked - one label either way, so ticking it moves
 *     nothing on the bar.
 *
 * And on a phone, where the company page keeps its graph behind „Pokaż graf
 * powiązań”, so the shots there open it first. There the controls break onto
 * a second line: in one, „2 kroki” would run past the bar's edge.
 */

/** The company the seed gives a full board, a seat and an owner: employment
 * lines and a seat line on one canvas, which is what makes the edge legend
 * draw more than one row. */
const COMPANY = "/instytucja/wojewodzki-zaklad-testowy-sukspolka";

/** The panel of the page that is open. On a phone the graph is opened with
 * „Pokaż graf powiązań” first - in a retry, because before hydration the click
 * lands on a button nothing listens to yet. */
async function openPanel(page: Page) {
  const panel = page.getByTestId("graph-panel");
  const show = page.getByRole("button", { name: "Pokaż graf powiązań" });
  await expect(async () => {
    if (await show.isVisible()) await show.click({ timeout: 2_000 });
    await expect(panel).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  return panel;
}

/** The bar, over a graph that has loaded. */
async function openBar(page: Page) {
  await page.goto(COMPANY);
  const bar = (await openPanel(page)).locator(".graph-panel__bar");

  // Both legends, by the text only each can produce. The node one is drawn
  // from the nodes on the canvas and the edge one from its edges, so waiting
  // on both is what proves the graph has loaded rather than that its
  // container has - a bar captured before the local graph arrives carries
  // neither list and would bank an empty baseline that passes for ever.
  await expect(bar.getByText("Instytucja")).toBeVisible({ timeout: 30_000 });
  await expect(
    bar.locator("[data-testid='graph-edge-legend']").getByText("Zatrudnienie"),
  ).toBeVisible({ timeout: 30_000 });

  // Off the bar: on a phone the graph opens where the button was clicked.
  await page.mouse.move(0, 0);
  return bar;
}

test.describe("Graf - pasek", { tag: pageTag("[seoType]/[slug]") }, () => {
  test("graf-pasek", async ({ page }) => {
    test.setTimeout(120_000);
    const bar = await openBar(page);

    await page.evaluate(() => document.fonts.ready);
    await expect(bar).toHaveScreenshot("graf-pasek.png");
  });

  test("graf-pasek-opisy", async ({ page }) => {
    test.setTimeout(120_000);
    const bar = await openBar(page);
    await page.evaluate(() => document.fonts.ready);

    // The on state, which no other baseline holds: the toggle defaults off,
    // so every other capture in the suite shows its box empty.
    const toggle = bar.getByTestId("graph-edge-labels-toggle");
    const off = await bar.boundingBox();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true", {
      timeout: 10_000,
    });
    // Ticking it moves nothing: the controls keep their rows.
    expect((await bar.boundingBox())?.height).toBe(off?.height);

    await page.mouse.move(0, 0);
    await expect(bar).toHaveScreenshot("graf-pasek-opisy.png");
  });
});

/** The whole panel of a company nobody is known to work at: the company, and
 * next to it its owner, its subsidiary and the powiat it is registered in
 * (decision on 2026-12-24). The seed has no such company, so the graph is
 * ./fixtures/unstaffedCompany.ts's.
 *
 * The canvas moves its nodes a step a frame, some seven hundred frames in all,
 * and leaves them in the same places every time. So it is shot once they stand
 * still, on Playwright's clock: that runs the frames at once, where a loaded
 * machine would take a minute to paint them. */
test(
  "graf-instytucji-bez-osob",
  { tag: pageTag("[seoType]/[slug]") },
  async ({ page }, testInfo) => {
    test.setTimeout(120_000);
    await page.clock.install();
    await page.route(
      (url) => url.pathname === "/api/graph/local/sukspolka",
      (route) => route.fulfill({ json: unstaffedGraph("sukspolka") }),
    );
    await openInApp(page, COMPANY);

    const panel = await openPanel(page);
    const nodes = panel.locator(".v-ng-node");
    await expect(nodes).toHaveCount(4, { timeout: 30_000 });
    for (const name of [
      "Wojewódzki Zakład",
      "GRUPA TESTOWA",
      "SPÓŁKA ZALEŻNA",
      "Powiat przykładowy",
    ]) {
      await expect(
        panel.locator(".v-ng-node-label", { hasText: name }),
      ).toBeVisible();
    }

    const places = () =>
      nodes.evaluateAll((all) =>
        all.map((node) => node.getAttribute("transform")),
      );
    await expect(async () => {
      const before = await places();
      await page.clock.runFor(2_000);
      expect(await places()).toEqual(before);
    }).toPass({ timeout: 60_000, intervals: [0] });

    // The canvas framed them while they still moved, which on a slow machine is
    // well off where they rest.
    await panel.getByRole("button", { name: "Dopasuj widok" }).click();
    await expect(page.locator(".v-ripple__animation")).toHaveCount(0);

    await readyForElementShot(page);
    await expect(panel).toHaveScreenshot("graf-instytucji-bez-osob.png");
    await expectFitsThePhone(page, testInfo);
  },
);
