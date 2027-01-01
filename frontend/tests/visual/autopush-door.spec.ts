import { autopushDoorPage } from "../../server/utils/autopushDoor";
import { test, expect } from "./test";
import { expectFitsThePhone } from "./phoneWidth";

/** The page autopush answers with until „Otwórz” is clicked
 * (server/handlers/autopush-door.ts). The server under test is not autopush
 * and never sends it, so the test puts it on the screen itself.
 *
 * It names Roboto and loads no font, so each machine would draw it in its own:
 * here it gets the site's. */
test("autopush-wejscie", async ({ page }, testInfo) => {
  await page.goto("/login", { waitUntil: "domcontentloaded" });
  const roboto = await page.evaluate(() =>
    [...document.styleSheets]
      .flatMap((sheet) => [...sheet.cssRules])
      .filter((rule) => rule instanceof CSSFontFaceRule)
      .map((rule) => rule.cssText)
      .join("\n"),
  );

  // Out of the app, whose scripts would go on running under the page.
  await page.goto("/robots.txt");
  await page.setContent(autopushDoorPage("/"));
  await page.addStyleTag({ content: roboto });
  const loaded = await page.evaluate(async () =>
    [...(await document.fonts.ready)]
      .filter((face) => face.status === "loaded")
      .map((face) => `${face.family} ${face.weight}`),
  );
  expect(loaded).toContain("Roboto 700");

  // Not the window: most of it is blank, and a change would get lost in the
  // share of its pixels that may differ.
  await expect(page.locator("main")).toHaveScreenshot("autopush-wejscie.png");
  await expectFitsThePhone(page, testInfo);
});
