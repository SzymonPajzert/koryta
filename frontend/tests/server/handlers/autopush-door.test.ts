// @vitest-environment node
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { createApp, eventHandler, toNodeListener } from "h3";
import { fetchNodeRequestHandler } from "node-mock-http";
import { afterEach, describe, expect, it, vi } from "vitest";
import nuxtConfig from "../../../nuxt.config";
import door from "../../../server/handlers/autopush-door";

// nuxt.config.ts calls this as the global Nuxt gives it.
vi.hoisted(() => {
  Object.assign(globalThis, { defineNuxtConfig: (config: unknown) => config });
});

/** The server as Nitro builds it: the door, then whatever answers. */
function site() {
  const behind = vi.fn(() => "the site's own answer");
  const app = createApp();
  app.use(door);
  app.use(eventHandler(behind));
  return { behind, listener: toNodeListener(app) };
}

type Ask = { method?: string; cookie?: string; service?: string };

/** One request as it comes over the network, to the backend `service`. */
async function ask(
  address: string,
  { method = "GET", cookie, service = "autopush" }: Ask = {},
) {
  vi.stubEnv("K_SERVICE", service);
  const { behind, listener } = site();

  const req = new IncomingMessage(new Socket());
  req.method = method;
  req.url = address;
  if (cookie) req.headers = { cookie };
  const res = new ServerResponse(req);
  const end = vi.spyOn(res, "end");
  await listener(req, res);

  return {
    status: res.statusCode,
    headers: res.getHeaders(),
    body: String(end.mock.calls[0]?.[0]),
    passed: behind.mock.calls.length > 0,
  };
}

const CLICKED = "motyw=1; autopush=1";

/** The same address by GET and by POST, with the cookie and without. */
const askAllWays = (address: string, service?: string) =>
  Promise.all(
    ["GET", "POST"].flatMap((method) =>
      [undefined, CLICKED].map((cookie) =>
        ask(address, { method, cookie, service }),
      ),
    ),
  );

/** One of each kind of address that waits for the click. */
const closed = [
  ["the home page", "/"],
  ["a page", "/osoba/jan-kowalski-Kx8V2mQpZrT4?krok=2&partia=PO"],
  ["a page the edge cache keeps", "/eksploruj"],
  ["an admin page", "/admin/zadania"],
  ["a page's data", "/_payload.json?_b=1"],
  ["a share card", "/_og/d/a_Jan+Kowalski,s_abc.png"],
  ["the sitemap", "/sitemap.xml"],
  ["a page named like the API", "/apis"],
  ["a page that leads on to the API", "/login?redirect=/api/nodes"],
  ["an address that is none", "/wp-login.php"],
] as const;

/** One of each kind that answers without it. */
const open = [
  ["the API", "/api/nodes?type=place"],
  ["an upload", "/api/ingest/person"],
  ["a picture", "/_ipx/s_40x40/logo_small.png"],
  ["robots.txt", "/robots.txt"],
  ["robots.txt with a query", "/robots.txt?1"],
] as const;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("autopush, before the click", () => {
  it.each(closed)("answers %s with the small page", async (_, address) => {
    const answer = await ask(address);

    expect(answer.passed).toBe(false);
    expect(answer.status).toBe(200);
    // No address of its own: the browser posts to the one it is on.
    expect(answer.body).toContain(
      '<form method="post">\n<button>Otwórz</button>',
    );
    expect(answer.headers).toMatchObject({
      "content-type": "text/html;charset=utf-8",
      // Kept nowhere, listed nowhere.
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
    });
    expect(answer.headers["set-cookie"]).toBeUndefined();
  });

  it("answers a HEAD the same way", async () => {
    const answer = await ask("/osoba/a", { method: "HEAD" });
    expect(answer.passed).toBe(false);
    expect(answer.headers["cache-control"]).toBe("no-store");
  });

  it("is not opened by another cookie", async () => {
    const answer = await ask("/osoba/a", { cookie: "motyw=1" });
    expect(answer.passed).toBe(false);
  });

  it("lets the server's requests to itself through", async () => {
    vi.stubEnv("K_SERVICE", "autopush");
    const { behind, listener } = site();
    await fetchNodeRequestHandler(listener, "/__nuxt_error?statusCode=404");
    expect(behind).toHaveBeenCalledOnce();
  });

  it("links to the same page on koryta.pl", async () => {
    const { body } = await ask("/osoba/a?krok=2&partia=PO");
    expect(body).toContain(
      'href="https://koryta.pl/osoba/a?krok=2&amp;partia=PO"',
    );
  });

  it("writes nothing of the address into the page as markup", async () => {
    const { body } = await ask('/osoba/"><script>alert(1)</script>');
    expect(body).not.toContain("<script>");
    expect(body).not.toContain('osoba/"');
  });
});

