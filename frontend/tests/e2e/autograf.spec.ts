import { test, expect } from "@playwright/test";

test.describe("Autograf", () => {
  test("opens from /eksploruj at once, with its progress bar, while the people are on their way", async ({
    page,
  }) => {
    await page.goto("/eksploruj", { waitUntil: "domcontentloaded" });
    const card = page.getByTestId("explore-way-autograf");
    await expect(card).toBeVisible();
    // A click before hydration is an ordinary page load, which never waited.
    await page.waitForFunction(
      () =>
        !!(
          document.querySelector("#__nuxt") as { __vue_app__?: unknown } | null
        )?.__vue_app__,
    );

    // The people are held back until the page has shown.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/api\/nodes\?type=person/, async (route) => {
      await held;
      await route.continue().catch(() => {});
    });

    await page.evaluate(() => {
      (window as { autografMark?: boolean }).autografMark = true;
    });
    await card.click();

    await expect(page).toHaveURL(/\/eksploruj\/autograf\/spolki-partie/);
    await expect(page.getByRole("heading", { level: 1 })).toContainText(
      "Wizualizacje",
    );
    // Visible ones only: every Vuetify input carries a hidden loader bar.
    await expect(
      page.locator(".v-progress-linear").filter({ visible: true }).first(),
    ).toBeVisible();
    expect(
      await page.evaluate(
        () => (window as { autografMark?: boolean }).autografMark,
      ),
    ).toBe(true);

    // The chart is drawn once the people are back: its bars, or the line it
    // writes when no company is left.
    const chart = page
      .locator(".bar-chart-container")
      .first()
      .or(
        page.getByText("Brak danych do wyświetlenia. Spróbuj zmienić filtry."),
      );
    await expect(chart).toHaveCount(0);

    release();
    await expect(chart).toBeVisible({ timeout: 30_000 });
  });

  test("is redirected to on the server, with the filters of the link", async ({
    request,
  }) => {
    const response = await request.get("/eksploruj/autograf?teryt=1261", {
      maxRedirects: 0,
    });

    expect(response.status()).toBe(301);
    expect(response.headers()["location"]).toBe(
      "/eksploruj/autograf/spolki-partie?teryt=1261",
    );
    expect(response.headers()["cache-control"]).toBe("no-store");
  });
});
