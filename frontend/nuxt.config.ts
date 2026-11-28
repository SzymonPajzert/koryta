// https://nuxt.com/docs/api/configuration/nuxt-config
import { fileURLToPath } from "node:url";
import { bundleSharpBinaries } from "./build/sharp-binaries";
import {
  addSitemapPageMiddleware,
  serveSitemapIndexAtSitemapXml,
  sitemapOptions,
} from "./build/sitemap";
import { themeColors } from "./shared/colors";

// Force IPv4 for emulators to avoid Node 17+ IPv6 issues
process.env.FIRESTORE_EMULATOR_HOST = "127.0.0.1:8080";
process.env.FIREBASE_AUTH_EMULATOR_HOST = "127.0.0.1:9099";
const isLocal =
  !!process.env.VITEST ||
  process.env.USE_EMULATORS === "true" ||
  process.env.NODE_ENV === "development";
const useProdProject = process.env.USE_PROD_PROJECT === "true";
const ssr = process.env.SSR !== "false";
// Both the canonical url the SEO module advertises and the one the notification
// emails link to. They have to agree, or a message sent from the emulator walks
// the reader onto production.
const siteUrl = isLocal ? "http://localhost:3000" : "https://koryta.pl";
console.log(
  "Nuxt Config - isLocal:",
  isLocal,
  "USE_EMULATORS:",
  process.env.USE_EMULATORS,
  "SSR:",
  ssr,
);

