import type { Page } from "@playwright/test";
import { test, expect } from "./test";
import { logIn, USERS } from "../e2e/helpers/auth";
import { readyForElementShot } from "./elementShot";
import { pageTag } from "./pageTags";
import { expectFitsThePhone } from "./phoneWidth";

/** /cli-login, where a signed in contributor hands their sign-in to a command
 * waiting in a terminal (data/pipelines/src/stores/auth.py), in each state it
 * can end in.
 *
 * The command's side of the post to localhost:8085 is a route handler: its
 * confirmation (the state from the link, sent back), a bare "OK" from
 * something else on the port, a 409 from a command waiting for another login,
 * or nothing at all. The token the page shows comes from the auth emulator
 * and differs every run, so it is masked. */

const CLI_LOGIN = { tag: pageTag("cli-login") };
const CALLBACK = "http://localhost:8085";
const STATE = "Zq3vY0f1lD8pXc2Wb7nRkA";
const LINK = `/cli-login?callback=${CALLBACK}&state=${STATE}`;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

type Answer = "confirmed" | "something-else" | "another-login" | "nothing";

async function answerAs(page: Page, answer: Answer) {
  await page.route(`${CALLBACK}/**`, (route) => {
    if (route.request().method() === "OPTIONS") {
      return route.fulfill({ status: 200, headers: CORS });
    }
    switch (answer) {
      case "nothing":
        return route.abort("connectionrefused");
      case "confirmed":
        return route.fulfill({ headers: CORS, json: { state: STATE } });
      case "something-else":
        return route.fulfill({
          headers: CORS,
          contentType: "text/plain",
          body: "OK",
        });
      case "another-login":
        return route.fulfill({
          status: 409,
          headers: CORS,
          json: { error: "this command waits for another login" },
        });
    }
  });
}

async function openSignedIn(page: Page, link = LINK) {
  await logIn(page, USERS.admin, link);
  await expect(page.locator(".cli-login")).toBeVisible({ timeout: 30_000 });
}

/** Authorize, as the command's side answers it, and wait for the verdict. */
async function authorize(page: Page, answer: Answer) {
  await answerAs(page, answer);
  await openSignedIn(page);
  await page.getByRole("button", { name: "Authorize CLI" }).click();
  await expect(
    page.locator(".cli-login__done, [data-cli-problem]"),
  ).toBeVisible({ timeout: 30_000 });
}

const shotOf = (page: Page) => page.locator(".cli-login");
const masked = (page: Page) => ({
  mask: [page.locator("[data-cli-token] input")],
});

test("cli-login", CLI_LOGIN, async ({ page }) => {
  test.setTimeout(120_000);
  await openSignedIn(page);
  await expect(
    page.getByRole("button", { name: "Authorize CLI" }),
  ).toBeVisible();

  await readyForElementShot(page);
  await expect(shotOf(page)).toHaveScreenshot("cli-login.png");
});

test("cli-login-done", CLI_LOGIN, async ({ page }) => {
  test.setTimeout(120_000);
  await authorize(page, "confirmed");
  await expect(page.locator(".cli-login__done")).toBeVisible();

  await readyForElementShot(page);
  await expect(shotOf(page)).toHaveScreenshot("cli-login-done.png");
});

// The widest state: the hints, the command to forward the port, the token.
test("cli-login-nothing-answered", CLI_LOGIN, async ({ page }, testInfo) => {
  test.setTimeout(120_000);
  await authorize(page, "nothing");
  await expect(page.locator("[data-cli-token]")).toBeVisible();

  await readyForElementShot(page);
  await expect(shotOf(page)).toHaveScreenshot(
    "cli-login-nothing-answered.png",
    masked(page),
  );
  await expectFitsThePhone(page, testInfo);
});

// What used to be taken for success: a listener the page did not come from.
test("cli-login-something-else", CLI_LOGIN, async ({ page }) => {
  test.setTimeout(120_000);
  await authorize(page, "something-else");
  await expect(page.locator("[data-cli-problem]")).toContainText(
    "Something else answered",
  );

  await readyForElementShot(page);
  await expect(shotOf(page)).toHaveScreenshot(
    "cli-login-something-else.png",
    masked(page),
  );
});

test("cli-login-another-login", CLI_LOGIN, async ({ page }) => {
  test.setTimeout(120_000);
  await authorize(page, "another-login");
  await expect(page.locator("[data-cli-problem]")).toContainText(
    "another login",
  );

  await readyForElementShot(page);
  await expect(shotOf(page)).toHaveScreenshot(
    "cli-login-another-login.png",
    masked(page),
  );
});

test("cli-login-bad-link", CLI_LOGIN, async ({ page }) => {
  test.setTimeout(120_000);
  await openSignedIn(page, "/cli-login");
  await expect(page.locator(".cli-login .v-alert")).toContainText(
    "no callback",
  );

  await readyForElementShot(page);
  await expect(shotOf(page)).toHaveScreenshot("cli-login-bad-link.png");
});
