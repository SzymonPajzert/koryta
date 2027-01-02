import { test, expect, type Page } from "@playwright/test";
import { initializeApp, getApps, getApp } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { regionStatsFixture } from "../visual/fixtures/regionStats";
import { openInApp } from "../visual/openInApp";
import { logIn } from "./helpers/auth";

process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.GCLOUD_PROJECT = "demo-koryta-pl";

const people = () =>
  getFirestore(
    getApps().length === 0
      ? initializeApp({ projectId: "demo-koryta-pl" })
      : getApp(),
    "koryta-pl",
  ).collection("nodes");

const inOpole = { targetNodeIds: ["opole-powiat"], experienceMonths: 4 };
const nowhere = { targetNodeIds: [], experienceMonths: 0 };

/** Three people in Opole, where the seed has none, with the stats a recount
 * gives them: published, published with her relation to Opole in draft, and a
 * draft. The map counts the first alone. */
const OPOLE = {
  mapaopublikowana: {
    name: "Maria Opublikowana",
    published: true,
    stats: { isApproved: true, edges: { approved: inOpole, all: inOpole } },
  },
  mapaniepotwierdzona: {
    name: "Ewa Niepotwierdzona",
    published: true,
    stats: { isApproved: true, edges: { approved: nowhere, all: inOpole } },
  },
  mapaszkic: {
    name: "Jan Szkicowy",
    published: false,
    stats: { isApproved: false, edges: { approved: inOpole, all: inOpole } },
  },
};