export default defineNuxtConfig({
  app: {
    head: {
      meta: [
        {
          name: "viewport",
          content: "width=device-width, initial-scale=1",
        },
        {
          charset: "utf-8",
        },
        // The site card for every page that names no image of its own, so a
        // shared link never renders bare. Same file as SOCIAL_CARD in
        // composables/entitySeo.ts; nuxt-seo-utils makes it absolute on the
        // server, which is what link previews read.
        { property: "og:image", content: "/social-card.png" },
        { name: "twitter:image", content: "/social-card.png" },
        { name: "twitter:card", content: "summary_large_image" },
      ],
      htmlAttrs: {
        lang: "pl",
      },
      link: [
        { rel: "preconnect", href: "https://cdn.jsdelivr.net" },
        { rel: "preconnect", href: "https://firestore.googleapis.com" },
        // Google takes a site's search result icon from this tag on the home
        // page rather than guessing /favicon.ico.
        {
          rel: "icon",
          type: "image/x-icon",
          href: "/favicon.ico",
          sizes: "32x32",
        },
      ],
      style: [],
      script: [],
      noscript: [],
    },
  },

  compatibilityDate: "2025-07-15",

  typescript: {
    strict: true,
    tsConfig: {
      vueCompilerOptions: {
        plugins: [],
      },
    },
  },

  devtools: { enabled: true },

  // A link prefetches its page when the reader points at it or focuses it,
  // not as soon as it scrolls into view. Seen, the logo's link to / fetched
  // the home page's 250 KB payload on every page, twice on a desktop, and a
  // link to /eksploruj (swr too) did the same for its own.
  experimental: {
    defaults: {
      nuxtLink: { prefetchOn: { visibility: false, interaction: true } },
    },
  },

  ssr,

  components: [
    {
      path: "~/components",
      pathPrefix: true,
    },
  ],

  runtimeConfig: {
    // The fast extractor for browser-captured pages (data/pipelines/src/service,
    // deployed to Cloud Run). Left "off" everywhere it is not configured — a
    // capture then stores its html and stops there, which is still enough for
    // the nightly pipeline to pick the page up out of the bucket.
    extractorDispatch: process.env.EXTRACTOR_DISPATCH || "off",
    extractorUrl: process.env.EXTRACTOR_URL || "",
    extractorQueue: process.env.EXTRACTOR_QUEUE || "article-extraction",
    extractorLocation: process.env.EXTRACTOR_LOCATION || "europe-central2",
    extractorServiceAccount: process.env.EXTRACTOR_SERVICE_ACCOUNT || "",
    // What a run asked for on a company's or a person's page is done on: the
    // koryta-nightly VM, which the server starts for it (server/utils/
    // jobRunner.ts). "off" everywhere it is not configured - the run then waits
    // in the queue for the next night.
    jobRunnerDispatch: process.env.JOB_RUNNER_DISPATCH || "off",
    jobRunnerZone: process.env.JOB_RUNNER_ZONE || "europe-central2-b",
    jobRunnerInstance: process.env.JOB_RUNNER_INSTANCE || "koryta-nightly",
    gcpProject:
      process.env.GCLOUD_PROJECT ||
      process.env.GOOGLE_CLOUD_PROJECT ||
      "koryta-pl",
    // People the site publishes itself a Warsaw day, once enough readers agree
    // that their asset declaration gives the birth date their page does
    // (server/utils/declarationPublish.ts): DAILY_AUTO_PUBLISH_LIMIT in
    // shared/declarations.ts. NUXT_DECLARATIONS_DAILY_PUBLISH_LIMIT overrides
    // it, and 0 switches the automatic publication off; the readings and the
    // queue build up either way.
    declarationsDailyPublishLimit: 200,
    public: {
      isLocal,
      /** The Firebase Auth emulator the browser signs in with, for a demo
       * without a Firebase project of its own (compose.coolify.yaml, profile
       * `emulator-auth`): NUXT_PUBLIC_AUTH_EMULATOR_URL, e.g.
       * http://127.0.0.1:9199. The server's side is FIREBASE_AUTH_EMULATOR_HOST.
       * Empty: the real project. */
      authEmulatorUrl: "",
      /** The published extension's id, so `/rozszerzenie` knows who to hand a
       * token to. Empty until it is listed, which the page says out loud
       * rather than failing silently. */
      extensionId: process.env.NUXT_PUBLIC_EXTENSION_ID || "",
      siteUrl,
      /** Whether readers without an account can sign up for the newsletter
       * (components/mail/NewsletterSignupForm.vue). Off on production until
       * site mail is delivered: the Trigger Email extension sends only what
       * is written after it is installed, so a confirmation asked for before
       * that would never arrive. Turned on with
       * NUXT_PUBLIC_NEWSLETTER_SIGNUP_OPEN=true; always on against the
       * emulators, where the specs need it. */
      newsletterSignupOpen:
        process.env.NUXT_PUBLIC_NEWSLETTER_SIGNUP_OPEN === "true" || isLocal,
    },
  },

  modules: [
    "@pinia/nuxt",
    "@nuxt/content",
    "@nuxt/fonts",
    "@nuxt/eslint",
    "nuxt-vuefire",
    "vuetify-nuxt-module",
    "@sentry/nuxt/module",
    "@nuxt/test-utils/module",
    "@nuxtjs/seo",
    "@nuxt/image",
    "@nuxtjs/plausible",
  ],

  content: {
    // The production server's posts in an in-memory SQLite, filled from the
    // dump in the bundle on the first query. The default file sits next to
    // the bundle, which the container's user cannot write (`USER node`, code
    // owned by root), and /api/blog answered 500 there. Dev keeps its own
    // local database.
    database: { type: "sqlite", filename: ":memory:" },
  },

  site: {
    url: siteUrl,
    name: "Koryta.pl",
    description: "Największy, niezależny agregator koryciarstwa",
    defaultLocale: "pl",
  },

  // A sitemap index at /sitemap.xml with one child per page type; see
  // build/sitemap.ts for the files, and the `nitro:config` hook below for why
  // the index is served at /sitemap.xml rather than redirected to.
  sitemap: sitemapOptions(),

  seo: {
    // nuxt-seo-utils lowercases the canonical by default, which is fine for a
    // hand-written path and wrong for ours: an entity url ends in the Firestore
    // document id, and those are case sensitive. Every person page was
    // advertising a canonical and an og:url that render "Strona nieznaleziona",
    // so a shared link previewed as the not-found page and the real url was
    // never the one indexed.
    canonicalLowercase: false,
  },

  // Without a `robots` key the module defaults to an empty `Disallow:`, i.e.
  // every route is crawlable - including the admin and auth surface, and the
  // query-string facets below, which render a fresh multi-megabyte response per
  // distinct combination.
  robots: {
    disallow: [
      "/admin",
      "/edit",
      "/login",
      "/cli-login",
      "/profil",
      "/leads",
      "/crawler",
      "/ekstrakcje",
      "/plik",
      // Signed-in only, and it names contributors next to what they did.
      "/aktywnosc",
      // Reached from a campaign's footer, with the reader's token in the link.
      "/wypisz",
      // Reached from a newsletter confirmation mail, the same way.
      "/newsletter/potwierdz",
      // Renders nothing server-side (the whole template is <ClientOnly>), so it
      // has no indexable content to lose, and every entity URL 301s into it
      // with its own ?krs=/?teryt=. That is the bulk of the crawl budget.
      "/eksploruj/tabela",
      // The generated social cards. A crawler reaches them through `og:image`
      // on the page they belong to, which is how a link preview is meant to
      // find one; crawling them as documents in their own right spends budget
      // on images that say nothing the page does not, and each miss is a render.
      // The link-preview bots are let in by `groups` below.
      "/_og",
    ],
    // The bots that draw a link preview, and only fetch what somebody shared.
    // X reads robots.txt for the image too, and a blocked one is a link with
    // no picture; LinkedIn's bot reads it the same way (decision on
    // 2026-11-27). A bot with a group of its own skips the `*` rules above,
    // so these may fetch every page, which is all a shared link asks of them.
    groups: [
      {
        userAgent: [
          "Twitterbot",
          "LinkedInBot",
          "facebookexternalhit",
          "Slackbot",
          "Slackbot-LinkExpanding",
          "Discordbot",
          "TelegramBot",
          "WhatsApp",
        ],
        allow: ["/_og"],
      },
    ],
    // A Disallow keeps a crawler from reading a url, not Google from listing
    // it: a blocked url that enough pages link to is indexed anyway, as a bare
    // address, because the noindex the module stamps on it is in a response
    // nobody may fetch. On 2026-10-01 Search Console had eight - the category
    // chips' `/eksploruj/tabela?category=…` (446 impressions for
    // komunikacja-miejska in two weeks, at position 44, never clicked),
    // `/profil` and `/plik`. These few are let through so that the noindex
    // can be read; `routeRules` keeps it on them now that robots.txt does not.
    allow: ["/eksploruj/tabela?category=", "/profil$", "/plik$"],
  },
  plausible: {
    // Prevent tracking on localhost
    ignoredHostnames: ["localhost"],

    // `proxy: true` is deliberately absent. It shipped on 2026-09-09 to put the
    // event endpoint on our own origin - the tracker is already first-party,
    // so that endpoint was the last thing a blocklist could match, and the
    // audience is 69% mobile and Polish where blocking is common.
    //
    // It stopped every single event. Plausible recorded nothing from the
    // moment that build went live until it was reverted: not one pageview,
    // against 30-40 a day the week before. Proxying moves the connection from
    // the reader's browser to the Cloud Run container, so Plausible's edge
    // sees Google's egress IP and classifies the event as datacenter traffic -
    // and their ingest drops those. The module does forward the reader's
    // address in `X-Forwarded-For`, but the classification is made from the
    // address that opened the connection, not from that header.
    //
    // Nothing about this is visible from the client: `/api/event` answers 202
    // for an event it is about to discard, which is documented behaviour
    // (plausible.io/docs/proxy/introduction). The only way to see it is to
    // send an event and then read the site's realtime visitor count back.
    //
    // Do not re-enable this without that check, and without a way to hand
    // Plausible the reader's IP as the connecting address.

    // Counts clicks that leave the site as one "Outbound Link: Click" goal,
    // with the url as a property - which on a Business plan is a breakdown
    // rather than a single number, so this alone covers every source link on
    // every article page without a goal for any of them.
    //
    // The handful that carry a decision - the volunteer form, Patronite, the
    // Slack invite - still fire a named goal of their own
    // (shared/analytics.ts), because a conversion worth putting in a funnel
    // should be one thing to point at rather than a url filter somebody has to
    // remember to apply.
    autoOutboundTracking: true,
  },

  eslint: {
    checker: true,
  },

  fonts: {
    families: [{ name: "Roboto", provider: "fontsource" }],
    defaults: {
      // The faces are self-hosted, so every declared weight x style x subset is
      // a file we serve. Nothing in the app reaches for thin/light/black -
      // the only weights used are body 400, font-weight-medium and
      // font-weight-bold, plus a couple of raw 550/600 that round to those.
      weights: [400, 500, 700],
      styles: ["normal", "italic"],
      subsets: ["latin", "latin-ext"],
    },
  },

  vuetify: {
    moduleOptions: {
      // Vuetify's auto-imported useLayout shadows the one Nuxt provides, and
      // nothing here needs those auto-imports: every call site imports the
      // composable it wants from "vuetify" by hand.
      importComposables: false,
    },
    vuetifyOptions: {
      icons: {
        defaultSet: "mdi-svg",
      },
      theme: {
        defaultTheme: "light",
        themes: {
          light: {
            // Every colour, the brand fills included, comes from
            // shared/colors.ts, so the hexes have one home and the tests that
            // check their contrast are checking what Vuetify actually paints.
            colors: themeColors,
          },
        },
      },
    },
  },

  vuefire: {
    auth: {
      enabled: true,
    },
    // Left out for a Firebase project without App Check, such as the demo's
    // (docs/postgres/README.md): nuxt-vuefire installs its plugin whenever
    // the key is present, whatever `enabled` says. Decided at build time.
    appCheck:
      process.env.FIREBASE_APP_CHECK === "false"
        ? undefined
        : { enabled: !isLocal },
    // The web config below is the default. A deployment against another
    // Firebase project overrides it at runtime, without a rebuild, with
    // NUXT_PUBLIC_VUEFIRE_CONFIG_API_KEY, _AUTH_DOMAIN, _PROJECT_ID and
    // _APP_ID (runtimeConfig.public.vuefire.config).
    config: {
      apiKey: "AIzaSyD54RK-k0TIcJtVbZerx2947XiduteqvaM",
      authDomain:
        isLocal && !useProdProject
          ? "demo-koryta-pl.firebaseapp.com"
          : "koryta-pl.firebaseapp.com",
      projectId: isLocal && !useProdProject ? "demo-koryta-pl" : "koryta-pl",
      storageBucket:
        isLocal && !useProdProject
          ? undefined
          : "koryta-pl.firebasestorage.app",
      messagingSenderId:
        isLocal && !useProdProject ? undefined : "735903577811",
      appId: "1:735903577811:web:53e6461c641b947a4e8626",
    },
    emulators: {
      enabled: isLocal,
      auth: {
        host: "127.0.0.1",
        port: 9099,
      },
      functions: {
        host: "127.0.0.1",
        port: 5001,
      },
      firestore: {
        host: "127.0.0.1",
        port: 8080,
      },
      storage: {
        host: "127.0.0.1",
        port: 9199,
      },
    },
    options: {
      firestore: {},
    },
  },

  sentry: {
    sourceMapsUploadOptions: {
      org: "romb",
      project: "koryta-pl",
    },
    telemetry: !isLocal,

    /** What actually loads sentry.server.config.ts on a deployed backend.
     *
     * Without this the module emits `.output/server/sentry.server.config.mjs`
     * and then leaves it to the process being started with `node --import` to
     * pull it in. App Hosting does not do that - `.apphosting/bundle.yaml`
     * pins `runConfig.runCommand: node .output/server/index.mjs` - so nothing
     * ever imported the file and the server half of Sentry had never reported
     * from production: every `span.op:http.server` in the retained window was
     * tagged `development`, and 90 days of `!environment:development` returned
     * nothing at all. Errors went with the traces, including 40 origin 5xx in
     * the 30 days to 2026-09-18.
     *
     * It looked fine in dev because `nuxt dev` inlines the config into its
     * single-file bundle, which is exactly why the only events that ever
     * arrived were the local ones. */
    autoInjectServerSentry: "top-level-import",
  },

  sourcemap: {
    client: "hidden",
  },

  ogImage: {
    defaults: {
      extension: "png",
      // The module's own default height is 600, while every `og:image:height`
      // this site already advertises says 630 - and `public/social-card.png`,
      // which the card falls back to, is 1200x630. Stated rather than inherited
      // so a generated card and the static one are the same shape.
      width: 1200,
      height: 630,
    },
    // Both subsets, and both are load-bearing. Fontsource splits Roboto so that
    // `latin` carries ó and not the other eight Polish diacritics, and
    // `latin-ext` carries those eight and not ó; satori keeps only the first
    // file per (family, weight, style), so one subset alone renders half the
    // alphabet as tofu. The module handles the pair by renaming them to
    // `Roboto__0`/`Roboto__1` and chaining them as fallbacks - see
    // `renameSubsetFonts` - which only works if both were downloaded.
    fontSubsets: ["latin", "latin-ext"],
    // `true` here resolves to unstorage's default memory driver: an unbounded
    // Map inside a 1024 MiB container shared with SSR and firebase-admin.
    // Bounded instead - 200 cards at ~29 KB is ~6 MB. Never `false`: that emits
    // `no-cache, no-store` and destroys the CDN caching this feature relies on.
    runtimeCacheStorage: { driver: "lruCache", max: 200 },
  },

  hooks: {
    // Wired as a hook rather than as a Nuxt module. A locally authored module -
    // scanned out of modules/ or named here, it makes no difference - lands in
    // the server transpile set along with everything else under the project
    // root, and firebase-admin is then transformed instead of externalised: its
    // named exports come back undefined and vuefire's ensureAdminApp throws
    // "getApps is not a function" on every server rendered page. See
    // build/sharp-binaries.ts for what this does and why.
    "nitro:init"(nitro) {
      bundleSharpBinaries(nitro);
    },
    // A hook for the same reason. It runs after every module has registered
    // its routes, which is what lets it undo @nuxtjs/sitemap's redirect.
    "nitro:config"(nitroConfig) {
      serveSitemapIndexAtSitemapXml(nitroConfig);
      addSitemapPageMiddleware(
        nitroConfig,
        fileURLToPath(new URL("./server/sitemap/pageXml.ts", import.meta.url)),
      );
    },
  },

  nitro: {
    preset: "firebase_app_hosting", // or 'firebase-functions'
    experimental: {
      asyncContext: true,
    },

    // Nothing between the browser and the container compresses: the Nitro
    // server does not, and the Envoy in front of it does not either, so
    // `_nuxt/*` went out raw - 741 KB for the entry chunk, 255 KB for the
    // stylesheet, ~2.2 MB per page view against an audience that is 69%
    // mobile. This emits `.gz`/`.br` siblings at build time, which the static
    // handler serves - with a `Vary: Accept-Encoding` of its own - to clients
    // that ask. Build-time rather than per-request because these are
    // immutable and hashed: pay the cost once, at the best ratio, not on
    // every cache miss. Rendered responses are the other half of this, in
    // server/plugins/compression.ts.
    compressPublicAssets: { gzip: true, brotli: true },
  },
  routeRules: {
    "/": { swr: 3600 },
    "/admin/**": { ssr: false },
    // The link carries the reader's unsubscribe token - or, for the second,
    // the newsletter confirmation's. Rendered in the browser only, so no HTML
    // with a token in it is ever built where a cache could keep it.
    "/wypisz": { ssr: false },
    "/newsletter/potwierdz": { ssr: false },

    // Crawlable through `robots.allow` above, and never to be indexed: the
    // module derives its noindex from robots.txt, which no longer says so for
    // these. `/plik` alone needs nothing - it is a 404.
    "/eksploruj/tabela": { robots: false },
    "/profil": { robots: false },

    // The page's counts come from /api/stats/database, a census of the whole
    // database cached per instance in memory; edge caching the html keeps a
    // crawler going through the footer's link to one computation an hour.
    "/eksploruj": { swr: 3600 },

    // `/lista` was removed in "Remove /lista, and point what linked to it at
    // the table", and 404ed from then on - but it kept ranking. Search Console
    // still had it drawing 140 impressions at position 7.34 in the three months
    // to 2026-09-10, the fifth largest of any url on the site.
    //
    // The homepage, rather than `/eksploruj/tabela` the removal pointed
    // everything else at: the table is `Disallow`ed below and renders nothing
    // server side, so redirecting there would retire the url rather than move
    // it. The homepage now ends with the people most recently employed
    // somewhere, which is what a reader arriving on "lista" is after.
    "/lista": { redirect: { to: "/", statusCode: 301 } },

    // A short link to hand out, on a poster or in a post: koryta.pl/start is
    // easier to say and to type than /oswiadczenia. 302 rather than 301,
    // because a browser keeps a 301 for good, and /start should be free to
    // point at whatever the first task is next.
    //
    // `utm_campaign=start` tells these arrivals apart in Plausible
    // (Campaigns). Not `ref`: Plausible takes `ref` as the visit's source over
    // the referrer, so Instagram, Facebook and wykop would all read „start”.
    // The link's own query wins over this one (Nitro merges it in), so a
    // mail's utm_campaign stays the mail's.
    "/start": {
      redirect: { to: "/oswiadczenia?utm_campaign=start", statusCode: 302 },
    },

    // Nitro only injects a Cache-Control route rule for public assets mounted
    // under a sub-path (it zeroes maxAge for anything at the site root), so
    // these ship with no Cache-Control at all and Cloud CDN re-fetches them
    // from the container every single time - logo.png is 1.4 MB of that.
    // A week rather than `immutable`: the URLs are unhashed, so a replaced
    // file has to be able to propagate.
    "/logo.png": { headers: { "cache-control": "public, max-age=604800" } },
    "/logo_horizontal.png": {
      headers: { "cache-control": "public, max-age=604800" },
    },
    "/logo_small.png": {
      headers: { "cache-control": "public, max-age=604800" },
    },
    // Fetched fresh by every platform a link is posted to, and by each of them
    // more than once.
    "/social-card.png": {
      headers: { "cache-control": "public, max-age=604800" },
    },
    "/favicon.ico": { headers: { "cache-control": "public, max-age=604800" } },

    // ipx echoes the source file's maxAge, which is 60s, so every resized
    // image re-enters the container roughly once a minute per edge POP and
    // re-decodes a 5906x5906 source to do it.
    "/_ipx/**": { headers: { "cache-control": "public, max-age=604800" } },
  },
  devServer: {
    host: "127.0.0.1",
  },
  vite: {
    optimizeDeps: {
      include: [
        "@mdi/js",
        "@plausible-analytics/tracker",
        "@vue/devtools-core",
        "@vue/devtools-kit",
        "@vueuse/core",
        "v-network-graph",
        // The layout engine is a separate entry point, imported only once the
        // graph store loads. Discovering it mid-run restarts the optimizer,
        // which reloads every open page and drops the vite-node IPC with it.
        "v-network-graph/lib/force-layout",
        "vue3-apexcharts",
        "vuefire",
      ],
    },
  },
});
