import { test, expect, type Page } from "@playwright/test";
import { deleteByPrefix, putDocs } from "../helpers/db";

/** The QA changelog's checks on /eksploruj/tabela (shared/qa.ts), one test
 * per entry, titled by the entry's id. */

const rail = (page: Page) => page.locator(".tabela-query-bar__rail");

/** Opens „Filtry” and „Więcej filtrów”, where „Instytucje” is. */
async function openMoreFilters(page: Page) {
  const toggle = page.getByRole("button", { name: /^Filtry/ });
  await expect(toggle).toBeVisible({ timeout: 60_000 });
  // Until the bar hydrates the click is dropped.
  await expect(async () => {
    await toggle.click();
    await expect(page.getByText("Więcej filtrów")).toBeVisible({
      timeout: 1_000,
    });
  }).toPass({ timeout: 30_000 });
  const institutions = page.getByRole("combobox", { name: "Instytucje" });
  if (!(await institutions.isVisible())) {
    await page.getByText("Więcej filtrów").click();
  }
  await expect(institutions).toBeVisible();
  return institutions;
}

test.describe("QA: /eksploruj/tabela", () => {
  test("tabela-instytucje-z-serwera: „Instytucje” suggests from the server and the pick survives a reload", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // Opening the page asks for no list of every institution: whatever it
    // asks about places is bounded by the server's page of options.
    const placeAnswers: { url: string; size: number }[] = [];
    page.on("response", async (response) => {
      const url = new URL(response.url());
      if (url.pathname !== "/api/search/places") return;
      const body = (await response.json().catch(() => [])) as unknown[];
      placeAnswers.push({ url: url.search, size: body.length });
    });

    await page.goto("/eksploruj/tabela");
    const institutions = await openMoreFilters(page);
    for (const answer of placeAnswers)
      expect(answer.size).toBeLessThanOrEqual(50);

    const asked = page.waitForRequest((request) => {
      const url = new URL(request.url());
      return (
        url.pathname === "/api/search/places" &&
        url.searchParams.get("q") === "Orl"
      );
    });
    await institutions.click();
    await institutions.pressSequentially("Orl");
    await asked;
    const option = page.getByRole("option", { name: "Orlen" });
    await expect(option).toBeVisible({ timeout: 30_000 });
    await option.click();
    await page.keyboard.press("Escape");

    await expect(page).toHaveURL(/[?&]place=2(&|$)/);
    await expect(
      rail(page).locator(".v-chip", { hasText: "Orlen" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("company-summary").first()).toContainText(
      "Orlen",
    );

    // The name comes back from the url alone.
    await page.reload();
    await expect(
      rail(page).locator(".v-chip", { hasText: "Orlen" }),
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByTestId("company-summary").first()).toContainText(
      "Orlen",
    );
  });

  test("tabela-instytucje-z-serwera: an old krs= link still names its institution", async ({
    page,
  }) => {
    await page.goto("/eksploruj/tabela?krs=0000357114");
    await expect(
      rail(page).locator(".v-chip", { hasText: "Orlen" }),
    ).toBeVisible({ timeout: 60_000 });
  });

  test.describe("kategoria-w-likwidacji", () => {
    // One worker for the group: its seeded rows are shared by its tests.
    test.describe.configure({ mode: "default" });
    const PREFIX = "qaLikw";
    const company = `${PREFIX}Company`;
    const person = `${PREFIX}Person`;

    test.beforeAll(async () => {
      await deleteByPrefix("edges", PREFIX);
      await deleteByPrefix("nodes", PREFIX);
      await putDocs("nodes", {
        [company]: {
          name: "Telewizja Testowa S.A. W LIKWIDACJI",
          type: "place",
          published: true,
          revision_id: `${PREFIX}rev-company`,
          categories: ["media", "skarb-panstwa", "w-likwidacji"],
        },
        [person]: {
          name: "Lucjan Likwidowany",
          type: "person",
          parties: ["PiS"],
          published: true,
          revision_id: `${PREFIX}rev-person`,
        },
      });
      await putDocs("edges", {
        [`${PREFIX}edge`]: {
          source: person,
          target: company,
          type: "employed",
          published: true,
          start_date: "2024-01-01",
          revision_id: `${PREFIX}rev-edge`,
        },
      });
    });

    test.afterAll(async () => {
      await deleteByPrefix("edges", PREFIX);
      await deleteByPrefix("nodes", PREFIX);
    });

    test("kategoria-w-likwidacji: the filter lists a liquidated company's people and its page links back", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await page.goto("/eksploruj/tabela?category=w-likwidacji");
      await expect(
        rail(page).locator(".v-chip", { hasText: "W likwidacji" }),
      ).toBeVisible({ timeout: 60_000 });
      await expect(page.locator("tbody")).toContainText("Lucjan Likwidowany", {
        timeout: 30_000,
      });

      // Offered after „Skarb Państwa”, with „W upadłości”.
      await openMoreFilters(page);
      const type = page.getByRole("combobox", { name: "Typ podmiotu" });
      // The field's own box takes the click, not the input under it.
      await page.locator(".v-input", { has: type }).locator(".v-field").click();
      const options = await page.getByRole("option").allTextContents();
      const names = options.map((o) => o.trim());
      const treasury = names.indexOf("Skarb Państwa");
      expect(treasury).toBeGreaterThanOrEqual(0);
      expect(names.indexOf("W likwidacji")).toBeGreaterThan(treasury);
      expect(names.indexOf("W upadłości")).toBeGreaterThan(treasury);
      await page.keyboard.press("Escape");

      await page.goto(`/entity/place/${company}`);
      const card = page.getByTestId("company-summary");
      const chip = card.locator(".v-chip", { hasText: "W likwidacji" });
      await expect(chip).toBeVisible({ timeout: 60_000 });
      await chip.click();
      await expect(page).toHaveURL(
        /\/eksploruj\/tabela\?.*category=w-likwidacji/,
      );
    });
  });

  test("pasek-tabeli-na-telefonie: on a phone the picked filters get a row of their own under „Filtry”", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto("/eksploruj/tabela?party=PiS&category=szpitale");

    const toggle = page.getByRole("button", { name: /^Filtry/ });
    await expect(toggle).toHaveText(/Filtry \(2\)/, { timeout: 60_000 });
    const chips = rail(page).locator(".v-chip");
    await expect(chips).toHaveCount(2);

    const toggleBox = (await toggle.boundingBox())!;
    for (const chip of await chips.all()) {
      // Readable: the label is there, not squeezed down to the icon.
      await expect(chip).toContainText(/\p{L}{3,}/u);
      const box = (await chip.boundingBox())!;
      expect(box.width).toBeGreaterThan(48);
      // Under the button, on a line of its own.
      expect(box.y).toBeGreaterThanOrEqual(toggleBox.y + toggleBox.height - 1);
    }
    // „Udostępnij” beside the title rather than in the filters' line.
    const share = page.getByRole("button", { name: /Udostępnij/ }).first();
    await expect(share).toBeVisible();
    const shareBox = (await share.boundingBox())!;
    expect(shareBox.y + shareBox.height).toBeLessThanOrEqual(toggleBox.y + 1);
  });
});
