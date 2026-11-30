import { test, expect, type Page } from "@playwright/test";
import { deleteByPrefix, putDocs } from "../helpers/db";
import { logIn, USERS } from "../helpers/auth";

/** The QA changelog's checks (shared/qa.ts) on pages anybody can open, one
 * test per entry, titled by the entry's id. A test does what the entry's
 * steps say on the seeded database (scripts/seed-emulator.ts) and checks what
 * they say should be seen. */

const footer = (page: Page) => page.locator("footer");

/** The footer section headed `title`: its links are the plain buttons under
 * the heading. */
const footerSection = (page: Page, title: string) =>
  footer(page).locator("div", {
    has: page.locator("p", { hasText: new RegExp(`^${title}$`) }),
  });

test.describe("QA: public pages", () => {
  test("eksploruj-bez-karty-grafu: /eksploruj has eight cards and none for the graph", async ({
    page,
  }) => {
    await page.goto("/eksploruj");
    const ways = page.locator('[data-testid^="explore-way-"]');
    await expect(ways).toHaveCount(8);
    await expect(page.getByTestId("explore-ways")).not.toContainText(
      "Graf połączeń",
    );
    await expect(
      page.locator('[data-testid="explore-ways"] a[href^="/graf"]'),
    ).toHaveCount(0);
  });

  test("strona-eksploruj: the footer leads to /eksploruj and every card to its own page", async ({
    page,
  }) => {
    await page.goto("/pomoc");

    const onSite = footerSection(page, "Na stronie").last();
    await expect(onSite.getByRole("link", { name: "Eksploruj" })).toBeVisible();
    // Replaced by the one link to /eksploruj.
    await expect(onSite).not.toContainText("Rady szpitali");
    await expect(onSite).not.toContainText("Okrągły staż");

    // The project's links share a column with the legal pages, above them.
    const project = footerSection(page, "O projekcie").last();
    for (const name of ["O nas", "Kontakt", "Działaj z nami"]) {
      await expect(project.getByRole("link", { name })).toBeVisible();
    }
    const projectBox = await footer(page)
      .getByText("O projekcie", { exact: true })
      .boundingBox();
    const legalBox = await footer(page)
      .getByText("Informacje prawne", { exact: true })
      .boundingBox();
    expect(projectBox && legalBox).toBeTruthy();
    // Same column, the project first.
    expect(Math.abs(projectBox!.x - legalBox!.x)).toBeLessThan(2);
    expect(projectBox!.y).toBeLessThan(legalBox!.y);

    await onSite.getByRole("link", { name: "Eksploruj" }).click();
    await expect(page).toHaveURL(/\/eksploruj$/);

    const ways = page.locator('[data-testid^="explore-way-"]');
    await expect(ways).toHaveCount(8);
    const targets = await ways.evaluateAll((links) =>
      links.map((link) => link.getAttribute("href")),
    );
    // Each card leads somewhere of its own.
    expect(new Set(targets).size).toBe(8);
    for (const href of targets) expect(href).toMatch(/^\//);

    // Counts are grouped the Polish way: a space (no-break or narrow) every
    // three digits, never a bare run of four or more.
    const counts = await page.locator(".way__count").allInnerTexts();
    expect(counts.length).toBeGreaterThan(0);
    for (const count of counts) expect(count).not.toMatch(/\d{4}/);

    // A card opens its own page.
    await page.getByTestId("explore-way-staz").click();
    await expect(page).toHaveURL(/\/eksploruj\/staz/);
  });

  test("linki-do-statystyk: the home page, the footer and /o-nas lead to the statistics; /pomoc starts with one paragraph", async ({
    page,
  }) => {
    await page.goto("/");
    const fromHome = page.locator("a.cta__stats");
    await expect(fromHome).toHaveText(/Statystyki/, { timeout: 30_000 });
    await expect(fromHome).toHaveAttribute("href", "/eksploruj/statystyki");

    await expect(
      footerSection(page, "Na stronie")
        .last()
        .getByRole("link", { name: "Statystyki" }),
    ).toHaveAttribute("href", "/eksploruj/statystyki");

    await page.goto("/o-nas");
    const community = page.locator("p", {
      hasText: "Koryta.pl to przede wszystkim społeczność",
    });
    await expect(
      community.getByRole("link", { name: "Zobacz, kto tworzy koryta.pl" }),
    ).toHaveAttribute("href", "/eksploruj/statystyki");

    await page.goto("/pomoc");
    // Between the title and the first section, one paragraph and no figure.
    const intro = page.locator(
      ".pomoc > h1 ~ *:not(section):not(#sprawdzanie ~ *)",
    );
    await expect(intro).toHaveCount(1);
    await expect(intro.first()).toHaveJSProperty("tagName", "P");
    await expect(
      page.locator(".pomoc > h1 + p + section#sprawdzanie h2").first(),
    ).toHaveText("Możesz sprawdzać osoby");
  });

  test("stanowiska-trzecia-zakladka: the home tabs are Mapa, Oświadczenia, Stanowiska, and it opens on one of the first two", async ({
    browser,
  }) => {
    // A private window each time: the tab a reader lands on is drawn per
    // browser, so a handful of fresh ones has to see both arms and never
    // the chart.
    const opened = new Set<string>();
    for (let i = 0; i < 6; i++) {
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await page.goto("/");
        const tabs = page.locator(".d-md-flex .v-tab");
        await expect(tabs).toHaveText(["Mapa", "Oświadczenia", "Stanowiska"], {
          timeout: 30_000,
        });
        const selected = tabs.and(page.locator(".v-tab--selected"));
        await expect(selected).toHaveCount(1);
        // textContent: the tabs are drawn upper case.
        const name = ((await selected.textContent()) ?? "").trim();
        expect(name).not.toBe("Stanowiska");
        opened.add(name);
      } finally {
        await context.close();
      }
    }
    for (const name of opened) expect(["Mapa", "Oświadczenia"]).toContain(name);
  });

  test("start-kampania-w-plausible: /start redirects with utm_campaign=start", async ({
    request,
  }) => {
    const response = await request.get("/start", { maxRedirects: 0 });
    expect(response.status()).toBe(302);
    const location = new URL(response.headers().location!, "http://x");
    expect(location.searchParams.get("utm_campaign")).toBe("start");

    // The link's own query wins over this one, so a source is kept.
    const tagged = await request.get("/start?utm_source=instagram", {
      maxRedirects: 0,
    });
    const taggedTo = new URL(tagged.headers().location!, "http://x");
    expect(taggedTo.searchParams.get("utm_campaign")).toBe("start");
    expect(taggedTo.searchParams.get("utm_source")).toBe("instagram");
  });

  test("staz-liczony-raz-dziennie: /eksploruj/staz shows the counts its daily answer carries", async ({
    page,
    request,
  }) => {
    // The cards themselves depend on who reaches a round year this week,
    // which the seed does not arrange; the counts beside both toggles are
    // what the page owes whatever the day's answer holds.
    const answered = await request.get("/api/edges/serviceMilestones");
    expect(answered.ok()).toBe(true);
    await page.goto("/eksploruj/staz");
    const body = (await answered.json()) as {
      upcoming: number;
      past: number;
    };
    expect(typeof body.upcoming).toBe("number");
    expect(typeof body.past).toBe("number");
    for (const [testid, count] of [
      ["scope-upcoming", body.upcoming],
      ["scope-past", body.past],
    ] as const) {
      const toggle = page.getByTestId(testid);
      await expect(toggle).toBeVisible({ timeout: 30_000 });
      if (count > 0) await expect(toggle).toContainText(`(${count})`);
      else await expect(toggle).not.toContainText("(");
    }
  });

  test("oswiadczenia-na-stronie-szkicu: a published person's page has no declarations frame", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await logIn(page, USERS.normal, "/osoba/jan-kowalski-1");
    await expect(page.locator("h1").first()).toHaveText("Jan Kowalski", {
      timeout: 30_000,
    });
    await page.waitForLoadState("networkidle");
    await expect(page.getByTestId("person-draft-declarations")).toHaveCount(0);
  });

  test.describe("inne-dla-kandydatow-z-posada", () => {
    // One worker for the group: its seeded rows are shared by its tests.
    test.describe.configure({ mode: "default" });
    const PREFIX = "qaInne";
    const person = `${PREFIX}Person`;

    test.beforeAll(async () => {
      await deleteByPrefix("nodes", PREFIX);
      // What the floor stores on a candidate with a paid post and a
      // committee that names none of the site's parties.
      await putDocs("nodes", {
        [person]: {
          name: "Kandydat Komitetowy",
          type: "person",
          parties: ["Inne"],
          published: true,
          revision_id: `${PREFIX}rev`,
        },
      });
    });

    test.afterAll(async () => {
      await deleteByPrefix("nodes", PREFIX);
    });

    test("inne-dla-kandydatow-z-posada: the page shows a grey „Inne” party chip", async ({
      page,
    }) => {
      await page.goto(`/entity/person/${person}`);
      await expect(page.locator("h1").first()).toHaveText(
        "Kandydat Komitetowy",
        { timeout: 30_000 },
      );
      const chip = page
        .locator("span.chip", { hasText: /^\s*Inne\s*$/ })
        .first();
      await expect(chip).toBeVisible();
      // Grey: no hue of its own, unlike a party's colour.
      const colour = await chip.evaluate(
        (el) => getComputedStyle(el).backgroundColor,
      );
      const [r, g, b] = (colour.match(/\d+/g) ?? []).map(Number);
      expect(Math.max(r!, g!, b!) - Math.min(r!, g!, b!)).toBeLessThan(40);
    });
  });
});
