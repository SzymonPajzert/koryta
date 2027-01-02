// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from "vitest";
import type { Event, ServerRuntimeClient } from "@sentry/core";
import "../../sentry.server.config";

const sentry = vi.hoisted(() => ({
  client: undefined as ServerRuntimeClient | undefined,
  sent: [] as unknown[],
  httpIntegration: vi.fn((_options: object) => ({ name: "Http" })),
}));
// Hoisted above the import, so the config starts this client: the SDK's own,
// with a transport that keeps what it would put on the wire.
vi.mock("@sentry/nuxt", async () => {
  const { ServerRuntimeClient } =
    await vi.importActual<typeof import("@sentry/core")>("@sentry/core");
  return {
    httpIntegration: sentry.httpIntegration,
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
// Made up, from the ranges kept for examples.
const IPV4 = "203.0.113.7";
const IPV6 = "2001:db8::7";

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

  it("sends an error without the visitor's address", async () => {
    const event = await sent({
      user: { id: "uid", ip_address: IPV4 },
      request: {
        url: "https://koryta.pl/osoba/jan-kowalski-1",
        cookies: { seen_from: IPV4 },
        headers: {
          "x-forwarded-for": `${IPV4}, 198.51.100.23`,
          "x-fah-client-ip": IPV4,
          "X-Real-IP": IPV6,
          forwarded: `for="[${IPV6}]";proto=https`,
          cookie: `seen_from=${IPV4}`,
          // A name nobody has used yet.
          "x-new-proxy": IPV4,
          "user-agent": "Firefox",
          "x-forwarded-host": "koryta.pl",
        },
      },
    });

    expect(event.user).toEqual({ id: "uid" });
    expect(event.request).toEqual({
      url: "https://koryta.pl/osoba/jan-kowalski-1",
      headers: { "user-agent": "Firefox", "x-forwarded-host": "koryta.pl" },
    });
  });

  it("sends a transaction without it either", async () => {
    const kept = {
      "http.method": "GET",
      "http.user_agent": "Firefox",
      "server.address": "firestore.googleapis.com",
    };
    const event = await sent(
      transaction({
        "http.client_ip": IPV4,
        "client.address": IPV4,
        "net.peer.ip": IPV4,
        "net.sock.peer.addr": IPV6,
        "network.peer.address": IPV6,
        "http.request.header.x_fah_client_ip": IPV4,
        "http.request.header.x_new_proxy": IPV4,
        "http.request.header.cookie.seen_from": IPV4,
        ...kept,
      }),
    );

    expect(event.contexts?.trace?.data).toEqual(kept);
    expect(event.spans?.[0]?.data).toEqual(kept);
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

  it("sends no body of a request", async () => {
    expect(sentry.httpIntegration).toHaveBeenCalledWith(
      expect.objectContaining({ maxIncomingRequestBodySize: "none" }),
    );
    const event = await sent({
      request: { method: "POST", data: '{"message":"Proszę usunąć mnie"}' },
    });
    expect(event.request).toEqual({ method: "POST", headers: {} });
  });

  it("does not report every request that had nothing to report", () => {
    // Both, or the flush after a request still opens a connection. The second
    // works only here, as an option of the integration.
    expect(sentry.client!.getOptions().sendClientReports).toBe(false);
    expect(sentry.httpIntegration).toHaveBeenCalledWith(
      expect.objectContaining({ trackIncomingRequestsAsSessions: false }),
    );
  });

  it("leaves an event with no request alone", async () => {
    // As the SDK has a trace that no request started.
    const event = await sent({ message: "boom", request: undefined });
    expect(event.message).toBe("boom");
    expect(event).not.toHaveProperty("request");
  });
});
