import { describe, it, expect, vi } from "vitest";
import { BrowserClient, type Event } from "@sentry/browser";
import "../sentry.client.config";

const { init } = vi.hoisted(() => ({ init: vi.fn() }));
// Hoisted above the import, so the config initialises against this.
vi.mock("@sentry/nuxt", () => ({ init }));

/** What the browser's Sentry is configured with. */
const options = init.mock.calls[0]![0] as object;

/** The event a client with those options puts on the wire. */
async function sent(event: Event): Promise<Event> {
  const items: Event[] = [];
  const client = new BrowserClient({
    ...options,
    enabled: true,
    integrations: [],
    stackParser: () => [],
    transport: () => ({
      send: (envelope) => {
        items.push(envelope[1][0]![1] as Event);
        return Promise.resolve({});
      },
      flush: () => Promise.resolve(true),
    }),
  });
  client.captureEvent(event);
  await client.flush();
  expect(items).toHaveLength(1);
  return items[0]!;
}

const span = (op: string) => ({
  op,
  span_id: op,
  trace_id: "t",
  start_timestamp: 1,
  timestamp: 2,
  data: {},
});

describe("sentry.client.config", () => {
  it("sends a page load without the files it loaded, and with its web vitals", async () => {
    const measurements = {
      lcp: { value: 1800, unit: "millisecond" },
      cls: { value: 0.02, unit: "" },
    };
    const event = await sent({
      type: "transaction",
      transaction: "/osoba/:id()",
      start_timestamp: 1,
      timestamp: 2,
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
    });

    expect(event.spans?.map(({ op }) => op)).toEqual([
      "browser.request",
      "http.client",
      "ui.long-animation-frame",
    ]);
    expect(event.measurements).toEqual(measurements);
  });
});
