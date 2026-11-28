import { test, expect } from "@playwright/test";
import { omniSearchFor, openOmniSearch } from "./helpers/omniSearch";

test.describe("OmniSearch", () => {
  test.beforeEach(async ({ page }) => {
    // The dev server keeps live listeners open, so "load" never settles here
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator(".v-main")).toBeVisible();
  });

  test("allows searching for parties", async ({ page }) => {
    // We expect "PO" as a title and "Partia" as a subtitle.
    const poItem = page
      .locator(".v-list-item", { hasText: "PO" })
      .filter({ hasText: "Partia" })
      .first();
    await omniSearchFor(page, "PO", poItem);

    // Click the item
    await poItem.click();
    await expect(page).toHaveURL(/.*\/eksploruj\/tabela\?.*party=PO/);

    // Verify the filter is set, and says so. The „Partia” autocomplete that
    // used to carry this chip is behind the „Filtry” button now and is not in
    // the dom until the panel is opened; the query bar's rail is what names a
    // filter the reader can no longer see, and its count is the second half of
    // the same statement.
    await expect(
      page.locator(".tabela-query-bar__rail .v-chip", { hasText: "PO" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: /^Filtry/ })).toHaveText(
      /Filtry \(1\)/,
    );
  });

  test("allows searching for a category by the case it is typed in", async ({
    page,
  }) => {
    const item = page
      .locator(".v-list-item", { hasText: "Skarb Państwa" })
      .filter({ hasText: "Kategoria" })
      .first();
    await omniSearchFor(page, "skarbu państwa", item);

    await item.click();
    await expect(page).toHaveURL(
      /\/eksploruj\/tabela\?.*category=skarb-panstwa/,
    );
    await expect(
      page.locator(".tabela-query-bar__rail .v-chip", {
        hasText: "Skarb Państwa",
      }),
    ).toBeVisible();
  });

  test("opens the table at once, loading, while the people are on their way", async ({
    page,
  }) => {
    const item = page
      .locator(".v-list-item", { hasText: "Szpitale" })
      .filter({ hasText: "Kategoria" })
      .first();
    await omniSearchFor(page, "szpitale", item);

    // The people are held back until the table has shown, as a slow
    // /api/nodes holds them for a signed-in reader.
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(/\/api\/nodes\?type=person/, async (route) => {
      await held;
      await route.continue();
    });

    await item.click();
    await expect(page).toHaveURL(/\/eksploruj\/tabela\?.*category=szpitale/);
    const table = page.locator(".table-card");
    await expect(table).toContainText("Ładowanie...");

    release();
    await expect(table).not.toContainText("Ładowanie...", { timeout: 30_000 });
  });

  test("allows searching for regions", async ({ page }) => {
    // Click Opole entry
    const opoleItem = page
      .locator(".v-list-item", { hasText: "Opole" })
      .first();
    await omniSearchFor(page, "Opole", opoleItem);

    // Click the item
    await opoleItem.click();
    await expect(page).toHaveURL(/.*\/eksploruj\/tabela\?.*teryt=1661/);

    // Same as above: the region is named by its chip on the query bar, not by
    // the „Region osoby” control, which is one click in. `shared/queryUrl`
    // spells this chip „Region: <nazwa>”.
    await expect(
      page.locator(".tabela-query-bar__rail .v-chip", {
        hasText: "Region: Opole",
      }),
    ).toBeVisible();
  });

  test("opens a region's page where the table would be empty", async ({
    page,
  }) => {
    const item = page
      .locator(".v-list-item", { hasText: "Województwo Łódzkie" })
      .first();
    await omniSearchFor(page, "łódzkie", item);

    await item.click();
    await expect(page).toHaveURL(/\/region\/wojewodztwo-lodzkie-teryt10$/);
    await expect(
      page.getByRole("heading", { name: "Województwo łódzkie" }),
    ).toBeVisible();
  });

  test("should dedup companies", async ({ page }) => {
    // We expect "Orlen" to appear
    const orlenItem = page
      .locator(".v-list-item", { hasText: "Orlen" })
      .first();
    await omniSearchFor(page, "Orlen", orlenItem);

    await orlenItem.click();

    // A company opens its own page. It used to open the table filtered to it,
    // which listed the company's people and nothing about the company.
    await expect(page).toHaveURL(/.*\/instytucja\/.+/);
    // Prod data carries the uppercase KRS registry name ("ORLEN"), the local
    // seed uses "Orlen" - accept both.
    await expect(page.locator(".v-main")).toContainText("ORLEN", {
      ignoreCase: true,
    });
  });

  test("finds a name with a word typed over", async ({ page }) => {
    // „Wojewódzki Zakład Testowy” has a word in the middle that nobody
    // searching for it would type, the way two of every five people in the
    // database have a middle name. No chunk of the index spans it, so this
    // found nothing at all until the endpoint learned to match the typed words
    // against the name one at a time - and Vuetify's own filter, which wants
    // the query as one substring of the title, threw the hit away again.
    const item = page
      .locator(".v-list-item", { hasText: "Wojewódzki Zakład Testowy" })
      .first();
    await omniSearchFor(page, "Wojewódzki Testowy", item);

    await item.click();
    await expect(page).toHaveURL(/.*\/instytucja\/.+/);
  });

  test("starts again from an empty box after each pick on the table", async ({
    page,
  }) => {
    // The table is where the box is not replaced by a pick: its own entries
    // lead back to the page already open, and a person's page has the same
    // layout. Two readers picked „Lista osób” here and went on to type a name at
    // the caret inside the label it left behind, so they found nobody.
    await page.goto("/eksploruj/tabela", { waitUntil: "domcontentloaded" });
    const input = page.locator("input#omni-search");
    const selection = page.locator(".v-autocomplete__selection-text");
    const row = (name: string) =>
      page.locator(".v-overlay--active .v-list-item", { hasText: name });

    await openOmniSearch(page, row("Lista osób"));
    await row("Lista osób").click();
    await expect(input).toHaveValue("");
    await expect(selection).toHaveCount(0);

    // A party changes the query and nothing else, so the page stays too.
    await omniSearchFor(page, "Konfederacja", row("Konfederacja").first());
    await row("Konfederacja").first().click();
    await expect(page).toHaveURL(/\/eksploruj\/tabela\?.*party=Konfederacja/);
    await expect(input).toHaveValue("");
    await expect(selection).toHaveCount(0);

    // Typed key by key, because `fill` replaces whatever the field holds, and
    // what went wrong was keys landing in the middle of what it held. Sent to
    // the page rather than to the input, which would focus it first: these
    // keys have to find the field as the pick left it.
    await page.keyboard.type("Jan Kowal");
    await expect(input).toHaveValue("Jan Kowal");
    await row("Jan Kowalski").first().click();
    await expect(page).toHaveURL(/\/osoba\/jan-kowalski/);
    await expect(input).toHaveValue("");
    await expect(selection).toHaveCount(0);
  });

  test("shows everybody when the list is picked on a filtered table", async ({
    page,
  }) => {
    // The entry leads to the page already open and asks for nothing narrower,
    // and it kept the filters: a reader looking at „Brak danych” picked it and
    // went on looking at „Brak danych”, with nothing left in the box to say the
    // pick had been heard.
    await page.goto("/eksploruj/tabela?party=Konfederacja", {
      waitUntil: "domcontentloaded",
    });
    const chip = page.locator(".tabela-query-bar__rail .v-chip", {
      hasText: "Konfederacja",
    });
    const list = page.locator(".v-overlay--active .v-list-item", {
      hasText: "Lista osób",
    });
    await expect(chip).toBeVisible();

    await openOmniSearch(page, list);
    await list.click();

    await expect(page).toHaveURL(/\/eksploruj\/tabela$/);
    await expect(chip).toHaveCount(0);
    // Not in the party, so only the whole list has him.
    await expect(page.locator(".table-card")).toContainText("Jan Kowalski");
  });

  test("says it found nothing, and opens the list of people from there", async ({
    page,
  }) => {
    // From a page whose box stays on screen through the pick, unlike the home
    // page's own. The menu draws this „Lista osób” itself, so Vuetify's own
    // pick, which shuts the menu, never runs for it.
    await page.goto("/o-nas", { waitUntil: "domcontentloaded" });
    const menu = page.locator(".v-overlay--active .omni-search-menu");
    const lead = menu.getByTestId("omni-search-miss-lead");
    await omniSearchFor(page, "Zbigniew Nieistniejacy Kompletnie", lead);

    await expect(lead).toHaveText("Nie znaleziono w bazie");
    await expect(menu.getByTestId("omni-search-miss-note")).toContainText(
      "To spis posad",
    );
    const list = menu.getByTestId("omni-search-all-people");
    await expect(list).toHaveText("Lista osób");
    await list.click();

    await expect(page).toHaveURL(/\/eksploruj\/tabela$/);
    await expect(page.locator(".omni-search-menu")).toBeHidden();
    await expect(page.locator("input#omni-search")).toHaveValue("");
  });

  test("offers the company one letter off what was typed", async ({ page }) => {
    // The seed's „Firma Testowa” with two letters swapped: /api/search finds
    // nothing, and /api/search/near puts the slip right.
    const near = page.locator(
      '.v-overlay--active [data-testid="omni-search-near"]',
      { hasText: "Firma Testowa" },
    );
    await omniSearchFor(page, "firma tetsowa", near);
    await expect(page.getByTestId("omni-search-miss-lead")).toBeVisible();

    await near.click();
    await expect(page).toHaveURL(/\/instytucja\/firma-testowa-chain-company$/);
  });
});
