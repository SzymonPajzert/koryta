import { test, expect } from "@playwright/test";
import { authorizationFor, USERS } from "./helpers/auth";
import { waitForLoginFormHydrated } from "./helpers/login";

/** The seeded institution with a board history. Every other seeded place holds
 * one employment, and one employment can never pair with anything. */
const COMPANY = "/instytucja/wojewodzki-zaklad-testowy-sukspolka";
/** Somebody who took a seat over from a named predecessor on the same day. */
const SUCCESSOR = "/osoba/danuta-obejmujaca-sukdanuta";

test.describe("Kto kogo zastąpił", () => {
  test("a company page names who took over from whom", async ({ page }) => {
    await page.goto(COMPANY, { waitUntil: "domcontentloaded" });
    await expect(page.locator(".v-main")).toBeVisible();

    // The company itself, which is the half of the page that existed before -
    // as a redirect to the table filtered to it, where none of this could go.
    await expect(page.locator(".v-main")).toContainText(
      "Wojewódzki Zakład Testowy",
    );
    await expect(page.getByText("KRS:")).toBeVisible({ timeout: 30_000 });

    // Who sits there now, split by the role the register files them under.
    await expect(page.locator("text=Obecny skład")).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.locator(".v-main")).toContainText("Franciszek Następny");
    // ...and, on the person who took a seat over, who they took it from.
    await expect(page.locator(".v-main")).toContainText("Edward Poprzedni");

    await expect(page.locator("text=Kto kogo zastąpił")).toBeVisible({
      timeout: 30_000,
    });

    // Two supervisory-board seats changed hands on 2024-04-12. The register
    // files that as one decision and the page has to read as one card, not as
    // two unrelated rows - which is the whole point of the batching.
    await expect(page.locator(".v-main")).toContainText(
      "2 zmiany tego samego dnia",
    );
    // Both departing members were filed under PiS, which is the tally the
    // batch header carries.
    await expect(page.locator(".v-main")).toContainText("2 × PiS");

    // A seat that stood empty says how long for, rather than showing a date
    // difference the reader has to work out.
    await expect(page.locator(".v-main")).toContainText("po 46 dniach przerwy");

    // The one handover a logged out reader may not be shown, because the
    // person who took the seat has no page here. Stated rather than silently
    // dropped, or the section reads as broken.
    await expect(page.locator(".v-main")).toContainText(
      "Nie pokazujemy 1 zmiany",
    );
    await expect(page.locator(".v-main")).not.toContainText(
      "Grzegorz Bez Strony",
    );
  });

  test("a company page does not ask for them again", async ({ page }) => {
    // The server's render brings them, and a visitor is told nothing more by
    // asking twice: neither once auth settles nor on a link within the page.
    const asked: string[] = [];
    page.on("request", (request) => {
      const { pathname, search } = new URL(request.url());
      if (pathname === "/api/edges/successions") asked.push(search);
    });
    await page.goto(COMPANY, { waitUntil: "domcontentloaded" });
    // The last of the page to load, so anything it asks for by itself has
    // been asked.
    await expect(page.getByTestId("graph-panel")).toBeVisible({
      timeout: 30_000,
    });
    await page.evaluate(() => {
      location.hash = "dyskusja";
    });
    await page.waitForTimeout(500);
    expect(asked).toEqual([]);
  });

  test("a person page says whose seat they took, once asked", async ({
    page,
  }) => {
    // Neither the server's render nor the page asks for it, only the click
    // (decision on 2026-12-23): the answer reads everybody at each of the
    // person's employers. Asked for on the server, the names would be in the
    // page's payload.
    const served = await (await page.request.get(SUCCESSOR)).text();
    expect(served).toContain("Pokaż zmiany");
    expect(served).not.toMatch(/Barbara Ustępująca|Adam Ustępujący/);

    const asked: string[] = [];
    page.on("request", (request) => {
      const { pathname, search } = new URL(request.url());
      if (pathname === "/api/edges/successions") asked.push(search);
    });
    await page.goto(SUCCESSOR, { waitUntil: "domcontentloaded" });
    const section = page.getByTestId("person-successions");
    const open = section.getByTestId("person-successions-open");
    await open.scrollIntoViewIfNeeded();
    // The last of the page to load, so anything it asks for by itself has
    // been asked.
    await expect(page.getByTestId("graph-panel")).toBeVisible({
      timeout: 30_000,
    });
    expect(asked).toEqual([]);

    await open.click();

    // Two members left that seat on 2024-04-12 and two arrived, so the pairing
    // picks one of the two assignments the dates allow. It is stable - the
    // matcher orders on the register rather than on edge ids - but the card
    // has to hedge it, because which chair each took is not recorded.
    const card = section.getByTestId("succession-predecessor");
    await expect(card).toContainText(/Barbara Ustępująca|Adam Ustępujący/, {
      timeout: 30_000,
    });
    await expect(card.getByTestId("succession-batch-note")).toBeVisible();
    // How much of the history it covers, so the rows it says nothing about do
    // not read as a bug. The focus is here, not lost with the button.
    const coverage = section.getByTestId("person-successions-coverage");
    await expect(coverage).toContainText("1 z 1 powiązania");
    await expect(coverage).toBeFocused();
    await expect(open).toHaveCount(0);
    expect(asked).toEqual(["?personId=sukdanuta"]);
  });

  test("the endpoint withholds a name from a visitor and gives it to an editor", async ({
    page,
  }) => {
    const anonymous = await page.request.get(
      "/api/edges/successions?companyId=sukspolka",
    );
    // The flag alone, which until 2026-10-14 was all it took to be told.
    const typed = await page.request.get(
      "/api/edges/successions?companyId=sukspolka&latest=true",
    );
    const editor = await page.request.get(
      "/api/edges/successions?companyId=sukspolka&latest=true",
      { headers: await authorizationFor(page.request, USERS.admin) },
    );

    const forReaders = await anonymous.json();
    const forTyped = await typed.json();
    const forEditors = await editor.json();

    // `sukgrzegorz` has no page, so the prokurent handover is withheld and
    // counted instead.
    expect(forReaders.hidden).toBe(1);
    expect(JSON.stringify(forReaders)).not.toContain("Grzegorz Bez Strony");

    expect(forTyped.hidden).toBe(1);
    expect(JSON.stringify(forTyped)).not.toContain("Grzegorz Bez Strony");

    expect(forEditors.hidden).toBe(0);
    expect(forEditors.successions.length).toBe(
      forReaders.successions.length + 1,
    );
    expect(JSON.stringify(forEditors)).toContain("Grzegorz Bez Strony");
  });

  test("a signed in reader is shown it too, not just the endpoint", async ({
    page,
  }) => {
    test.setTimeout(120_000); // logs in, then loads the company page

    // The guard for the bug this feature shipped with. `authFetch` appends
    // `latest` from an `onRequest` that returns early on the server, so the
    // server-rendered request went out anonymous and `useFetch` - already
    // holding that answer - never repeated it once auth resolved in the
    // browser. Somebody signed in kept being told "nie pokazujemy jeszcze N
    // zmian" about people they could open by hand.
    //
    // No component test can catch this. There is no server in one, so
    // `onRequest` runs there and adds the flag whether or not the component
    // asked for it itself - which is exactly how this got through.
    await page.goto(`/login?redirect=${encodeURIComponent(COMPANY)}`);
    await waitForLoginFormHydrated(page);
    await page.locator("input#email").fill("admin@koryta.pl");
    await page.locator("input#password").fill("password123");
    await page.locator('button[type="submit"]').click({ force: true });

    await page.waitForURL("**/instytucja/**", { timeout: 30_000 });
    await expect(page.locator(".v-main")).toContainText("Kto kogo zastąpił", {
      timeout: 30_000,
    });

    // The reload is the whole test. Arriving here by the login redirect is a
    // client-side navigation, so the component mounts in the browser and
    // `authFetch`'s `onRequest` runs - which hides the bug. Loading the page
    // cold is what a reader actually does, and that path renders on the server
    // with nobody signed in.
    await page.reload({ waitUntil: "domcontentloaded" });

    // Scoped to this section, not to `.v-main`. The relation history below it
    // lists "Grzegorz Bez Strony" too - it comes from the local graph, which
    // refetches on its own - so asserting against the whole page passes while
    // the section under test is still showing the redacted answer.
    const section = page.locator('[data-testid="company-successions"]');
    await expect(section).toContainText("Kto kogo zastąpił", {
      timeout: 30_000,
    });
    await expect(section).toContainText("Grzegorz Bez Strony", {
      timeout: 30_000,
    });
    await expect(section).not.toContainText("Nie pokazujemy", {
      timeout: 30_000,
    });
  });

  test("a company link leads to the company, not to the table", async ({
    page,
  }) => {
    // Between 2026-05-21 and 2026-08-24 `generateNodeUrl` sent every place to
    // /eksploruj/tabela?place=..., which made the place branch of the entity
    // view unreachable for three months.
    await page.goto(SUCCESSOR, { waitUntil: "domcontentloaded" });
    await expect(page.locator(".v-main")).toBeVisible();

    await page
      .locator('[data-testid="relations-history"]')
      .getByText("Wojewódzki Zakład Testowy")
      .first()
      .click();

    await expect(page).toHaveURL(/\/instytucja\/.+/, { timeout: 30_000 });
    await expect(page.locator(".v-main")).toContainText("Kto kogo zastąpił");
  });
});
