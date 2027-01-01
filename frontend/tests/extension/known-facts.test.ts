import { describe, it, expect, vi, afterAll } from "vitest";
// @ts-expect-error - the extension is plain JS with no types of its own.
import "../../../extension/background.js";

/** What the background worker answers when the popup or the panel asks about
 * the page somebody is on, over a stand-in for Chrome and for the site. */

const { PAGE, facts, site, messages } = vi.hoisted(() => {
  type Listener = (
    message: unknown,
    sender: unknown,
    reply: (answer: unknown) => void,
  ) => unknown;

  const PAGE = "https://example.pl/a";
  const facts = [{ id: "f1", fact_type: "employment" }];
  const messages: Listener[] = [];
  const site = {
    captures: [] as { url: string; status: string }[],
    /** The addresses it was asked for the facts of. */
    asked: [] as (string | null)[],
  };

  const ignored = { addListener: () => {} };
  vi.stubGlobal("chrome", {
    sidePanel: { setOptions: async () => {} },
    runtime: {
      onMessage: { addListener: (one: Listener) => messages.push(one) },
      onMessageExternal: ignored,
    },
    tabs: { onRemoved: ignored },
    storage: {
      local: {
        get: async () => ({
          auth: { token: "token", expiresAt: Date.now() + 3_600_000 },
        }),
      },
    },
    scripting: { executeScript: async () => [{ result: PAGE }] },
  });
  vi.stubGlobal("fetch", async (address: string) => {
    const { pathname, searchParams } = new URL(address);
    if (pathname === "/api/pages") {
      return new Response(JSON.stringify({ captures: site.captures }));
    }
    site.asked.push(searchParams.get("articleUrl"));
    return new Response(JSON.stringify({ facts }));
  });
  return { PAGE, facts, site, messages };
});

afterAll(() => vi.unstubAllGlobals());

const known = () =>
  new Promise((reply) => {
    site.asked.length = 0;
    const url = `${PAGE}?utm_source=x`;
    messages[0]!({ type: "koryta-known-facts", tabId: 1, url }, {}, reply);
  });

describe("the facts of the page somebody is on", () => {
  it("are shown where nobody has captured it: the pipeline may have read it", async () => {
    site.captures = [];

    expect(await known()).toEqual({ capture: null, articleUrl: PAGE, facts });
    expect(site.asked).toEqual([PAGE]);
  });

  it("are asked for by the capture's own address where there is one", async () => {
    const capture = { url: "https://example.pl/a/", status: "extracting" };
    site.captures = [capture];

    expect(await known()).toEqual({ capture, articleUrl: capture.url, facts });
    expect(site.asked).toEqual([capture.url]);
  });
});
