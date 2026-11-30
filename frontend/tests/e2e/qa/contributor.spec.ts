import { test, expect, type Page } from "@playwright/test";
import { authorizationFor, logIn, USERS } from "../helpers/auth";
import { deleteByPrefix, putDocs } from "../helpers/db";
import { omniSearchFor } from "../helpers/omniSearch";
import { QA_ITEMS } from "../../../shared/qa";

/** The QA changelog's checks for signed in contributors (shared/qa.ts), one
 * test per entry, titled by the entry's id. The ones /eksploruj/nowe covers
 * are in ../explore_nowe_history.spec.ts and the verdict on /qa is in
 * ../qa.spec.ts. */

test.describe("QA: contributors", () => {
  test("wyszukiwanie-stron-z-serwera: „Instytucje” on /eksploruj/autograf asks the server", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/eksploruj/autograf/spolki-partie");
    const toggle = page.getByRole("button", { name: /^Filtry/ });
    await expect(toggle).toBeVisible({ timeout: 60_000 });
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
    await expect(page.getByRole("option", { name: "Orlen" })).toBeVisible({
      timeout: 30_000,
    });
  });

  test("wyszukiwanie-stron-z-serwera: the article picker finds an article by title and by pasted link", async ({
    request,
  }) => {
    const byTitle = await request.get("/api/search/pages", {
      params: { type: "article", q: "Sample Art" },
    });
    expect(byTitle.ok()).toBe(true);
    const titles = (await byTitle.json()) as { id: string; title?: string }[];
    expect(titles.map((option) => option.id)).toContain("6");
    // Bounded, whatever is typed.
    expect(titles.length).toBeLessThanOrEqual(50);

    // By its link: the seeded article's own url.
    const node = await request.get("/api/nodes/6");
    const article = (await node.json()) as { node: { sourceURL?: string } };
    const link = article.node.sourceURL;
    test.skip(!link, "the seeded article carries no link");
    const byLink = await request.get("/api/search/pages", {
      params: { type: "article", url: link! },
    });
    const links = (await byLink.json()) as { id: string }[];
    expect(links.map((option) => option.id)).toContain("6");
  });

  test("wyszukiwanie-stron-z-serwera: a new person's form suggests similar entries from the search", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await logIn(page, USERS.normal, "/edit/node/new?type=person");
    const input = page
      .locator('[data-testid="already-existing-input"] input')
      .first();
    const suggestions = page.locator('[data-testid="similar-suggestions"]');
    let searched = false;
    page.on("request", (request) => {
      if (new URL(request.url()).pathname === "/api/search") searched = true;
    });
    await expect(async () => {
      await input.fill("");
      await input.fill("Jan Kowalski");
      await expect(suggestions).toBeVisible({ timeout: 3_000 });
      await expect(suggestions).toContainText("Jan Kowalski", {
        timeout: 1_000,
      });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByText("Podobne wpisy")).toBeVisible();
    expect(searched).toBe(true);
  });

  test("glosy-notatki-profil-przez-api: a vote goes through the server, which keeps one per person and -5..5", async ({
    request,
  }) => {
    const auth = await authorizationFor(request, USERS.normal);
    const target = "3";
    try {
      const first = await request.put(`/api/votes/${target}`, {
        headers: auth,
        data: { categoryVotes: { interesting: 2 } },
      });
      expect(first.ok()).toBe(true);
      const second = await request.put(`/api/votes/${target}`, {
        headers: auth,
        data: { categoryVotes: { interesting: 4 } },
      });
      expect(second.ok()).toBe(true);

      const mine = await request.get("/api/votes/mine", {
        headers: auth,
        params: { targets: target },
      });
      const { votes } = (await mine.json()) as {
        votes: Record<string, { categoryVotes?: Record<string, number> }>;
      };
      // One vote, the latest value.
      expect(Object.keys(votes)).toEqual([target]);
      expect(votes[target]!.categoryVotes?.interesting).toBe(4);

      const outOfRange = await request.put(`/api/votes/${target}`, {
        headers: auth,
        data: { categoryVotes: { interesting: 6 } },
      });
      expect(outOfRange.status()).toBe(400);

      const anonymous = await request.put(`/api/votes/${target}`, {
        data: { categoryVotes: { interesting: 1 } },
      });
      expect(anonymous.status()).toBe(401);
    } finally {
      await request.delete(`/api/votes/${target}`, { headers: auth });
    }
  });

  test("glosy-notatki-profil-przez-api: a note is saved through the server and only its author's own", async ({
    request,
  }) => {
    const user = await authorizationFor(request, USERS.normal);
    const admin = await authorizationFor(request, USERS.admin);
    const nodeId = "4";
    const text = `QA notatka ${Date.now()}`;
    try {
      const saved = await request.put(`/api/notes/${nodeId}`, {
        headers: user,
        data: {
          sources: [
            { kind: "source", url: "https://example.org/qa", note: text },
          ],
        },
      });
      expect(saved.ok()).toBe(true);

      // Somebody else's write is their own note, never this one.
      const other = await request.put(`/api/notes/${nodeId}`, {
        headers: admin,
        data: { sources: [{ kind: "missing", note: "admin" }] },
      });
      expect(other.ok()).toBe(true);

      const read = await request.get("/api/notes", {
        headers: user,
        params: { nodeId },
      });
      const { notes } = (await read.json()) as {
        notes: { userUid: string; sources: { note?: string }[] }[];
      };
      const mine = notes.find((note) => note.userUid === "test-user");
      expect(mine?.sources.map((source) => source.note)).toEqual([text]);
      const theirs = notes.find((note) => note.userUid === "test-admin");
      expect(theirs?.sources.map((source) => source.note)).toEqual(["admin"]);
    } finally {
      await request.delete(`/api/notes/${nodeId}`, { headers: user });
      await request.delete(`/api/notes/${nodeId}`, { headers: admin });
    }
  });

  test("glosy-notatki-profil-przez-api: the profile's switches stay as they were left after a reload", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await logIn(page, USERS.normal, "/profil");
    const visibility = page
      .locator(".v-switch")
      .filter({ hasText: /statystykach/ })
      .first()
      .locator("input");
    await expect(visibility).toBeEnabled({ timeout: 30_000 });
    const before = await visibility.isChecked();
    const saved = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/me" &&
        response.request().method() === "PATCH",
    );
    await visibility.click();
    expect((await saved).ok()).toBe(true);

    await page.reload();
    await expect(visibility).toBeEnabled({ timeout: 30_000 });
    expect(await visibility.isChecked()).toBe(!before);

    // Back as it was, for the next run.
    const restored = page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === "/api/me" &&
        response.request().method() === "PATCH",
    );
    await visibility.click();
    await restored;
  });

  test.describe("profil-twoje-interakcje", () => {
    // One worker for the group: its seeded rows are shared by its tests.
    test.describe.configure({ mode: "default" });
    const PREFIX = "qaInterakcje";
    const person = `${PREFIX}Person`;

    test.beforeAll(async () => {
      await deleteByPrefix("votes", PREFIX);
      await deleteByPrefix("nodes", PREFIX);
      await putDocs("nodes", {
        [person]: {
          name: "Zenon Interakcyjny",
          type: "person",
          published: true,
          revision_id: `${PREFIX}rev`,
          stats: { nodeGroupSize: 1, isApproved: true },
        },
      });
      await putDocs("votes", {
        [`${person}_test-user`]: {
          nodeId: person,
          userUid: "test-user",
          categoryVotes: { interesting: 3 },
          updatedAt: new Date().toISOString(),
        },
      });
    });

    test.afterAll(async () => {
      await deleteByPrefix("votes", PREFIX);
      await deleteByPrefix("nodes", PREFIX);
    });

    test("profil-twoje-interakcje: the vote is on top of „Twoje interakcje”, alone behind „Głosy”, and opens the person", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await logIn(page, USERS.normal, "/profil");
      const card = page.getByTestId("my-interactions");
      await expect(card).toContainText("Twoje interakcje", { timeout: 30_000 });
      const vote = card.getByTestId("my-vote").first();
      await expect(vote).toContainText("Zenon Interakcyjny", {
        timeout: 30_000,
      });
      await expect(vote).toContainText(/\+3\s+Koryciarz/);

      const votesOnly = card.getByTestId("interaction-filter-votes");
      await votesOnly.click();
      await expect(card.getByTestId("my-proposal")).toHaveCount(0, {
        timeout: 30_000,
      });
      await expect(card.getByTestId("my-vote").first()).toContainText(
        "Zenon Interakcyjny",
      );
      // A second click brings everything back.
      await votesOnly.click();
      await expect(card.getByTestId("my-vote").first()).toBeVisible();

      await card.getByTestId("my-vote").first().locator("a.vote-link").click();
      await expect(page).toHaveURL(new RegExp(`/osoba/[^?]*-${person}`), {
        timeout: 30_000,
      });
    });
  });

  test("aktywnosc-zmiany-na-stronie: /aktywnosc dates this build as „Nowa wersja strony” with its /qa titles", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await logIn(page, USERS.normal, "/aktywnosc");

    const release = page.getByTestId("feed-release").first();
    await expect(release).toContainText("Nowa wersja strony", {
      timeout: 30_000,
    });
    await release.getByTestId("activity-release-more").click();
    const changes = release.getByTestId("activity-site-change");
    await expect(changes.first()).toBeVisible();
    // The newest entry of this build is among them.
    await expect(release).toContainText(QA_ITEMS[0]!.title);
    await release.getByTestId("activity-site-change-toggle").first().click();
    const opened = release.getByTestId("activity-site-change-qa");
    await expect(opened).toBeVisible();
    await expect(
      release.locator("a[href]").filter({ visible: true }),
    ).not.toHaveCount(0);

    // Under the „koryta.pl” filter only releases are left.
    await page
      .locator(".v-chip", { hasText: /^\s*koryta\.pl\s*$/ })
      .first()
      .click();
    await expect(page.getByTestId("feed-release").first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(page.getByTestId("feed-item")).toHaveCount(0);
  });
});