test.describe("Map Stats", () => {
  test("displays matching people count in map tooltip, sidepanel, and API for unlogged users", async ({
    page,
  }) => {
    // The home page on its map: another panel may open first.
    await page.goto("/?widok=mapa");

    // The region stats are fetched during SSR and embedded in the payload,
    // so the browser never issues the request itself. Hit the API directly
    // to verify it serves the data the map was rendered from.
    const statsResponse = await page.request.get("/api/stats/regions");
    expect(statsResponse.status()).toBe(200);

    // Wait for the SVG map to be visible
    const mapSvg = page.locator(".poland-map-container svg");
    await expect(mapSvg).toBeVisible({ timeout: 15000 });

    // Get the first path element
    const firstRegion = page.locator(".poland-map-container svg path").first();
    await expect(firstRegion).toBeVisible();

    // Read the title text to extract the number of people from the map tooltip
    const titleText = await firstRegion.locator("title").textContent();
    expect(titleText).toBeTruthy();

    // The text is something like "Powiat X (112 osób)" or "Powiat X (1 osoba)"
    const match = titleText?.match(/\((\d+)\s+os/);
    const mapPeopleCount = match ? parseInt(match[1], 10) : 0;

    // Set up an interceptor to catch the request made by the side panel.
    const nodesRequestPromise = page.waitForResponse(
      (response) =>
        response.url().includes("/api/nodes?type=person") &&
        response.url().includes("teryt="),
    );

    // Click the region. The page may still be mid-hydration - the markup is
    // there but Vue hasn't attached listeners yet - so a click can silently do
    // nothing. Retry until the side panel confirms a region was selected: a
    // picked one has a way back.
    await expect(async () => {
      await firstRegion.click();
      await expect(page.getByTestId("people-list-close")).toBeVisible({
        timeout: 500,
      });
    }).toPass({ timeout: 20_000 });

    // Wait for the side panel people request to complete
    const nodesResponse = await nodesRequestPromise;
    expect(nodesResponse.status()).toBe(200);

    const nodesData = await nodesResponse.json();
    const apiPeopleCount = nodesData.total || 0;

    // Wait for the side panel to update and show the correct text
    // The side panel has a list item with title "Zobacz cały region"
    const seeAllLink = page.locator(".v-list-item", {
      hasText: "Zobacz cały region",
    });

    // It might not render if the count is 0 and it's handled differently,
    // let's check if the link is visible
    if (mapPeopleCount > 0) {
      await expect(seeAllLink).toBeVisible();
      const subtitle = seeAllLink.locator(".v-list-item-subtitle");
      await expect(subtitle).toBeVisible();

      const subtitleText = await subtitle.textContent();
      const sidepanelMatch = subtitleText?.match(/\((\d+)\s+powiązań\)/);
      const sidepanelPeopleCount = sidepanelMatch
        ? parseInt(sidepanelMatch[1], 10)
        : 0;

      // Verify that all 3 values match!
      expect(sidepanelPeopleCount).toBe(mapPeopleCount);
      expect(apiPeopleCount).toBe(mapPeopleCount);
    } else {
      // If there are 0 people, the side panel says "Nie znaleźliśmy jeszcze osób w tym regionie."
      const emptyText = page.locator(
        "text=Nie znaleźliśmy jeszcze osób w tym regionie.",
      );
      await expect(emptyText).toBeVisible();

      // The API should also report 0 total
      expect(apiPeopleCount).toBe(0);
    }
  });

  // The seed has hardly anybody in any powiat, so the counts are a fixture,
  // answered in the browser as the map's pictures have them
  // (tests/visual/home-map.spec.ts).
  test("lists the map's biggest powiaty beside it, and a row picks as the map does", async ({
    page,
  }) => {
    await page.route("**/api/stats/regions**", (route) =>
      route.fulfill({ json: regionStatsFixture() }),
    );
    await page.route("**/_payload.json**", (route) => route.abort());
    await openInApp(page, "/?widok=mapa");

    const list = page.getByTestId("home-side-panel");
    const rows = list.getByTestId("home-region-row");
    const [first] = regionStatsFixture()
      .filter(({ teryt }) => teryt?.length === 4)
      .sort((a, b) => b.people - a.people);
    await expect(rows.first()).toContainText(String(first!.people));

    await list.getByText("Kraków", { exact: true }).click();
    await expect(list).toBeHidden();
    await expect(page.getByTestId("map-picked")).toHaveCount(1);
    await expect(page.getByRole("heading", { name: "Kraków" })).toBeFocused();
    await expect(
      page.locator(".v-list-item", { hasText: "Zobacz cały region" }),
    ).toHaveAttribute("href", "/eksploruj/tabela?teryt=1261");

    await page.getByTestId("people-list-close").click();
    await expect(list).toBeVisible();
    await expect(page.getByTestId("map-picked")).toHaveCount(0);

    // One party's people, once the map shows that party.
    await page.locator(".map-switch__chip", { hasText: "PiS" }).click();
    await expect(list.getByRole("heading")).toContainText("z partią PiS");
    await expect(rows.first()).not.toContainText(String(first!.people));
  });

  test.describe("signed in", () => {
    test.beforeAll(async () => {
      for (const [id, person] of Object.entries(OPOLE))
        await people()
          .doc(id)
          .set({ type: "person", parties: [], ...person });
    });
    test.afterAll(async () => {
      for (const id of Object.keys(OPOLE)) await people().doc(id).delete();
    });

    const lastRow = (page: Page) =>
      page.locator(".v-list-item", { hasText: "Zobacz cały region" });

    /** Picks Opole on the map and reads the card beside it. */
    async function readOpole(page: Page) {
      await openInApp(page, "/?widok=mapa");
      await page
        .locator(".poland-map-container path", {
          has: page.locator("title", { hasText: /^Opole \(/ }),
        })
        .click();
      await expect(lastRow(page)).toContainText("powiąza");
      return page
        .locator(".v-card", { has: page.getByTestId("people-list-close") })
        .locator(".v-list-item")
        .allInnerTexts();
    }

    test("lists the same people as signed out, those the map counts", async ({
      page,
    }) => {
      const signedOut = await readOpole(page);
      expect(signedOut).toEqual([
        expect.stringContaining("Maria Opublikowana"),
        expect.stringContaining("(1 powiązanie)"),
      ]);

      await logIn(page);
      expect(await readOpole(page)).toEqual(signedOut);

      // The table has drafts for them, so it opens without.
      await lastRow(page).click();
      await expect(page).toHaveURL(/teryt=1661&(.+&)?visibility=public\b/);
      await expect(page.getByText("Maria Opublikowana")).toBeVisible();
      await expect(page.getByText("Jan Szkicowy")).toHaveCount(0);
    });
  });
});
