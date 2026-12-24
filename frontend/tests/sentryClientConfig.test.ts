import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  Scope,
  browserTracingIntegration,
  continueTrace,
  getActiveSpan,
  setCurrentClient,
  startInactiveSpan,
  startNewTrace,
  type BrowserClient,
  type Event,
} from "@sentry/browser";
import "../sentry.client.config";

const sentry = vi.hoisted(() => ({
  client: undefined as BrowserClient | undefined,
  sent: [] as unknown[],
}));
// Hoisted above the import, so the config starts this client: the SDK's own,
// with a transport that keeps what it would put on the wire.
vi.mock("@sentry/nuxt", async () => {
  const { BrowserClient } =
    await vi.importActual<typeof import("@sentry/browser")>("@sentry/browser");
  return {
    init: (options: object) =>
      (sentry.client = new BrowserClient({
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

/** The event the configured client puts on the wire. */
async function sent(event: Event, scope?: Scope): Promise<Event> {
  sentry.client!.captureEvent(event, {}, scope);
  await sentry.client!.flush();
  expect(sentry.sent).toHaveLength(1);
  return sentry.sent[0] as Event;
}

/** The same of a thing that leaves outside of any event. */
async function sentAlone(type: "span" | "log", payload: object) {
  await sentry.client!.sendEnvelope([{}, [[{ type }, payload]]] as never);
  expect(sentry.sent).toHaveLength(1);
  return sentry.sent[0];
}

const span = (op: string, data = {}) => ({
  op,
  span_id: op,
  trace_id: "t",
  start_timestamp: 1,
  timestamp: 2,
  data,
});

const transaction = (event: Event): Event => ({
  type: "transaction",
  start_timestamp: 1,
  timestamp: 2,
  ...event,
});

/** What a server-rendered page says of its request, kept by the server or not. */
const trace = (kept: boolean) => ({
  sentryTrace: `${"a".repeat(32)}-${"b".repeat(16)}-${Number(kept)}`,
  baggage: `sentry-sampled=${kept},sentry-sample_rate=0.05,sentry-sample_rand=${kept ? 0.01 : 0.5}`,
});

beforeEach(() => {
  sentry.sent.length = 0;
});

describe("sentry.client.config", () => {
  it("keeps a page load whose request the server did not", async () => {
    const { sentryTrace, baggage } = trace(false);
    document.head.insertAdjacentHTML(
      "beforeend",
      `<meta name="sentry-trace" content="${sentryTrace}">
       <meta name="baggage" content="${baggage}">`,
    );
    setCurrentClient(sentry.client!);
    // Starts the page load by itself.
    sentry.client!.addIntegration(browserTracingIntegration());
    getActiveSpan()!.end();
    await sentry.client!.flush();

    expect(sentry.sent).toMatchObject([
      { contexts: { trace: { op: "pageload", trace_id: "a".repeat(32) } } },
    ]);
  });

  it("keeps anything else with its trace, and where it starts one", () => {
    setCurrentClient(sentry.client!);
    const kept = () =>
      startInactiveSpan({ name: "/", op: "navigation" }).isRecording();

    expect(continueTrace(trace(false), kept)).toBe(false);
    expect(continueTrace(trace(true), kept)).toBe(true);
    expect(startNewTrace(kept)).toBe(true);
  });

  it("sends a page load without the files it loaded, and with its web vitals", async () => {
    const measurements = {
      lcp: { value: 1800, unit: "millisecond" },
      cls: { value: 0.02, unit: "" },
    };
    const event = await sent(
      transaction({
        transaction: "/osoba/:id()",
        contexts: {
          trace: { op: "pageload", span_id: "s", trace_id: "t", data: {} },
        },
        spans: [
          span("browser.request"),
          span("resource.script"),
          span("resource.css"),
          span("resource.img"),
          span("http.client"),
          span("ui.long-animation-frame"),
        ],
        measurements,
      }),
    );

    expect(event.spans?.map(({ op }) => op)).toEqual([
      "browser.request",
      "http.client",
      "ui.long-animation-frame",
    ]);
    expect(event.measurements).toEqual(measurements);
  });

  it("sends an error without what the reader searched for, with the rest of their trail", async () => {
    const event = await sent({
      exception: {
        values: [
          {
            type: "FetchError",
            value: '[GET] "/api/search?q=kowalski&latest=true": 500',
          },
        ],
      },
      request: {
        url: "https://koryta.pl/admin/notatki?q=kowalski&page=2",
        headers: { Referer: "https://koryta.pl/admin/notatki?q=kowalski" },
      },
      breadcrumbs: [
        {
          category: "fetch",
          data: { url: "/api/search?q=kowalski&latest=true", status_code: 500 },
        },
        {
          category: "navigation",
          data: { from: "/admin/notatki?q=kowalski", to: "/osoba/jan-1" },
        },
      ],
    });

    expect(event).toMatchObject({
      exception: {
        values: [
          {
            type: "FetchError",
            value: '[GET] "/api/search?q=[Filtered]&latest=true": 500',
          },
        ],
      },
      request: {
        url: "https://koryta.pl/admin/notatki?q=[Filtered]&page=2",
        headers: { Referer: "https://koryta.pl/admin/notatki?q=[Filtered]" },
      },
      breadcrumbs: [
        {
          data: {
            url: "/api/search?q=[Filtered]&latest=true",
            status_code: 500,
          },
        },
        { data: { from: "/admin/notatki?q=[Filtered]", to: "/osoba/jan-1" } },
      ],
    });
    expect(JSON.stringify(event)).not.toContain("kowalski");
  });

  it("sends a transaction without it", async () => {
    const event = await sent(
      transaction({
        transaction: "/admin/notatki",
        contexts: {
          trace: {
            op: "pageload",
            span_id: "s",
            trace_id: "t",
            data: { "query.q": "kowalski", "query.page": "2" },
          },
        },
        spans: [
          span("http.client", {
            "url.full": "https://koryta.pl/api/search?q=kowalski&latest=true",
            "http.query": "?q=kowalski&latest=true",
          }),
        ],
      }),
    );

    expect(event.contexts?.trace?.data).toEqual({
      "query.q": "[Filtered]",
      "query.page": "2",
    });
    expect(event.spans?.[0]?.data).toEqual({
      "url.full": "https://koryta.pl/api/search?q=[Filtered]&latest=true",
      "http.query": "?q=[Filtered]&latest=true",
    });
  });

  it("sends a log without it", async () => {
    const log = { items: [{ body: "GET /api/search?q=kowalski" }] };
    expect(await sentAlone("log", log)).toEqual({
      items: [{ body: "GET /api/search?q=[Filtered]" }],
    });
  });

  it("sends a click without the report that was clicked", async () => {
    const scope = new Scope();
    // The SDK cuts the second one short.
    for (const letters of [20, 4000]) {
      scope.addBreadcrumb({
        category: "ui.click",
        message: `div.fb-row > span.fb-message[title="${"a".repeat(letters)}"]`,
      });
    }
    const event = await sent({ message: "boom" }, scope);
    expect(event.breadcrumbs?.map(({ message }) => message)).toEqual([
      "div.fb-row > span.fb-message",
      "div.fb-row > span.fb-message",
    ]);
  });

  it("asks Sentry not to work out the reader's address", async () => {
    const event = await sent({ message: "boom" });
    expect(event.sdk?.settings?.infer_ip).toBe("never");
  });

  it("gives an interaction's span an address, which Sentry would add", async () => {
    expect(
      await sentAlone("span", span("ui.interaction.click", { page: "/" })),
    ).toEqual(
      span("ui.interaction.click", { page: "/", "client.address": "0.0.0.0" }),
    );
  });
});