test.describe("QA: search", () => {
  // One worker for the group: its seeded rows are shared by its tests.
  test.describe.configure({ mode: "default" });
  const PREFIX = "qaLinia";
  // A name of its own each run: /api/search caches its answer per query.
  const surname = `Wójcikqa${Date.now().toString(36)}`;

  test.beforeAll(async () => {
    await deleteByPrefix("edges", PREFIX);
    await deleteByPrefix("nodes", PREFIX);
    // A namesake of nobody, without a page, employed at the seeded Orlen.
    await putDocs("nodes", {
      [`${PREFIX}Draft`]: {
        name: `Robert ${surname}`,
        type: "person",
        parties: ["PiS"],
        published: false,
        // Reviewed, so its post is the teaser a logged out reader is shown.
        revision_id: `${PREFIX}rev-node`,
      },
    });
    await putDocs("edges", {
      [`${PREFIX}edge`]: {
        source: `${PREFIX}Draft`,
        target: "2",
        type: "employed",
        published: true,
        start_date: "2022-01-01",
        revision_id: `${PREFIX}rev`,
      },
    });
  });

  test.afterAll(async () => {
    await deleteByPrefix("edges", PREFIX);
    await deleteByPrefix("nodes", PREFIX);
  });

  const lineOf = (page: Page, name: string) =>
    page
      .locator(".v-overlay--active .v-list-item", { hasText: name })
      .getByTestId("omni-search-person-line");

  test("wyszukiwarka-linia-pod-osoba: a person's hit has the town · party · post line", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/o-nas");
    const line = lineOf(page, "Jan Kowalski");
    await omniSearchFor(page, "jan kow", line);
    await expect(line).toHaveText(/^pomorskie · PO · Orlen/);
  });

  test("wyszukiwarka-linia-pod-osoba: logged out, a person without a page has only the post, no party", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto("/o-nas");
    const line = lineOf(page, `Robert ${surname}`);
    await omniSearchFor(page, `robert ${surname.toLowerCase()}`, line);
    await expect(line).toContainText("Orlen");
    await expect(line).not.toContainText("PiS");
  });
});