describe("the click", () => {
  it.each(closed)("opens %s", async (_, address) => {
    const answer = await ask(address, { method: "POST" });

    expect(answer.passed).toBe(false);
    expect(answer.status).toBe(303);
    expect(answer.headers.location).toBe(address);
    expect(answer.headers["cache-control"]).toBe("no-store");
  });

  it("is remembered for a year, over https, out of scripts' reach", async () => {
    const { headers } = await ask("/", { method: "POST" });
    const [cookie, ...attributes] = String(headers["set-cookie"]).split("; ");
    expect(cookie).toBe("autopush=1");
    expect(attributes.sort()).toEqual([
      "HttpOnly",
      "Max-Age=31536000",
      "Path=/",
      "SameSite=Lax",
      "Secure",
    ]);
  });

  it("works in a tab opened before another one's click", async () => {
    const answer = await ask("/osoba/a", { method: "POST", cookie: CLICKED });
    expect(answer.passed).toBe(false);
    expect(answer.status).toBe(303);
  });

  it("keeps the address as the browser wrote it", async () => {
    const written = "/osoba/%C5%81ukasz?q=%2F%26&callback=http://localhost:1";
    const { headers } = await ask(written, { method: "POST" });
    expect(headers.location).toBe(written);
  });

  it.each([
    "//example.com/osoba",
    "///example.com",
    "/\\example.com",
    "\\\\example.com",
    "/\t/example.com",
    "https://example.com/osoba",
  ])("does not lead to another site: %j", async (address) => {
    const { headers } = await ask(address, { method: "POST" });
    const { origin } = new URL(
      String(headers.location),
      "https://autopush.koryta.pl/osoba/a",
    );
    expect(origin).toBe("https://autopush.koryta.pl");
  });
});

describe("autopush, after the click", () => {
  it.each(closed)("serves %s", async (_, address) => {
    const answer = await ask(address, { cookie: CLICKED });
    expect(answer.passed).toBe(true);
    expect(answer.headers["set-cookie"]).toBeUndefined();
    // Or the edge cache would hand the page to those who have not clicked.
    expect(answer.headers.vary).toBe("Cookie");
  });
});

/** What the site answers by itself, with nothing added to it. */
function expectUntouched(answer: Awaited<ReturnType<typeof ask>>) {
  expect(answer.passed).toBe(true);
  expect(answer.status).toBe(200);
  expect(Object.keys(answer.headers)).toEqual(["content-type"]);
}

describe("the door is not there", () => {
  it.each(open)("for %s", async (_, address) => {
    (await askAllWays(address)).forEach(expectUntouched);
  });

  it.each([...closed, ...open])("on prod: %s", async (_, address) => {
    (await askAllWays(address, "prod")).forEach(expectUntouched);
  });

  it.each([...closed, ...open])("in a local build: %s", async (_, address) => {
    (await askAllWays(address, "")).forEach(expectUntouched);
  });
});

it("nuxt.config.ts puts the door in front of every address", () => {
  expect(nuxtConfig.serverHandlers).toContainEqual({
    middleware: true,
    handler: "~~/server/handlers/autopush-door.ts",
  });
});
