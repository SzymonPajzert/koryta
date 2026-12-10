// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Event, ServerRuntimeClient } from "@sentry/core";
import "../../sentry.server.config";

const sentry = vi.hoisted(() => ({
  client: undefined as ServerRuntimeClient | undefined,
  sent: [] as unknown[],
}));
// Hoisted above the import, so the config starts this client: the SDK's own,
// with a transport that keeps what it would put on the wire.
vi.mock("@sentry/nuxt", async () => {
  const { ServerRuntimeClient } =
    await vi.importActual<typeof import("@sentry/core")>("@sentry/core");
  return {
    httpIntegration: () => ({ name: "Http" }),
    init: (options: object) =>
      (sentry.client = new ServerRuntimeClient({
        ...options,
        enabled: true,
        integrations: [],
        stackParser: () => [],
        transport: () => ({
          send: (envelope) => {
            for (const [, payload] of envelope[1]) sentry.sent.push(payload);
            return Promise.resolve({});
          },
          flush: () => Promise.resolve(true),
        }),
      })),
  };
});

const READER = "0f8fad5b-d9cb-469f-a165-70867728950e";

/** The event the configured client puts on the wire. */
async function sent(event: Event): Promise<Event> {
  sentry.client!.captureEvent(event);
  await sentry.client!.flush();
  expect(sentry.sent).toHaveLength(1);
  return sentry.sent[0] as Event;
}

/** A sampled request, with these attributes on both of its spans. */
const transaction = (
  data: Record<string, string>,
  headers: Record<string, string> = {},
): Event => ({
  type: "transaction",
  start_timestamp: 1,
  timestamp: 2,
  request: { headers },
  contexts: { trace: { trace_id: "t", span_id: "s", data } },
  spans: [{ span_id: "c", trace_id: "t", start_timestamp: 1, data }],
});

beforeEach(() => {
  sentry.sent.length = 0;
});

describe("sentry.server.config", () => {
  it("sends an error without the reader id a stranger's request carried", async () => {
    const event = await sent({
      request: {
        url: "https://koryta.pl/api/declarations/next?count=3",
        headers: { "x-reader-id": READER, "user-agent": "Firefox" },
      },
    });

    expect(event.request?.headers).toEqual({ "user-agent": "Firefox" });
  });

  it("sends a transaction without it either, in the request or among its spans' attributes", async () => {
    const event = await sent(
      transaction(
        {
          "http.request.header.x_reader_id": READER,
          "http.request.header.user_agent": "Firefox",
        },
        { "X-Reader-Id": READER },
      ),
    );

    expect(JSON.stringify(event)).not.toContain(READER);
    expect(event.contexts?.trace?.data).toEqual({
      "http.request.header.user_agent": "Firefox",
    });
  });

  it("sends an error without the search that caused it, with the rest of what it says", async () => {
    const event = await sent({
      transaction: "GET /api/search?q=kowalski&limit=20",
      request: {
        method: "GET",
        url: "https://koryta.pl/api/search?q=kowalski&limit=20",
        query_string: "q=kowalski&limit=20",
        headers: { referer: "https://koryta.pl/admin/notatki?q=kowalski" },
      },
      contexts: { nuxt: { path: "/api/search?q=kowalski&limit=20" } },
      breadcrumbs: [
        {
          category: "console",
          message: "20 docs, triggered by: /api/search?q=kowalski&limit=20",
        },
      ],
      exception: { values: [{ type: "Error", value: "boom" }] },
    });

    expect(event).toMatchObject({
      transaction: "GET /api/search?q=[Filtered]&limit=20",
      request: {
        method: "GET",
        url: "https://koryta.pl/api/search?q=[Filtered]&limit=20",
        query_string: "q=[Filtered]&limit=20",
        headers: { referer: "https://koryta.pl/admin/notatki?q=[Filtered]" },
      },
      contexts: { nuxt: { path: "/api/search?q=[Filtered]&limit=20" } },
      breadcrumbs: [
        {
          category: "console",
          message: "20 docs, triggered by: /api/search?q=[Filtered]&limit=20",
        },
      ],
      exception: { values: [{ type: "Error", value: "boom" }] },
    });
    expect(JSON.stringify(event)).not.toContain("kowalski");
  });

  it("sends a transaction without it either, in any attribute", async () => {
    const event = await sent(
      transaction({
        "url.full": "https://koryta.pl/api/search?q=kowalski&limit=20",
        "http.target": "/api/search?q=kowalski&limit=20",
        "http.query": "q=kowalski&limit=20",
      }),
    );

    expect(event.contexts?.trace?.data).toEqual({
      "url.full": "https://koryta.pl/api/search?q=[Filtered]&limit=20",
      "http.target": "/api/search?q=[Filtered]&limit=20",
      "http.query": "q=[Filtered]&limit=20",
    });
    expect(JSON.stringify(event)).not.toContain("kowalski");
  });

  it("leaves an event with no request alone", async () => {
    const event = await sent({ message: "boom" });
    expect(event.message).toBe("boom");
    expect(event).not.toHaveProperty("request");
  });
});
