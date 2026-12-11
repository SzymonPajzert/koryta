import { test, expect } from "@playwright/test";

/** The ask above a person's history to read a few declaration scans, as the
 * server sends it. How it looks is tests/visual/person-reading-ask.spec.ts. */

test("a person's page carries the ask in the html the server sends", async ({
  request,
}) => {
  // In the first paint, so it does not push the page down when it arrives.
  const response = await request.get("/osoba/jan-kowalski-1");

  expect(response.status()).toBe(200);
  expect(await response.text()).toContain('data-testid="person-reading-ask"');
});

test("the ask's figure is one answer for everybody, kept for an hour", async ({
  request,
}) => {
  const response = await request.get("/api/stats/automatic");

  expect(response.status()).toBe(200);
  // What Cloud CDN keeps a copy by.
  expect(response.headers()["cache-control"]).toContain("s-maxage=3600");
  expect(await response.json()).toMatchObject({
    automatic: expect.any(Number),
    since: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    until: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
  });
});
