import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import handler from "../../../server/api/icons/[domain].get";

const { headers, param } = vi.hoisted(() => {
  /* eslint-disable @typescript-eslint/no-explicit-any */
  globalThis.createError = (err: any) =>
    Object.assign(new Error(err.message), err);
  globalThis.defineEventHandler = (fn: any) => fn;
  /* eslint-enable @typescript-eslint/no-explicit-any */
  return { headers: new Map<string, string>(), param: { domain: "" } };
});

Object.assign(globalThis, {
  getRouterParam: () => param.domain,
  setResponseHeaders: (_event: unknown, set: Record<string, string>) => {
    for (const [name, value] of Object.entries(set)) headers.set(name, value);
  },
});

const service = vi.fn<typeof fetch>();
const icon = (type: string, status = 200) =>
  new Response("picture", { status, headers: { "content-type": type } });

/** One whose connection is gone, or the five seconds up, after its headers. */
const broken = () =>
  new Response(
    new ReadableStream({ start: (body) => body.error(new Error("timeout")) }),
    { headers: { "content-type": "image/png" } },
  );

const ask = (domain: string) => {
  param.domain = domain;
  return handler({} as never);
};

describe("GET /api/icons/<domain>", () => {
  beforeEach(() => {
    headers.clear();
    service.mockReset().mockResolvedValue(icon("image/png"));
    vi.stubGlobal("fetch", service);
  });
  afterEach(() => vi.unstubAllGlobals());

  it("hands out the site's icon, for the CDN to keep", async () => {
    const picture = (await ask("wiadomosci.example.pl")) as Buffer;

    expect(picture.toString()).toBe("picture");
    expect(headers.get("Content-Type")).toBe("image/png");
    expect(headers.get("Cache-Control")).toMatch(/^public, .*s-maxage=/);
    expect(service.mock.calls[0]![0]).toBe(
      "https://www.google.com/s2/favicons?domain=wiadomosci.example.pl&sz=128",
    );
  });

  it("asks for that of an office whose host has an underscore", async () => {
    await expect(ask("gmina_testowa.example.pl")).resolves.toBeInstanceOf(
      Buffer,
    );
  });

  it("takes the plain globe of a site without one, which comes with a 404", async () => {
    service.mockResolvedValue(icon("image/png", 404));

    await expect(ask("example.pl")).resolves.toBeInstanceOf(Buffer);
  });

  it.each([
    "",
    "localhost",
    "127.0.0.1",
    "example.pl&sz=1",
    "a/b.pl",
    "EXAMPLE.PL",
  ])("asks for no icon of %j", async (domain) => {
    await expect(ask(domain)).rejects.toMatchObject({ statusCode: 404 });
    expect(service).not.toHaveBeenCalled();
  });

  it.each<[string, () => Promise<Response>]>([
    ["a page", async () => icon("text/html")],
    ["an SVG, which could run a script", async () => icon("image/svg+xml")],
    ["nothing", () => Promise.reject(new Error("timeout"))],
    ["a picture that breaks off", async () => broken()],
    [
      "an empty picture",
      async () =>
        new Response("", { headers: { "content-type": "image/png" } }),
    ],
  ])("passes on no answer that is %s", async (_what, answer) => {
    service.mockImplementation(answer);

    await expect(ask("example.pl")).rejects.toMatchObject({ statusCode: 502 });
    expect(headers.size).toBe(0);
  });
});
