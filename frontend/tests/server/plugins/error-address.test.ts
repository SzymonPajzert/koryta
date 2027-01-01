// @vitest-environment node
import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { createApp, createError, eventHandler, toNodeListener } from "h3";
// The error handler of a production build, which prints the line.
import printAndAnswer from "nitropack/runtime/internal/error/prod";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import plugin from "../../../server/plugins/error-address";

vi.hoisted(() => {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  globalThis.defineNitroPlugin = (fn: any) => fn;
});

const printed = vi.spyOn(console, "error").mockImplementation(() => {});

let failure: Error;
const h3App = createApp({ onError: printAndAnswer as never });
h3App.use(
  eventHandler(() => {
    throw failure;
  }),
);

/** Asks for `url`, which fails with `error`. Returns what was answered. */
async function ask(url: string, error: Error) {
  failure = error;
  const req = new IncomingMessage(new Socket());
  Object.assign(req, { method: "GET", url, headers: { host: "koryta.pl" } });
  const res = new ServerResponse(req);
  const end = vi.spyOn(res, "end");
  await toNodeListener(h3App)(req, res);
  return JSON.parse(String(end.mock.calls[0]![0]));
}

describe("error-address", () => {
  beforeAll(() => (plugin as unknown as (nitro: unknown) => void)({ h3App }));
  beforeEach(() => void printed.mockClear());

  it("leaves what a reader searched for out of the error's line", async () => {
    await ask("/api/search?q=kowalski&limit=5", new Error("14 UNAVAILABLE"));

    expect(printed.mock.calls).toEqual([
      [
        "[request error] [unhandled] [GET] http://koryta.pl/api/search?q=[Filtered]&limit=5\n",
        expect.objectContaining({ message: "14 UNAVAILABLE" }),
      ],
    ]);
  });

  it("leaves the rest of an address as it was", async () => {
    await ask("/api/graph/local/abc?distance=2", new Error("14 UNAVAILABLE"));

    expect(printed.mock.calls[0]![0]).toContain(
      "http://koryta.pl/api/graph/local/abc?distance=2\n",
    );
  });

  // Nuxt draws the error page at the address in the answer, and the browser
  // shows it.
  it("answers with the address as it was asked for", async () => {
    const answer = await ask(
      "/szukaj?q=kowalski",
      createError({ statusCode: 404 }),
    );

    expect(answer.url).toBe("http://koryta.pl/szukaj?q=kowalski");
  });
});
