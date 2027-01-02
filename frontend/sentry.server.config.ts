import * as Sentry from "@sentry/nuxt";
import type { Event } from "@sentry/nuxt";
import { withoutTypedText } from "./shared/sentry";

/** Only a deployed nitro server reports.
 *
 * The client half can read the hostname; here there is no request yet, so the
 * signal has to come from the environment. `SENTRY_ENABLED` is set for both
 * backends in apphosting.yaml and is the one that is meant to be read;
 * `K_SERVICE` is Cloud Run's own marker, kept as a fallback so a backend that
 * has not picked up the new config still reports.
 *
 * Neither is set by `npm run dev`, `nuxt preview` or vitest, which is the
 * point: those were reporting emulator connection refusals and stale-worktree
 * import failures into the same project as production. */
const enabled =
  process.env.SENTRY_ENABLED === "true" || !!process.env.K_SERVICE;

/** Which backend this is, as the client config tags it from the hostname.
 *
 * Both App Hosting backends are Cloud Run services, and `K_SERVICE` carries
 * the service name: `prod` and `autopush` in europe-west4. Untagged, the two
 * arrive as one undifferentiated stream and a staging error reads as a
 * production one - the mistake the client half already corrected. */
const environment =
  { prod: "production", autopush: "autopush" }[process.env.K_SERVICE ?? ""] ??
  (enabled ? "unknown-backend" : undefined);

/** How much of the traffic gets a performance transaction.
 *
 * Nothing has ever been sampled here, so this is sized against measured
 * volume rather than tuned in place: prod and autopush together served
 * 399,287 requests in the 30 days to 2026-09-18. At the inherited 1.0 the
 * first working deploy would have posted ~400k server transactions a month,
 * plus their child spans, into a project whose entire retained history is
 * 1.29M spans - the SDK would have started working and blown the quota in the
 * same release. 0.05 leaves prod ~13k transactions a month, enough to see a
 * p95 move. autopush has no readers, so it is sampled an order lower and
 * cannot crowd production out of the quota.
 *
 * This governs traces only. Errors are captured whatever it says, which is
 * the half that was actually missing. */
const tracesSampleRate = environment === "autopush" ? 0.005 : 0.05;

/** The request headers that go to Sentry. A list of these, because any other
 * can carry the visitor's address (App Hosting's is `X-Fah-Client-Ip`, which
 * the SDK does not know for one), a token, or the reader id in `X-Reader-Id`,
 * all it takes to claim that browser's readings for an account
 * (`claimAnswers`). */
const KEPT_HEADERS = [
  "accept",
  "content-length",
  "content-type",
  "host",
  "origin",
  "referer",
  "user-agent",
  "x-forwarded-host",
];

/** The span attributes an address is in, which the SDK sets whatever it is
 * asked: `http.client_ip`, `net.peer.ip`, `network.peer.address`. Not
 * `server.address`, the host of a service the app calls. */
const ADDRESS = /^(?!server\.).*[._](?:ip|addr|address)$/;

/** A `JSON.stringify` replacer: leaves out of what goes to Sentry who asked,
 * and what they sent or searched for. */
function withoutVisitor(key: string, value: unknown): unknown {
  if (ADDRESS.test(key)) return undefined;
  // A header among a span's attributes, its dashes as underscores.
  const header = /^http\.request\.header\.(.+)/.exec(key)?.[1];
  if (header && !KEPT_HEADERS.includes(header.replaceAll("_", "-"))) {
    return undefined;
  }
  if (key === "request" && value) {
    const { url, method, query_string, headers } = value as NonNullable<
      Event["request"]
    >;
    return {
      url,
      method,
      query_string,
      headers: Object.fromEntries(
        Object.entries(headers ?? {}).filter(([name]) =>
          KEPT_HEADERS.includes(name),
        ),
      ),
    };
  }
  return withoutTypedText(key, value);
}

const client = Sentry.init({
  enabled,
  environment,

  dsn: "https://bd99c377832328230cfd5519914b9984@o4510028768870400.ingest.de.sentry.io/4510028773392464",

  tracesSampleRate,

  integrations: [
    Sentry.httpIntegration({
      // The SDK would send up to 10 kB of every request's body: reports,
      // searches, crops of named people's birth dates in their own hand.
      maxIncomingRequestBodySize: "none",
      // Off together with `sendClientReports`, see there.
      trackIncomingRequestsAsSessions: false,
    }),
  ],

  // On Cloud Run the SDK flushes after every request, and with either of these
  // on each flush opens a connection to report that there was a request: most
  // of what the servers sent out in December 2026. Errors, logs and sampled
  // traces go as before. What is lost is the server's crash-free rate, which
  // counted robots, and the SDK's count of what it could not send.
  sendClientReports: false,

  // Enable logs to be sent to Sentry
  enableLogs: true,

  // Setting this option to true will print useful information to the console while you're setting up Sentry.
  debug: false,
});

// Errors, transactions, spans and logs all leave in an envelope.
client?.on("beforeEnvelope", (envelope) => {
  Object.assign(envelope, JSON.parse(JSON.stringify(envelope, withoutVisitor)));
});
