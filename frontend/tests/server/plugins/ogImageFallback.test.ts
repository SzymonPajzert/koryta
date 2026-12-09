import { describe, expect, it, vi } from "vitest";
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import * as h3 from "h3";
import type { H3Event } from "h3";
import plugin from "../../../server/plugins/ogImageFallback";

vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineNitroPlugin = (fn: any) => fn;
});

type Hook = (event: H3Event, response: { body?: unknown }) => void;
let beforeResponse: Hook | undefined;
(plugin as unknown as (nitro: unknown) => void)({
  hooks: {
    hook: (name: string, fn: Hook) => {
      if (name === "beforeResponse") beforeResponse = fn;
    },
  },
});

/** Runs one request through a real h3 app, with the hook as
 * `onBeforeResponse` and the errors collected from `onError`. */
async function request(path: string, handler: () => unknown) {
  const errors: h3.H3Error[] = [];
  const app = h3.createApp({
    onError: (error) => {
      errors.push(error);
    },
    onBeforeResponse: (event, response) => beforeResponse!(event, response),
  });
  app.use(h3.eventHandler(handler));

  const req = new IncomingMessage(new Socket());
  req.method = "GET";
  req.url = path;
  const res = new ServerResponse(req);
  const socket = new Socket();
  // Not connected, so a write to it errors; that is not what is tested.
  socket.on("error", () => {});
  res.assignSocket(socket);
  await h3.toNodeListener(app)(req, res);
  return { res, errors };
}

// A card url cut at its first comma, which crawlers ask for by the hundred a
// day: no signature, so the module answers 403.
const unsigned = "/_og/d/a_Jan+Kowalski+-+koryta.pl";

describe("ogImageFallback", () => {
  // nuxt-og-image returns its errors instead of throwing them.
  it("redirects an error the module returned, without one of its own", async () => {
    const { res, errors } = await request(unsigned, () =>
      h3.createError({ statusCode: 403, statusMessage: "Missing signature" }),
    );

    expect(errors).toEqual([]);
    expect(res.writableEnded).toBe(true);
    expect(res.statusCode).toBe(302);
    expect(res.getHeader("location")).toBe("/social-card.png");
    expect(res.getHeader("cache-control")).toBe("public, max-age=300");
  });

  it("leaves a rendered card alone", async () => {
    const { res, errors } = await request(
      "/_og/d/a_Jan+Kowalski+-+koryta.pl,c_PersonCard,s_abc.png",
      () => Buffer.from("png"),
    );

    expect(errors).toEqual([]);
    expect(res.statusCode).toBe(200);
    expect(res.getHeader("location")).toBeUndefined();
  });

  it("leaves an error on any other path alone", async () => {
    const { res } = await request("/api/nodes/missing", () =>
      h3.createError({ statusCode: 404 }),
    );

    expect(res.statusCode).toBe(404);
    expect(res.getHeader("location")).toBeUndefined();
  });
});
