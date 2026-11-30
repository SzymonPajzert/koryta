import { test, expect, type Page } from "@playwright/test";
import { logIn, USERS } from "../helpers/auth";
import { declarationOverview } from "../../visual/fixtures/declarationsAdmin";
import { opsTasks } from "../../visual/fixtures/opsTasks";
import { deleteDocs, putDocs } from "../helpers/db";
import { SEEDED_DECLARATION_PEOPLE } from "../../../scripts/declarationPeople";

/** The QA changelog's checks in the admin panel (shared/qa.ts), one test per
 * entry, titled by the entry's id. The seed has no declarations pipeline
 * state, so /admin/oswiadczenia is answered with the visual suite's overview
 * (tests/visual/fixtures/declarationsAdmin.ts); nothing here sends a
 * decision. */

const HELD = declarationOverview.lists.held;

async function openOverview(page: Page) {
  await page.route("**/api/declarations/**", (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === "GET" && path === "/api/declarations/overview") {
      return route.fulfill({ json: declarationOverview });
    }
    if (request.method() === "GET" && path === "/api/declarations/people") {
      return route.fulfill({ json: { people: SEEDED_DECLARATION_PEOPLE } });
    }
    return route.fulfill({ status: 404, json: { message: "Page not found" } });
  });
  await logIn(page, USERS.admin, "/admin/oswiadczenia");
  await expect(page.getByTestId("declarations-held")).toBeVisible({
    timeout: 30_000,
  });
}

test.describe("QA: admin", () => {
  test("wstrzymane-publikacje-decyzje: the held list counts every held page and narrows by reason", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await openOverview(page);

    const section = page.locator("section#wstrzymane");
    await expect(section).toContainText("Wstrzymane publikacje");
    await expect(section).toContainText(
      String(declarationOverview.publications.held),
    );
    await expect(page.locator("section#nie-do-publikacji")).toContainText(
      "Nie do publikacji",
    );

    const rows = page
      .getByTestId("declarations-held")
      .locator("[data-publication-row]");
    const shownAtFirst = await rows.count();
    expect(shownAtFirst).toBeGreaterThan(0);

    // The reason with the fewest rows, so narrowing to it is visible.
    const byReason = new Map<string, number>();
    for (const row of HELD) {
      byReason.set(row.reason!, (byReason.get(row.reason!) ?? 0) + 1);
    }
    const [reason, count] = [...byReason].sort((a, b) => a[1] - b[1])[0]!;
    expect(count).toBeLessThan(HELD.length);

    await section.locator("[data-held-reason]").click();
    const option = page
      .getByRole("option")
      .filter({ hasNotText: /^Wszystkie/ })
      .nth(
        declarationOverview.publications.heldBy.findIndex(
          (entry) => entry.reason === reason,
        ),
      );
    await option.click();
    await expect(rows).toHaveCount(Math.min(count, 20));
    const ids = await rows.evaluateAll((all) =>
      all.map((row) => row.getAttribute("data-person-id")),
    );
    const expected = new Set(
      HELD.filter((row) => row.reason === reason).map((row) => row.personId),
    );
    for (const id of ids) expect(expected.has(id!)).toBe(true);
  });

  test.describe("zadania-merge-decyzje-akcje-u-gory", () => {
    // One worker for the group: its seeded rows are shared by its tests.
    test.describe.configure({ mode: "default" });
    // The visual suite's task list, written to ops.tasks, so the page reads
    // and answers it through the real API.
    const ids = opsTasks.map((task) => task.id);

    test.beforeAll(async () => {
      await deleteDocs("tasks", ids);
      await putDocs(
        "tasks",
        Object.fromEntries(opsTasks.map(({ id, ...task }) => [id, task])),
      );
    });

    test.afterAll(async () => {
      await deleteDocs("tasks", ids);
    });

    test("zadania-merge-decyzje-akcje-u-gory: a merge leads with its branch, a decision is answered and the map centres a task", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await logIn(page, USERS.admin, "/admin/zadania");

      await page.locator('[data-task-kind="merge"]').click();
      const merge = page.locator("#t-merge-przykladowa-galaz");
      await expect(merge).toBeVisible({ timeout: 30_000 });
      await expect(page.locator("#t-decyzja-widocznosc")).toHaveCount(0);
      await merge.locator("[data-row-toggle]").click();
      const branch = merge.locator("[data-task-merge]");
      await expect(branch).toContainText("przykladowa-galaz");
      await expect(branch.getByRole("link", { name: /Zmiany/ })).toBeVisible();
      await expect(branch.getByRole("link", { name: /GitHub/ })).toBeVisible();
      // The task's actions are at its top, above the branch.
      const actions = await merge.locator("[data-task-actions]").boundingBox();
      const branchBox = await branch.boundingBox();
      expect(actions!.y).toBeLessThan(branchBox!.y);

      await page.locator('[data-task-kind="decision"]').click();
      const decision = page.locator("#t-decyzja-widocznosc");
      await expect(decision).toBeVisible({ timeout: 30_000 });
      await decision.locator("[data-row-toggle]").click();
      const saved = page.waitForResponse(
        (response) =>
          new URL(response.url()).pathname === "/api/ops/tasks/update" &&
          response.ok(),
      );
      await decision.locator('[data-task-option="B"]').click();
      await saved;
      await expect(
        page.locator('[data-section="decided"] ~ * #t-decyzja-widocznosc'),
      ).toBeVisible({ timeout: 30_000 });

      // „Na mapie” opens the map with the task in the middle.
      const picked = page.locator("#t-decyzja-widocznosc");
      if (!(await picked.locator("[data-task-show-on-map]").isVisible())) {
        await picked.locator("[data-row-toggle]").click();
      }
      await picked.locator("[data-task-show-on-map]").click();
      await expect(page).toHaveURL(/widok=mapa.*#t-decyzja-widocznosc/);
      const card = page.locator('[data-task-node="decyzja-widocznosc"]');
      await expect(card).toBeVisible({ timeout: 30_000 });
      const map = (await page.locator("[data-task-map]").boundingBox())!;
      const box = (await card.boundingBox())!;
      expect(
        Math.abs(box.x + box.width / 2 - (map.x + map.width / 2)),
      ).toBeLessThan(4);
      expect(
        Math.abs(box.y + box.height / 2 - (map.y + map.height / 2)),
      ).toBeLessThan(4);
    });

    test("zadania-merge-decyzje-akcje-u-gory: nobody but the owner gets in", async ({
      page,
    }) => {
      test.setTimeout(120_000);
      await logIn(page, USERS.normal);
      await page.goto("/admin/zadania");
      // Refused by the owner's middleware: the error page's 403, no list.
      await expect(page.locator("main")).toContainText("403", {
        timeout: 30_000,
      });
      await expect(
        page.getByRole("heading", { name: "Zadania", exact: true }),
      ).toHaveCount(0);
      await expect(page.locator("[data-task-kind-filter]")).toHaveCount(0);
    });
  });
});
